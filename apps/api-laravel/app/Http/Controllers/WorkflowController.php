<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\AuthContext;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Approval chains (modules/workflow): the rules an institute configures (`/workflow/rules`) and
 * the engine leave requests run through. A rule matches by size (`minHalfDays`), lowest priority
 * number first; its steps go to the reporting manager, a named person, or anyone with the key.
 * A chain only ever narrows who may decide — the caller's permission is checked first.
 */
class WorkflowController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $subject = $request->query('subject') === 'LEAVE_REQUEST' ? 'LEAVE_REQUEST' : null;

        return response()->json(['items' => self::rules($this->auth($request)->tenantId, $subject)]);
    }

    public function store(Request $request): JsonResponse
    {
        $dto = $this->validated($request);
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::transaction(function () use ($dto, $auth, $id, $now) {
            DB::table('approval_rules')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'subject' => $dto['subject'], 'name' => $dto['name'],
                'condition' => json_encode((object) $dto['condition']), 'priority' => $dto['priority'], 'is_active' => $dto['isActive'],
                'created_by' => $auth->userId, 'created_at' => $now, 'updated_at' => $now]);
            self::replaceSteps($id, $auth->tenantId, $dto['steps']);
        });

        return response()->json($this->rule($request, $id), 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'approval_rules', $id, 'Rule not found');
        $dto = $this->validated($request);
        DB::transaction(function () use ($request, $id, $dto) {
            // The subject is fixed once a rule exists, as in NestJS.
            $this->scoped($request, 'approval_rules')->where('id', $id)->update(['name' => $dto['name'], 'condition' => json_encode((object) $dto['condition']),
                'priority' => $dto['priority'], 'is_active' => $dto['isActive'], 'updated_at' => CarbonImmutable::now()]);
            self::replaceSteps($id, $this->auth($request)->tenantId, $dto['steps']);
        });

        return response()->json($this->rule($request, $id));
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'approval_rules', $id, 'Rule not found');
        $this->scoped($request, 'approval_rules')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now(), 'is_active' => false]);

        return response()->json(['deleted' => true]);
    }

    private function validated(Request $request): array
    {
        if (is_string($request->input('name'))) {
            $request->merge(['name' => trim($request->input('name'))]);
        }
        $dto = $request->validate([
            'subject' => ['required', 'in:LEAVE_REQUEST'],
            'name' => ['required', 'string', 'min:1', 'max:120'],
            'condition' => ['sometimes', 'array'],
            'condition.minHalfDays' => ['sometimes', 'integer', 'min:0', 'max:730'],
            'priority' => ['sometimes', 'integer', 'min:0', 'max:999'],
            'isActive' => ['sometimes', 'boolean'],
            'steps' => ['required', 'array', 'min:1', 'max:5'],
            'steps.*.approverKind' => ['required', 'in:REPORTING_MANAGER,USER,PERMISSION'],
            'steps.*.approverId' => ['sometimes', 'nullable', 'uuid'],
            'steps.*.label' => ['required', 'string', 'max:80'],
        ]);
        $errors = [];
        $steps = [];
        foreach ($dto['steps'] as $i => $s) {
            $label = trim($s['label']);
            if ($label === '') {
                $errors["steps.{$i}.label"] = 'Give the step a label';
            }
            $who = $s['approverId'] ?? null;
            if ($s['approverKind'] === 'USER' && ! $who) {
                $errors["steps.{$i}.approverId"] = 'Name the person this step goes to';
            }
            if ($s['approverKind'] !== 'USER' && $who) {
                $errors["steps.{$i}.approverId"] = 'Only a named-person step has a person';
            }
            $steps[] = ['approverKind' => $s['approverKind'], 'approverId' => $who, 'label' => $label];
        }
        if ($errors) {
            throw ValidationException::withMessages($errors);
        }
        $condition = isset($dto['condition']['minHalfDays']) ? ['minHalfDays' => (int) $dto['condition']['minHalfDays']] : [];

        return ['subject' => $dto['subject'], 'name' => $dto['name'], 'condition' => $condition, 'priority' => (int) ($dto['priority'] ?? 100),
            'isActive' => (bool) ($dto['isActive'] ?? true), 'steps' => $steps];
    }

    private function rule(Request $request, string $id): array
    {
        foreach (self::rules($this->auth($request)->tenantId, null) as $rule) {
            if ($rule['id'] === $id) {
                return $rule;
            }
        }
        throw ApiProblem::notFound('Rule not found');
    }

    private static function replaceSteps(string $ruleId, string $tenantId, array $steps): void
    {
        DB::table('approval_steps')->where('rule_id', $ruleId)->delete();
        DB::table('approval_steps')->insert(array_map(fn ($s, $i) => ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'rule_id' => $ruleId,
            'position' => $i + 1, 'approver_kind' => $s['approverKind'], 'approver_id' => $s['approverId'], 'label' => $s['label']], $steps, array_keys($steps)));
    }

    /** Live rules with their steps, by subject then priority (workflow.repository listRules). */
    public static function rules(string $tenantId, ?string $subject): array
    {
        $rows = DB::table('approval_rules')->where('tenant_id', $tenantId)->whereNull('deleted_at')
            ->when($subject, fn ($q) => $q->where('subject', $subject))->orderBy('subject')->orderBy('priority')->get();
        $steps = DB::table('approval_steps')->whereIn('rule_id', $rows->pluck('id'))->orderBy('position')->get()->groupBy('rule_id');
        $people = DB::table('user_tenant_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('m.tenant_id', $tenantId)
            ->where('m.status', 'ACTIVE')->whereIn('m.user_id', $steps->flatten()->pluck('approver_id')->filter()->unique())->pluck('u.name', 'm.user_id');

        return $rows->map(fn ($r) => [
            'id' => $r->id, 'subject' => $r->subject, 'name' => $r->name, 'condition' => json_decode($r->condition ?? '{}') ?: new \stdClass,
            'priority' => (int) $r->priority, 'isActive' => (bool) $r->is_active,
            'steps' => ($steps[$r->id] ?? collect())->map(fn ($s) => ['id' => $s->id, 'position' => (int) $s->position, 'approverKind' => $s->approver_kind,
                'approverId' => $s->approver_id, 'approverName' => $s->approver_id ? ($people[$s->approver_id] ?? null) : null, 'label' => $s->label])->values()->all(),
        ])->values()->all();
    }

    // ---- the engine, used by HrController ----------------------------------------------------

    /** Open a chain when a rule matches; null means the single-approver path applies. */
    public static function open(string $tenantId, string $subject, string $subjectId, string $requestedBy, int $halfDays): ?string
    {
        $rule = collect(self::rules($tenantId, $subject))->filter(fn ($r) => $r['isActive'])->sortBy('priority')
            ->first(fn ($r) => $halfDays >= (int) ($r['condition']->minHalfDays ?? 0));
        if (! $rule || ! $rule['steps']) {
            return null;
        }
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('approval_requests')->insert(['id' => $id, 'tenant_id' => $tenantId, 'subject' => $subject, 'subject_id' => $subjectId,
            'rule_id' => $rule['id'], 'requested_by' => $requestedBy, 'status' => 'PENDING', 'current_step' => 1, 'created_at' => $now, 'updated_at' => $now]);

        return $id;
    }

    public static function mayDecideNow(string $requestId, AuthContext $user): bool
    {
        $req = DB::table('approval_requests')->where('tenant_id', $user->tenantId)->where('id', $requestId)->first();
        if (! $req || $req->status !== 'PENDING' || $req->requested_by === $user->userId) {
            return false;
        }
        $step = DB::table('approval_steps')->where('rule_id', $req->rule_id)->where('position', $req->current_step)->first();
        if (! $step) {
            return false;
        }

        return match ($step->approver_kind) {
            'USER' => $step->approver_id === $user->userId,
            'REPORTING_MANAGER' => (function () use ($req, $user) {
                $staff = fn (string $col, string $v) => DB::table('staff_profiles')->where('tenant_id', $user->tenantId)->where($col, $v)->whereNull('deleted_at')->first();
                $applicant = $staff('user_id', $req->requested_by);
                $manager = $applicant?->reports_to_id ? $staff('id', $applicant->reports_to_id) : null;

                return $manager?->user_id === $user->userId;
            })(),
            default => true, // PERMISSION: the hr.leave.approve key the caller already passed
        };
    }

    /** Record one decision; returns approved, rejected or undecided (more steps to go). */
    public static function decide(string $requestId, bool $approve, ?string $note, AuthContext $user): string
    {
        $req = DB::table('approval_requests')->where('tenant_id', $user->tenantId)->where('id', $requestId)->first();
        if (! $req) {
            throw ApiProblem::notFound('Approval not found');
        }
        if ($req->status !== 'PENDING') {
            throw ApiProblem::badRequest('That approval is already closed');
        }
        $now = CarbonImmutable::now();
        DB::table('approval_actions')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $user->tenantId, 'request_id' => $requestId,
            'step' => $req->current_step, 'actor_id' => $user->userId, 'approved' => $approve, 'note' => $note, 'created_at' => $now]);
        $set = fn (array $v) => DB::table('approval_requests')->where('id', $requestId)->update($v + ['updated_at' => $now]);
        if (! $approve) {
            $set(['status' => 'REJECTED']);

            return 'rejected';
        }
        if ($req->current_step >= DB::table('approval_steps')->where('rule_id', $req->rule_id)->count()) {
            $set(['status' => 'APPROVED']);

            return 'approved';
        }
        $set(['current_step' => $req->current_step + 1]);

        return 'undecided';
    }

    public static function cancelFor(string $tenantId, string $subject, string $subjectId): void
    {
        DB::table('approval_requests')->where('tenant_id', $tenantId)->where('subject', $subject)->where('subject_id', $subjectId)
            ->where('status', 'PENDING')->update(['status' => 'CANCELLED', 'updated_at' => CarbonImmutable::now()]);
    }
}
