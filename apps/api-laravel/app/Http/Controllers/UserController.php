<?php

namespace App\Http\Controllers;

use App\Services\GrantsService;
use App\Services\InvitationService;
use App\Services\TokenService;
use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Permission;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/** `/users/*` — the people of the caller's institute (port of modules/user). */
class UserController extends Controller
{
    private const LEARNER_ROLES = ['student'];

    private const TEACHER_ROLES = ['teacher', 'academic-head'];

    private const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

    public function __construct(private InvitationService $invitations) {}

    public function index(Request $request): JsonResponse
    {
        $limit = min(max((int) $request->query('limit', 50), 1), 200);
        $rows = $this->members($request, trim((string) $request->query('q', '')))->limit($limit)->get();

        // NestJS reports the page size as the total: there is no separate count query.
        return response()->json(['items' => $rows->map(fn ($r) => $this->member($r))->all(), 'total' => $rows->count(), 'limit' => $limit]);
    }

    public function show(Request $request, string $userId): JsonResponse
    {
        return response()->json($this->member($this->memberOr404($request, $userId)));
    }

    public function export(Request $request)
    {
        $rows = $this->members($request, '')->limit(200)->get();
        $cell = fn ($v) => preg_match('/[",\r\n]/', (string) $v) ? '"'.str_replace('"', '""', (string) $v).'"' : (string) $v;
        $lines = [implode(',', ['Name', 'Email', 'Status', 'Joined'])];
        foreach ($rows as $r) {
            $lines[] = implode(',', array_map($cell, [$r->name, $r->email, $r->membership_status, substr(Iso::from($r->joined_at), 0, 10)]));
        }
        $filename = 'people-'.CarbonImmutable::now()->toDateString().'.csv';

        return response(implode("\r\n", $lines)."\r\n", 200, ['Content-Type' => 'text/csv; charset=utf-8', 'Content-Disposition' => "attachment; filename=\"{$filename}\""]);
    }

    public function store(Request $request): JsonResponse
    {
        $dto = $request->validate(['email' => ['required', 'email'], 'roleKey' => ['required', 'string', 'min:2', 'max:60']]);
        $auth = $this->auth($request);
        $email = strtolower(trim($dto['email']));
        if ($this->memberByEmail($auth->tenantId, $email)) {
            throw ApiProblem::conflict('This person is already a member of this institute');
        }
        $invite = $this->invitations->create($auth->tenantId, $email, $dto['roleKey'], $auth->userId);
        $this->invitations->send($auth->tenantId, $auth->userId, $email, $invite['token']);

        return response()->json(['invited' => true, 'invitationId' => $invite['invitationId'], 'token' => $invite['token']], 201);
    }

    public function import(Request $request): JsonResponse
    {
        $file = $request->file('file');
        if (! $file || ! $file->isValid()) {
            throw ApiProblem::badRequest('No file was uploaded (expected form field "file")');
        }
        if ($file->getSize() > self::MAX_IMPORT_BYTES) {
            throw ApiProblem::badRequest('That file is larger than '.self::MAX_IMPORT_BYTES.' bytes');
        }
        [$rows, $errors] = self::parseImportCsv((string) file_get_contents($file->getRealPath()));
        if (! $rows && ! $errors) {
            throw ApiProblem::badRequest('That file has no data rows');
        }
        $auth = $this->auth($request);
        $results = array_map(fn ($e) => ['line' => $e['line'], 'email' => $e['email'] ?? '', 'outcome' => 'rejected', 'reason' => $e['reason']], $errors);
        foreach ($rows as $row) {
            if ($this->memberByEmail($auth->tenantId, $row['email'])) {
                $results[] = ['line' => $row['line'], 'email' => $row['email'], 'outcome' => 'skipped', 'reason' => 'Already a member'];
                continue;
            }
            try {
                $invite = $this->invitations->create($auth->tenantId, $row['email'], $row['roleKey'], $auth->userId);
                $this->invitations->send($auth->tenantId, $auth->userId, $row['email'], $invite['token']);
                $results[] = ['line' => $row['line'], 'email' => $row['email'], 'outcome' => 'invited'];
            } catch (ApiProblem $e) {
                $results[] = ['line' => $row['line'], 'email' => $row['email'], 'outcome' => 'rejected', 'reason' => $e->detail];
            }
        }
        usort($results, fn ($a, $b) => $a['line'] <=> $b['line']);
        $count = fn ($o) => count(array_filter($results, fn ($r) => $r['outcome'] === $o));

        return response()->json(['total' => count($results), 'invited' => $count('invited'), 'skipped' => $count('skipped'), 'rejected' => $count('rejected'), 'results' => $results]);
    }

    public function update(Request $request, string $userId): JsonResponse
    {
        $dto = $request->validate(['name' => ['sometimes', 'string', 'min:2', 'max:120'], 'membershipStatus' => ['sometimes', 'in:ACTIVE,SUSPENDED']]);
        $auth = $this->auth($request);
        $membership = $this->membership($auth->tenantId, $userId) ?? throw ApiProblem::notFound('This person is not a member of this institute');
        if (isset($dto['name'])) {
            DB::table('users')->where('id', $userId)->update(['name' => $dto['name'], 'updated_at' => now()]);
        }
        if (isset($dto['membershipStatus']) && $dto['membershipStatus'] !== $membership->status) {
            if ($userId === $auth->userId && $dto['membershipStatus'] !== 'ACTIVE') {
                throw ApiProblem::forbidden('You cannot suspend your own membership');
            }
            DB::table('user_tenant_memberships')->where('id', $membership->id)->update(['status' => $dto['membershipStatus']]);
            if ($dto['membershipStatus'] !== 'ACTIVE') {
                $this->revokeAll($auth->tenantId, $userId, 'Membership suspended');
            }
        }

        return response()->json($this->member($this->memberOr404($request, $userId)));
    }

    public function destroy(Request $request, string $userId): JsonResponse
    {
        $auth = $this->auth($request);
        if ($userId === $auth->userId) {
            throw ApiProblem::forbidden('You cannot remove yourself from this institute');
        }
        $membership = $this->membership($auth->tenantId, $userId) ?? throw ApiProblem::notFound('This person is not a member of this institute');
        DB::table('user_roles')->where('tenant_id', $auth->tenantId)->where('user_id', $userId)->delete();
        DB::table('user_tenant_memberships')->where('id', $membership->id)->update(['status' => 'SUSPENDED', 'deleted_at' => now()]);
        app(GrantsService::class)->bump($userId, $auth->tenantId);
        $revoked = $this->revokeAll($auth->tenantId, $userId, 'Removed from institute');
        Log::info("User {$userId} removed from tenant {$auth->tenantId}; {$revoked} session(s) revoked");

        return response()->json(['removed' => true, 'sessionsRevoked' => $revoked]);
    }

    public function impersonate(Request $request, string $userId): JsonResponse
    {
        $auth = $this->auth($request);
        if ($userId === $auth->userId) {
            throw ApiProblem::badRequest('You are already signed in as yourself');
        }
        $target = $this->memberOr404($request, $userId);
        if ($target->membership_status !== 'ACTIVE') {
            throw ApiProblem::forbidden('That membership is suspended');
        }
        $expiresAt = CarbonImmutable::now()->addMinutes(60);
        $sessionId = (string) Str::uuid();
        DB::table('sessions')->insert(['id' => $sessionId, 'user_id' => $userId, 'tenant_id' => $auth->tenantId, 'ip' => $request->ip(),
            'user_agent' => $request->userAgent(), 'created_at' => now(), 'last_seen_at' => now(), 'expires_at' => $expiresAt]);
        $version = app(GrantsService::class)->currentVersion($userId, $auth->tenantId);
        $token = app(TokenService::class)->signAccessToken($userId, $auth->tenantId, $sessionId, $version, $auth->userId);
        Log::warning("User {$auth->userId} is impersonating {$userId} in tenant {$auth->tenantId} until ".$expiresAt->toIso8601ZuluString());

        return response()->json(['accessToken' => $token, 'expiresAt' => Iso::from($expiresAt),
            'actingAs' => ['id' => $target->id, 'name' => $target->name, 'email' => $target->email]], 201);
    }

    public function sessions(Request $request, string $userId): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $this->memberOr404($request, $userId);

        return response()->json(DB::table('sessions')->where('tenant_id', $tenantId)->where('user_id', $userId)->whereNull('revoked_at')
            ->where('expires_at', '>', now())->orderByDesc('last_seen_at')->limit(50)->get()
            ->map(fn ($s) => ['id' => $s->id, 'ip' => $s->ip, 'userAgent' => $s->user_agent, 'createdAt' => Iso::from($s->created_at),
                'lastSeenAt' => Iso::from($s->last_seen_at), 'expiresAt' => Iso::from($s->expires_at)])->all());
    }

    public function revokeSession(Request $request, string $userId, string $sessionId): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $found = DB::table('sessions')->where('id', $sessionId)->where('user_id', $userId)->where('tenant_id', $tenantId)->exists();
        if (! $found) {
            throw ApiProblem::notFound('Session not found');
        }
        DB::table('sessions')->where('id', $sessionId)->update(['revoked_at' => now(), 'revoked_reason' => 'Revoked by an administrator']);

        return response()->json(['revoked' => true]);
    }

    // ---- directories --------------------------------------------------------------------------

    public function learners(Request $request): JsonResponse
    {
        [$q, $limit] = $this->directoryQuery($request);
        $people = $this->byRole($request, self::LEARNER_ROLES, $q, $limit, false);
        $auth = $this->auth($request);
        if (! Permission::allows('learn.enrollment.view', $auth->grants, $auth->denies)) {
            return response()->json(['items' => $people->map(fn ($p) => $p + ['activeCourses' => null, 'completedCourses' => null, 'progressPercent' => null])->all(),
                'total' => $people->count(), 'limit' => $limit, 'includesLearning' => false]);
        }
        $enrollments = DB::table('enrollments')->where('tenant_id', $auth->tenantId)->whereIn('user_id', $people->pluck('id'))->whereNull('deleted_at')
            ->get(['id', 'user_id', 'status', 'course_id']);
        $done = DB::table('lesson_progress')->whereIn('enrollment_id', $enrollments->pluck('id'))->where('status', 'COMPLETED')
            ->groupBy('enrollment_id')->selectRaw('enrollment_id, COUNT(*) n')->pluck('n', 'enrollment_id');
        $lessons = DB::table('lessons')->join('units', 'units.id', '=', 'lessons.unit_id')->join('course_modules', 'course_modules.id', '=', 'units.module_id')
            ->whereIn('course_modules.course_id', $enrollments->pluck('course_id')->unique())
            ->whereNull('lessons.deleted_at')->whereNull('units.deleted_at')->whereNull('course_modules.deleted_at')
            ->groupBy('course_modules.course_id')->selectRaw('course_modules.course_id, COUNT(*) n')->pluck('n', 'course_id');

        return response()->json(['items' => $people->map(function ($p) use ($enrollments, $done, $lessons) {
            $mine = $enrollments->where('user_id', $p['id']);
            $total = 0;
            $completed = 0;
            foreach ($mine as $e) {
                $t = (int) ($lessons[$e->course_id] ?? 0);
                $total += $t;
                $completed += min((int) ($done[$e->id] ?? 0), $t);
            }

            return $p + ['activeCourses' => $mine->where('status', 'ACTIVE')->count(), 'completedCourses' => $mine->where('status', 'COMPLETED')->count(),
                'progressPercent' => $total === 0 ? null : self::num(floor($completed / $total * 1000 + 0.5) / 10)];
        })->all(), 'total' => $people->count(), 'limit' => $limit, 'includesLearning' => true]);
    }

    public function teachers(Request $request): JsonResponse
    {
        [$q, $limit] = $this->directoryQuery($request);
        $people = $this->byRole($request, self::TEACHER_ROLES, $q, $limit, true);
        $auth = $this->auth($request);
        $includes = Permission::allows('course.course.view', $auth->grants, $auth->denies);
        $authored = $includes ? DB::table('courses')->where('tenant_id', $auth->tenantId)->whereIn('created_by', $people->pluck('id'))->whereNull('deleted_at')
            ->groupBy('created_by')->selectRaw('created_by, COUNT(*) n')->pluck('n', 'created_by') : collect();

        return response()->json(['items' => $people->map(fn ($p) => $p + ['authoredCourses' => $includes ? (int) ($authored[$p['id']] ?? 0) : null])->all(),
            'total' => $people->count(), 'limit' => $limit, 'includesCourses' => $includes]);
    }

    private function directoryQuery(Request $request): array
    {
        $q = $request->validate(['q' => ['sometimes', 'nullable', 'string', 'max:160'], 'limit' => ['sometimes', 'integer', 'min:1', 'max:200']]);

        return [trim((string) ($q['q'] ?? '')), (int) ($q['limit'] ?? 50)];
    }

    private function byRole(Request $request, array $keys, string $q, int $limit, bool $withRoles): Collection
    {
        $tenantId = $this->auth($request)->tenantId;
        $roles = DB::table('user_roles as ur')->join('roles as r', 'r.id', '=', 'ur.role_id')->where('ur.tenant_id', $tenantId)->whereIn('r.key', $keys)
            ->where(fn ($w) => $w->whereNull('ur.expires_at')->orWhere('ur.expires_at', '>', now()))->get(['ur.user_id', 'r.key'])->groupBy('user_id');
        if ($roles->isEmpty()) {
            return collect();
        }

        return $this->members($request, $q)->whereIn('u.id', $roles->keys())->limit($limit)->get()->map(fn ($m) => [
            'id' => $m->id, 'name' => $m->name, 'email' => $m->email, 'membershipStatus' => $m->membership_status, 'joinedAt' => Iso::from($m->joined_at),
        ] + ($withRoles ? ['roles' => $roles[$m->id]->pluck('key')->unique()->sort()->values()->all()] : []));
    }

    // ---- helpers ------------------------------------------------------------------------------

    private function members(Request $request, string $q)
    {
        $query = DB::table('user_tenant_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')
            ->where('m.tenant_id', $this->auth($request)->tenantId)->whereNull('m.deleted_at');
        if ($q !== '') {
            // utf8mb4_unicode_ci is case-insensitive, which is what ILIKE gave on Postgres.
            $like = '%'.addcslashes($q, '%_\\').'%';
            $query->where(fn ($w) => $w->where('u.name', 'like', $like)->orWhere('u.email', 'like', $like));
        }

        return $query->orderBy('u.name')->select(['u.id', 'u.name', 'u.email', 'u.status', 'm.joined_at', 'm.status as membership_status']);
    }

    private function memberOr404(Request $request, string $userId): object
    {
        return $this->members($request, '')->where('m.user_id', $userId)->first() ?? throw ApiProblem::notFound('This person is not a member of this institute');
    }

    private function membership(string $tenantId, string $userId): ?object
    {
        return DB::table('user_tenant_memberships')->where('tenant_id', $tenantId)->where('user_id', $userId)->whereNull('deleted_at')->first();
    }

    private function memberByEmail(string $tenantId, string $email): bool
    {
        return DB::table('user_tenant_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')
            ->where('m.tenant_id', $tenantId)->where('u.email', strtolower(trim($email)))->whereNull('m.deleted_at')->exists();
    }

    private function revokeAll(string $tenantId, string $userId, string $reason): int
    {
        return DB::table('sessions')->where('tenant_id', $tenantId)->where('user_id', $userId)->whereNull('revoked_at')->where('expires_at', '>', now())
            ->update(['revoked_at' => now(), 'revoked_reason' => $reason]);
    }

    /** @return array<string, mixed> */
    private function member(object $r): array
    {
        return ['id' => $r->id, 'name' => $r->name, 'email' => $r->email, 'status' => $r->status, 'joinedAt' => Iso::from($r->joined_at), 'membershipStatus' => $r->membership_status];
    }

    /** contracts/admin parseUserImportCsv. @return array{0: list<array>, 1: list<array>} */
    public static function parseImportCsv(string $csv): array
    {
        $rows = [];
        $errors = [];
        $seen = [];
        $lines = preg_split('/\r?\n/', $csv);
        [$emailAt, $roleAt, $start] = [0, 1, 0];
        $cellsOf = fn (string $l) => array_map(fn ($c) => preg_replace('/^"|"$/', '', trim($c)), explode(',', $l));
        $first = strtolower($lines[0] ?? '');
        if (str_contains($first, 'email')) {
            $cells = $cellsOf($first);
            $find = function (string $needle) use ($cells) {
                foreach ($cells as $i => $c) {
                    if (str_contains($c, $needle)) {
                        return $i;
                    }
                }

                return -1;
            };
            $emailAt = $find('email');
            $role = $find('role');
            $roleAt = $role === -1 ? ($emailAt === 0 ? 1 : 0) : $role;
            $start = 1;
        }
        for ($i = $start; $i < count($lines); $i++) {
            $line = $i + 1;
            if (trim($lines[$i]) === '') {
                continue;
            }
            $cells = $cellsOf($lines[$i]);
            $email = strtolower($cells[$emailAt] ?? '');
            $roleKey = $cells[$roleAt] ?? '';
            if ($email === '') {
                $errors[] = ['line' => $line, 'reason' => 'No email address in this row'];
            } elseif (! preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/', $email)) {
                $errors[] = ['line' => $line, 'email' => $email, 'reason' => 'That is not a valid email address'];
            } elseif ($roleKey === '') {
                $errors[] = ['line' => $line, 'email' => $email, 'reason' => 'No role in this row'];
            } elseif (isset($seen[$email])) {
                $errors[] = ['line' => $line, 'email' => $email, 'reason' => 'This email appears earlier in the file'];
            } else {
                $seen[$email] = true;
                $rows[] = ['line' => $line, 'email' => $email, 'roleKey' => $roleKey];
            }
        }

        return [$rows, $errors];
    }

    private static function num(float $v): float|int
    {
        return floor($v) == $v ? (int) $v : $v;
    }
}
