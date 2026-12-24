<?php

namespace App\Http\Controllers;

use App\Services\AuditService;
use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Compliance (port of audit/compliance.*): retention policies and their sweep, legal holds,
 * data-subject requests (access export, erasure) and the SOC 2 evidence snapshot. Erasure is
 * refused while a hold covers the person; audit entries are always preserved.
 */
class ComplianceController extends Controller
{
    private const SUBJECTS = 'AUDIT_LOG,SESSION,NOTIFICATION,NOTIFICATION_DELIVERY';

    public function __construct(private AuditService $audit) {}

    // ---- retention ---------------------------------------------------------------------------

    public function policies(Request $request): JsonResponse
    {
        return response()->json($this->policyRows($this->auth($request)->tenantId)->map(fn ($r) => self::camel($r))->all());
    }

    public function upsertPolicy(Request $request): JsonResponse
    {
        $dto = $request->validate(['subject' => ['required', 'in:'.self::SUBJECTS], 'retainDays' => ['required', 'integer', 'min:1', 'max:3650']]);
        $auth = $this->auth($request);
        $where = ['tenant_id' => $auth->tenantId, 'subject' => $dto['subject']];
        $now = CarbonImmutable::now();
        if (DB::table('data_retention_policies')->where($where)->exists()) {
            DB::table('data_retention_policies')->where($where)->update(['retain_days' => $dto['retainDays'], 'updated_at' => $now]);
        } else {
            DB::table('data_retention_policies')->insert($where + ['id' => (string) Str::uuid(), 'retain_days' => $dto['retainDays'],
                'created_by' => $auth->userId, 'created_at' => $now, 'updated_at' => $now]);
        }

        return response()->json(self::camel(DB::table('data_retention_policies')->where($where)->first()), 201);
    }

    public function deletePolicy(Request $request, string $subject): JsonResponse
    {
        if (! in_array($subject, explode(',', self::SUBJECTS), true)) {
            throw ApiProblem::badRequest('Unknown retention subject');
        }
        $deleted = DB::table('data_retention_policies')->where('tenant_id', $this->auth($request)->tenantId)->where('subject', $subject)->delete();
        if (! $deleted) {
            throw ApiProblem::notFound('No retention policy for that data');
        }

        return response()->json(['deleted' => true]);
    }

    public function applyRetention(Request $request): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;

        return response()->json(['applied' => self::sweep($tenantId)], 201);
    }

    /** Delete what each policy says is past its time. Refused while a tenant-wide hold is open. */
    public static function sweep(string $tenantId): array
    {
        $holds = DB::table('legal_holds')->where('tenant_id', $tenantId)->whereNull('released_at')->whereNull('entity_type')->count();
        if ($holds > 0) {
            throw ApiProblem::conflict("{$holds} tenant-wide legal hold(s) are open. Release them before applying retention.");
        }
        $results = [];
        foreach (DB::table('data_retention_policies')->where('tenant_id', $tenantId)->orderBy('subject')->get() as $policy) {
            $cutoff = CarbonImmutable::now()->subDays((int) $policy->retain_days);
            [$table, $column] = match ($policy->subject) {
                'AUDIT_LOG' => ['audit_logs', 'created_at'],
                'SESSION' => ['sessions', 'expires_at'],
                'NOTIFICATION' => ['notifications', 'created_at'],
                'NOTIFICATION_DELIVERY' => ['notification_deliveries', 'created_at'],
            };
            $deleted = DB::table($table)->where('tenant_id', $tenantId)->where($column, '<', $cutoff)->delete();
            DB::table('data_retention_policies')->where('id', $policy->id)->update(['last_run_at' => CarbonImmutable::now(), 'last_deleted_count' => $deleted]);
            $results[] = ['subject' => $policy->subject, 'deleted' => $deleted];
            Log::info("Retention {$policy->subject}: deleted {$deleted} row(s) older than {$cutoff->toIso8601String()}");
        }

        return $results;
    }

    private function policyRows(string $tenantId)
    {
        return DB::table('data_retention_policies')->where('tenant_id', $tenantId)->orderBy('subject')->get();
    }

    // ---- legal holds -------------------------------------------------------------------------

    public function holds(Request $request): JsonResponse
    {
        $rows = DB::table('legal_holds')->where('tenant_id', $this->auth($request)->tenantId)
            ->when($request->query('includeReleased') !== 'true', fn ($q) => $q->whereNull('released_at'))->orderByDesc('placed_at')->get();

        return response()->json($rows->map(fn ($r) => self::camel($r))->all());
    }

    public function placeHold(Request $request): JsonResponse
    {
        $dto = $request->validate(['entityType' => ['sometimes', 'string', 'min:1', 'max:60'], 'entityId' => ['sometimes', 'uuid'],
            'reason' => ['required', 'string', 'min:10', 'max:1000']]);
        if (! empty($dto['entityId']) && empty($dto['entityType'])) {
            throw ApiProblem::badRequest('An entity id needs an entity type');
        }
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::table('legal_holds')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'entity_type' => $dto['entityType'] ?? null,
            'entity_id' => $dto['entityId'] ?? null, 'reason' => $dto['reason'], 'placed_by' => $auth->userId, 'placed_at' => CarbonImmutable::now()]);

        return response()->json(self::camel(DB::table('legal_holds')->where('id', $id)->first()), 201);
    }

    public function releaseHold(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['releaseReason' => ['required', 'string', 'min:10', 'max:1000']]);
        $auth = $this->auth($request);
        $hold = DB::table('legal_holds')->where('tenant_id', $auth->tenantId)->where('id', $id)->first() ?? throw ApiProblem::notFound('Legal hold not found');
        if ($hold->released_at) {
            throw ApiProblem::conflict('This hold has already been released');
        }
        DB::table('legal_holds')->where('id', $id)->update(['released_at' => CarbonImmutable::now(), 'released_by' => $auth->userId,
            'release_reason' => $dto['releaseReason']]);

        return response()->json(self::camel(DB::table('legal_holds')->where('id', $id)->first()), 201);
    }

    // ---- data-subject requests ---------------------------------------------------------------

    public function requests(Request $request): JsonResponse
    {
        $rows = DB::table('dsr_requests')->where('tenant_id', $this->auth($request)->tenantId)->orderByDesc('requested_at')->limit(200)->get();

        return response()->json($rows->map(fn ($r) => self::camel($r))->all());
    }

    public function createRequest(Request $request): JsonResponse
    {
        $dto = $request->validate(['kind' => ['required', 'in:ACCESS,ERASURE'], 'email' => ['required', 'email'], 'notes' => ['sometimes', 'string', 'max:2000']]);
        $auth = $this->auth($request);
        $member = DB::table('user_tenant_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('m.tenant_id', $auth->tenantId)
            ->whereNull('m.deleted_at')->where('u.email', strtolower(trim($dto['email'])))->first(['m.user_id', 'u.email']);
        if (! $member) {
            throw ApiProblem::notFound('No member of this institute has that email address');
        }
        $open = DB::table('dsr_requests')->where('tenant_id', $auth->tenantId)->where('subject_user_id', $member->user_id)->where('kind', $dto['kind'])
            ->whereIn('status', ['PENDING', 'APPROVED'])->exists();
        if ($open) {
            throw ApiProblem::conflict('An open request of this kind already exists for this person');
        }
        $id = (string) Str::uuid();
        DB::table('dsr_requests')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'kind' => $dto['kind'], 'subject_user_id' => $member->user_id,
            'subject_email' => $member->email, 'status' => 'PENDING', 'requested_by' => $auth->userId, 'requested_at' => CarbonImmutable::now(),
            'notes' => $dto['notes'] ?? null]);

        return response()->json(self::camel(DB::table('dsr_requests')->where('id', $id)->first()), 201);
    }

    public function decide(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['approve' => ['required', 'boolean'], 'notes' => ['required', 'string', 'min:3', 'max:2000']]);
        $auth = $this->auth($request);
        $row = $this->dsr($auth->tenantId, $id);
        if ($row->status !== 'PENDING') {
            throw ApiProblem::conflict('This request is already '.strtolower($row->status));
        }
        DB::table('dsr_requests')->where('id', $id)->update(['status' => $dto['approve'] ? 'APPROVED' : 'REJECTED', 'decided_by' => $auth->userId,
            'decided_at' => CarbonImmutable::now(), 'notes' => $dto['notes']]);

        return response()->json(self::camel($this->dsr($auth->tenantId, $id)), 201);
    }

    public function export(Request $request, string $id): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $row = $this->dsr($tenantId, $id);
        if ($row->kind !== 'ACCESS') {
            throw ApiProblem::badRequest('This is not an access request');
        }
        if (! in_array($row->status, ['APPROVED', 'COMPLETED'], true)) {
            throw ApiProblem::conflict('Approve the request before exporting');
        }
        $userId = $row->subject_user_id;
        $user = DB::table('users')->where('id', $userId)->first() ?? throw ApiProblem::notFound('The subject of this request no longer exists');
        $enrollmentIds = DB::table('enrollments')->where('tenant_id', $tenantId)->where('user_id', $userId)->pluck('id');
        $out = [
            'generatedAt' => Iso::from(CarbonImmutable::now()),
            'subject' => ['userId' => $user->id, 'email' => $user->email, 'name' => $user->name, 'locale' => $user->locale, 'createdAt' => Iso::from($user->created_at)],
            'memberships' => DB::table('user_tenant_memberships')->where('user_id', $userId)->where('tenant_id', $tenantId)->get()
                ->map(fn ($m) => ['tenantId' => $m->tenant_id, 'joinedAt' => Iso::from($m->joined_at), 'status' => $m->status])->all(),
            'enrollments' => DB::table('enrollments')->where('tenant_id', $tenantId)->where('user_id', $userId)->get()
                ->map(fn ($e) => ['courseId' => $e->course_id, 'status' => $e->status, 'enrolledAt' => Iso::from($e->enrolled_at)])->all(),
            'notes' => DB::table('lesson_notes')->where('tenant_id', $tenantId)->whereIn('enrollment_id', $enrollmentIds)->whereNull('deleted_at')->get()
                ->map(fn ($n) => ['lessonId' => $n->lesson_id, 'body' => $n->body, 'createdAt' => Iso::from($n->created_at)])->all(),
            'questions' => DB::table('lesson_questions')->where('tenant_id', $tenantId)->where('author_id', $userId)->whereNull('deleted_at')->get()
                ->map(fn ($q) => ['lessonId' => $q->lesson_id, 'body' => $q->body, 'createdAt' => Iso::from($q->created_at)])->all(),
            'omitted' => [
                ['what' => 'Audit log entries naming this person as the actor',
                    'reason' => 'They are the tamper-evident record of what was done in the institute, including the handling of this request. Releasing them would disclose other people’s actions in the same chain.'],
                ['what' => 'Password hash and multi-factor secrets',
                    'reason' => 'Credentials are not personal data a subject can usefully receive, and disclosing them would weaken the account.'],
                ['what' => 'Data held by other institutes this person belongs to', 'reason' => 'Each institute is a separate controller and answers its own requests.'],
            ],
        ];
        DB::table('dsr_requests')->where('id', $id)->update(['status' => 'COMPLETED', 'completed_at' => CarbonImmutable::now()]);

        return response()->json($out);
    }

    public function erase(Request $request, string $id): JsonResponse
    {
        $auth = $this->auth($request);
        $tenantId = $auth->tenantId;
        $row = $this->dsr($tenantId, $id);
        if ($row->kind !== 'ERASURE') {
            throw ApiProblem::badRequest('This is not an erasure request');
        }
        if ($row->status !== 'APPROVED') {
            throw ApiProblem::conflict('Approve the request first');
        }
        $userId = $row->subject_user_id;
        $held = DB::table('legal_holds')->where('tenant_id', $tenantId)->whereNull('released_at')
            ->where(fn ($q) => $q->whereNull('entity_type')->orWhere(fn ($q) => $q->where('entity_type', 'User')->where('entity_id', $userId)))->count();
        if ($held > 0) {
            DB::table('dsr_requests')->where('id', $id)->update(['status' => 'FAILED',
                'notes' => trim(($row->notes ?? '')."\nRefused: {$held} legal hold(s) require this data to be preserved.")]);
            throw ApiProblem::conflict("{$held} legal hold(s) require this person’s data to be preserved. Release them first.");
        }
        $removed = [];
        $anonymised = false;
        DB::transaction(function () use ($tenantId, $userId, &$removed, &$anonymised) {
            $enrollments = DB::table('enrollments')->where('tenant_id', $tenantId)->where('user_id', $userId)->pluck('id');
            $t = fn (string $table) => DB::table($table)->where('tenant_id', $tenantId);
            $removed['notes'] = $t('lesson_notes')->whereIn('enrollment_id', $enrollments)->delete();
            $removed['questions'] = $t('lesson_questions')->where('author_id', $userId)->delete();
            $removed['answers'] = $t('lesson_answers')->where('author_id', $userId)->delete();
            $removed['progress'] = $t('lesson_progress')->whereIn('enrollment_id', $enrollments)->delete();
            $removed['notifications'] = $t('notifications')->where('user_id', $userId)->delete();
            $removed['enrollments'] = $t('enrollments')->where('user_id', $userId)->delete();
            $removed['memberships'] = $t('user_tenant_memberships')->where('user_id', $userId)->delete();
            $removed['sessions'] = $t('sessions')->where('user_id', $userId)->delete();
            if (DB::table('user_tenant_memberships')->where('user_id', $userId)->count() === 0) {
                DB::table('users')->where('id', $userId)->update(['email' => "erased+{$userId}@invalid.local", 'name' => 'Erased user', 'status' => 'SUSPENDED',
                    'updated_at' => CarbonImmutable::now()]);
                DB::table('credentials')->where('user_id', $userId)->delete();
                $anonymised = true;
            }
        });
        DB::table('dsr_requests')->where('id', $id)->update(['status' => 'COMPLETED', 'completed_at' => CarbonImmutable::now(),
            'decided_by' => $row->decided_by ?? $auth->userId]);
        Log::warning("Erasure completed for {$row->subject_email} in tenant {$tenantId}: ".json_encode($removed).', identityAnonymised='.($anonymised ? 'true' : 'false'));

        return response()->json(['removed' => $removed, 'identityAnonymised' => $anonymised, 'auditLogsPreserved' => true], 201);
    }

    private function dsr(string $tenantId, string $id): object
    {
        return DB::table('dsr_requests')->where('tenant_id', $tenantId)->where('id', $id)->first() ?? throw ApiProblem::notFound('Request not found');
    }

    // ---- SOC 2 evidence ----------------------------------------------------------------------

    public function evidence(Request $request): JsonResponse
    {
        $t = $this->auth($request)->tenantId;
        $now = CarbonImmutable::now();
        $lastRun = DB::table('data_retention_policies')->where('tenant_id', $t)->max('last_run_at');
        try {
            $chain = $this->audit->verifyChain($t);
        } catch (\Throwable) {
            $chain = null;
        }
        $m = fn (string $key, ?int $value, string $source, $at = null, string $state = 'measured') => ['key' => $key, 'state' => $state, 'value' => $value,
            'at' => $at ? Iso::from($at) : null, 'source' => $source];

        return response()->json(['generatedAt' => Iso::from($now), 'controls' => [
            $m('ACCESS_CONTROL', DB::table('roles')->where('tenant_id', $t)->whereNull('deleted_at')->count(), 'roles'),
            $m('ACCESS_REVIEW', DB::table('user_roles')->where('tenant_id', $t)->count(), 'user_roles'),
            $m('AUTHENTICATION', DB::table('users')->where('mfa_enabled', true)->whereExists(fn ($q) => $q->from('user_tenant_memberships')
                ->whereColumn('user_tenant_memberships.user_id', 'users.id')->where('tenant_id', $t)->where('status', 'ACTIVE'))->count(), 'users.mfa_enabled'),
            $m('AUDIT_TRAIL', DB::table('audit_logs')->where('tenant_id', $t)->where('created_at', '>=', $now->subDays(30))->count(), 'audit_logs (last 30 days)'),
            $chain ? $m('AUDIT_INTEGRITY', ($chain['valid'] ?? false) ? 1 : 0, 'audit_logs hash chain')
                : $m('AUDIT_INTEGRITY', null, 'the chain could not be verified on this pass', null, 'unmeasured'),
            $m('DATA_RETENTION', DB::table('data_retention_policies')->where('tenant_id', $t)->count(), 'data_retention_policies', $lastRun),
            $m('LEGAL_HOLD', DB::table('legal_holds')->where('tenant_id', $t)->whereNull('released_at')->count(), 'legal_holds (open)'),
            $m('SUBJECT_REQUESTS', DB::table('dsr_requests')->where('tenant_id', $t)->count(), 'dsr_requests'),
            $m('TENANT_ISOLATION', DB::table('sessions')->where('tenant_id', $t)->whereNull('revoked_at')->where('expires_at', '>', $now)->count(),
                'sessions (active); isolation itself is proved by pnpm db:rls:check in CI'),
            $m('BACKUP_RECOVERY', null, 'the database platform’s backup console and the restore-drill record (docs/08)', null, 'unmeasured'),
            $m('VULNERABILITY_MANAGEMENT', null, 'the dependency-audit and image-scan steps in CI (docs/08)', null, 'unmeasured'),
            $m('VENDOR_MANAGEMENT', null, 'the subprocessor register (docs/15)', null, 'unmeasured'),
        ]]);
    }

    /** A row as Prisma would return it: camelCase keys, timestamps as ISO strings. */
    public static function camel(object $row): array
    {
        $out = [];
        foreach ((array) $row as $k => $v) {
            $out[Str::camel($k)] = str_ends_with($k, '_at') ? Iso::from($v) : $v;
        }

        return $out;
    }
}
