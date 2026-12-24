<?php

namespace App\Http\Controllers;

use App\Services\Notifier;
use App\Support\ApiProblem;
use App\Support\AuthContext;
use App\Support\Iso;
use App\Support\Permission;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Staff, leave and the staff register (port of modules/hr). Leave is counted in half days over
 * the institute's working week, skipping holidays; paid leave is checked against the balance.
 *
 * A request that matches an approval rule (WorkflowController) runs through that chain: it
 * stays PENDING until the last step approves, and the chain decides whose turn it is.
 */
class HrController extends Controller
{
    private const DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5, 6];

    private const DATE = ['regex:/^\d{4}-\d{2}-\d{2}$/'];

    private const EMPLOYMENT = 'FULL_TIME,PART_TIME,CONTRACT,VISITING,INTERN';

    private const ATTENDANCE = 'PRESENT,ABSENT,LEAVE,HOLIDAY,WEEKLY_OFF,HALF_DAY';

    // ---- staff ----------------------------------------------------------------------------

    public function listStaff(Request $request): JsonResponse
    {
        $rows = $this->staffQuery($request)->when($request->query('includeExited') !== 'true', fn ($q) => $q->where('status', '!=', 'EXITED'))
            ->orderByRaw("FIELD(status, 'ACTIVE', 'ON_NOTICE', 'EXITED')")->orderBy('employee_code')->get();

        return response()->json(['items' => $this->presentStaff($request, $rows)]);
    }

    public function myStaff(Request $request): JsonResponse
    {
        $row = $this->staffByUser($request, $this->auth($request)->userId);

        return response()->json($row ? $this->presentStaff($request, collect([$row]))[0] : null);
    }

    public function showStaff(Request $request, string $id): JsonResponse
    {
        return response()->json($this->presentStaff($request, collect([$this->staffOr404($request, $id)]))[0]);
    }

    public function storeStaff(Request $request): JsonResponse
    {
        $dto = $request->validate(['userId' => ['required', 'uuid']] + $this->staffRules());
        $auth = $this->auth($request);
        if (! $this->isMember($auth->tenantId, $dto['userId'])) {
            throw ApiProblem::badRequest('That person is not a member of this institute. Invite them first.');
        }
        if ($this->staffByUser($request, $dto['userId'])) {
            throw ApiProblem::badRequest('That person already has a staff record');
        }
        $this->assertCodeFree($request, trim($dto['employeeCode']), null);
        $this->assertReportingLine($request, $dto['reportsToId'] ?? null, null);
        $id = (string) Str::uuid();
        DB::table('staff_profiles')->insert([
            'id' => $id, 'tenant_id' => $auth->tenantId, 'user_id' => $dto['userId'], 'status' => 'ACTIVE',
            'custom_fields' => json_encode((object) ($dto['customFields'] ?? [])), 'updated_at' => now(),
        ] + $this->staffColumns($dto));

        return response()->json($this->presentStaff($request, collect([$this->staffOr404($request, $id)]))[0], 201);
    }

    public function updateStaff(Request $request, string $id): JsonResponse
    {
        $this->staffOr404($request, $id);
        $dto = $request->validate($this->staffRules() + [
            'status' => ['required', 'in:ACTIVE,ON_NOTICE,EXITED'],
            'exitedOn' => ['sometimes', 'nullable', ...self::DATE],
        ]);
        $exited = $dto['exitedOn'] ?? null;
        $errors = [];
        if ($dto['status'] === 'EXITED' && ! $exited) {
            $errors['exitedOn'] = 'An exited colleague needs a last working day';
        } elseif ($dto['status'] !== 'EXITED' && $exited) {
            $errors['exitedOn'] = 'Only an exited colleague has a last working day';
        } elseif ($exited && $exited < $dto['joinedOn']) {
            $errors['exitedOn'] = 'The last working day cannot be before the joining date';
        }
        if ($errors) {
            throw ValidationException::withMessages($errors);
        }
        $this->assertCodeFree($request, trim($dto['employeeCode']), $id);
        $this->assertReportingLine($request, $dto['reportsToId'] ?? null, $id);
        $values = $this->staffColumns($dto) + ['status' => $dto['status'], 'exited_on' => $exited, 'updated_at' => now()];
        if (isset($dto['customFields'])) {
            $values['custom_fields'] = json_encode((object) $dto['customFields']);
        }
        DB::table('staff_profiles')->where('id', $id)->update($values);

        return response()->json($this->presentStaff($request, collect([$this->staffOr404($request, $id)]))[0]);
    }

    public function destroyStaff(Request $request, string $id): JsonResponse
    {
        $this->staffOr404($request, $id);
        DB::table('staff_profiles')->where('id', $id)->update(['deleted_at' => now(), 'reports_to_id' => null, 'updated_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    private function staffRules(): array
    {
        return [
            'employeeCode' => ['required', 'string', 'min:1', 'max:40'],
            'designation' => ['sometimes', 'nullable', 'string', 'max:120'],
            'department' => ['sometimes', 'nullable', 'string', 'max:120'],
            'employmentType' => ['sometimes', 'in:'.self::EMPLOYMENT],
            'joinedOn' => ['required', ...self::DATE],
            'reportsToId' => ['sometimes', 'nullable', 'uuid'],
            'workPhone' => ['sometimes', 'nullable', 'string', 'max:30'],
            'customFields' => ['sometimes', 'array'],
        ];
    }

    private function staffColumns(array $dto): array
    {
        $trim = fn ($v) => $v === null ? null : trim($v);

        return [
            'employee_code' => trim($dto['employeeCode']), 'designation' => $trim($dto['designation'] ?? null),
            'department' => $trim($dto['department'] ?? null), 'employment_type' => $dto['employmentType'] ?? 'FULL_TIME',
            'joined_on' => $dto['joinedOn'], 'reports_to_id' => $dto['reportsToId'] ?? null, 'work_phone' => $trim($dto['workPhone'] ?? null),
        ];
    }

    private function assertCodeFree(Request $request, string $code, ?string $exceptId): void
    {
        if ($this->staffQuery($request)->where('employee_code', $code)->when($exceptId, fn ($q) => $q->where('id', '!=', $exceptId))->exists()) {
            throw ApiProblem::badRequest('That employee code is already in use');
        }
    }

    private function assertReportingLine(Request $request, ?string $reportsToId, ?string $selfId): void
    {
        if (! $reportsToId) {
            return;
        }
        if ($reportsToId === $selfId) {
            throw ApiProblem::badRequest('Nobody reports to themselves');
        }
        if (! $this->staffQuery($request)->where('id', $reportsToId)->exists()) {
            throw ApiProblem::badRequest('That manager has no staff record');
        }
    }

    private function presentStaff(Request $request, Collection $rows): array
    {
        $managers = $this->staffQuery($request)->whereIn('id', $rows->pluck('reports_to_id')->filter()->unique())->pluck('user_id', 'id');
        $people = $this->members($this->auth($request)->tenantId, $rows->pluck('user_id')->merge($managers->values())->unique()->all());

        return $rows->map(fn ($r) => [
            'id' => $r->id, 'userId' => $r->user_id,
            'name' => $people[$r->user_id]->name ?? $r->employee_code, 'email' => $people[$r->user_id]->email ?? '',
            'employeeCode' => $r->employee_code, 'designation' => $r->designation, 'department' => $r->department,
            'employmentType' => $r->employment_type, 'status' => $r->status,
            'joinedOn' => substr((string) $r->joined_on, 0, 10), 'exitedOn' => $r->exited_on ? substr((string) $r->exited_on, 0, 10) : null,
            'reportsToId' => $r->reports_to_id,
            'reportsToName' => $r->reports_to_id && isset($managers[$r->reports_to_id]) ? ($people[$managers[$r->reports_to_id]]->name ?? null) : null,
            'workPhone' => $r->work_phone,
            'customFields' => (object) (json_decode($r->custom_fields ?? '{}', true) ?: []),
        ])->values()->all();
    }

    // ---- leave types and balances ---------------------------------------------------------

    public function leaveTypes(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'leave_types')->when($request->query('activeOnly') === 'true', fn ($q) => $q->where('is_active', 1))
            ->orderBy('name')->get();

        return response()->json(['items' => $rows->map(fn ($t) => self::presentType($t))->values()->all()]);
    }

    public function storeLeaveType(Request $request): JsonResponse
    {
        $dto = $this->leaveTypeDto($request);
        $this->assertTypeNameFree($request, $dto['name'], null);
        $id = (string) Str::uuid();
        DB::table('leave_types')->insert($dto + ['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'updated_at' => now()]);

        return response()->json(self::presentType($this->findOr404($request, 'leave_types', $id, 'Leave type not found')), 201);
    }

    public function updateLeaveType(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'leave_types', $id, 'Leave type not found');
        $dto = $this->leaveTypeDto($request);
        $this->assertTypeNameFree($request, $dto['name'], $id);
        DB::table('leave_types')->where('id', $id)->update($dto + ['updated_at' => now()]);

        return response()->json(self::presentType($this->findOr404($request, 'leave_types', $id, 'Leave type not found')));
    }

    public function retireLeaveType(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'leave_types', $id, 'Leave type not found');
        DB::table('leave_types')->where('id', $id)->update(['is_active' => 0, 'updated_at' => now()]);

        return response()->json(['retired' => true]);
    }

    private function leaveTypeDto(Request $request): array
    {
        $dto = $request->validate([
            'name' => ['required', 'string', 'min:1', 'max:80'],
            'annualHalfDays' => ['required', 'integer', 'min:0', 'max:730'],
            'paid' => ['sometimes', 'boolean'],
            'description' => ['sometimes', 'nullable', 'string', 'max:300'],
            'isActive' => ['sometimes', 'boolean'],
        ]);

        return ['name' => trim($dto['name']), 'annual_half_days' => $dto['annualHalfDays'], 'paid' => ($dto['paid'] ?? true) ? 1 : 0,
            'description' => isset($dto['description']) ? trim($dto['description']) : null, 'is_active' => ($dto['isActive'] ?? true) ? 1 : 0];
    }

    private function assertTypeNameFree(Request $request, string $name, ?string $exceptId): void
    {
        if ($this->scoped($request, 'leave_types')->where('name', $name)->when($exceptId, fn ($q) => $q->where('id', '!=', $exceptId))->exists()) {
            throw ApiProblem::badRequest('There is already a leave type with that name');
        }
    }

    public function setBalance(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'staffId' => ['required', 'uuid'],
            'leaveTypeId' => ['required', 'uuid'],
            'year' => ['required', 'integer', 'min:2000', 'max:2100'],
            'entitledHalfDays' => ['required', 'integer', 'min:0', 'max:730'],
            'note' => ['sometimes', 'nullable', 'string', 'max:300'],
        ]);
        $this->staffOr404($request, $dto['staffId']);
        $this->findOr404($request, 'leave_types', $dto['leaveTypeId'], 'Leave type not found');
        $tenantId = $this->auth($request)->tenantId;
        $key = ['tenant_id' => $tenantId, 'staff_id' => $dto['staffId'], 'leave_type_id' => $dto['leaveTypeId'], 'year' => $dto['year']];
        $values = ['entitled_half_days' => $dto['entitledHalfDays'], 'note' => isset($dto['note']) ? trim($dto['note']) : null, 'updated_at' => now()];
        if (DB::table('leave_balances')->where($key)->exists()) {
            DB::table('leave_balances')->where($key)->update($values);
        } else {
            DB::table('leave_balances')->insert($key + $values + ['id' => (string) Str::uuid()]);
        }

        return response()->json(['saved' => true]);
    }

    // ---- leave requests -------------------------------------------------------------------

    public function overview(Request $request): JsonResponse
    {
        $auth = $this->auth($request);
        $year = filter_var($request->query('year'), FILTER_VALIDATE_INT) ?: (int) CarbonImmutable::now('UTC')->year;
        $staff = $this->staffByUser($request, $auth->userId);
        $types = $this->scoped($request, 'leave_types')->where('is_active', 1)->orderBy('name')->get();
        $mine = $staff ? $this->leaveInYear($request, $staff->id, $year) : collect();

        return response()->json([
            'staffId' => $staff?->id,
            'balances' => $staff ? $this->balancesFor($request, $staff->id, $year, $types, $mine) : [],
            'mine' => $this->presentLeave($request, $mine),
            'toDecide' => $this->presentLeave($request, $this->decidableBy($request, $auth)),
            'types' => $types->map(fn ($t) => self::presentType($t))->values()->all(),
        ]);
    }

    public function pending(Request $request): JsonResponse
    {
        return response()->json(['items' => $this->presentLeave($request, $this->pendingLeave($request))]);
    }

    public function requestLeave(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'leaveTypeId' => ['required', 'uuid'],
            'fromDate' => ['required', ...self::DATE],
            'toDate' => ['required', ...self::DATE],
            'isHalfDay' => ['sometimes', 'boolean'],
            'reason' => ['required', 'string', 'min:1', 'max:500'],
        ]);
        $half = (bool) ($dto['isHalfDay'] ?? false);
        if ($dto['toDate'] < $dto['fromDate']) {
            throw ValidationException::withMessages(['toDate' => 'The range ends before it starts']);
        }
        if ($half && $dto['toDate'] !== $dto['fromDate']) {
            throw ValidationException::withMessages(['isHalfDay' => 'A half day is a single date']);
        }
        $auth = $this->auth($request);
        $staff = $this->staffByUser($request, $auth->userId);
        if (! $staff) {
            throw ApiProblem::badRequest('You have no staff record, so there is nothing to take leave from');
        }
        if ($staff->status === 'EXITED') {
            throw ApiProblem::badRequest('That staff record has been closed');
        }
        $type = $this->scoped($request, 'leave_types')->where('id', $dto['leaveTypeId'])->first();
        if (! $type || ! $type->is_active) {
            throw ApiProblem::badRequest('That kind of leave is not available');
        }
        [$workingDays, $holidays] = $this->calendar($request, $dto['fromDate'], $dto['toDate']);
        $halfDays = self::leaveHalfDays($dto['fromDate'], $dto['toDate'], $half, $workingDays, $holidays);
        if ($halfDays === 0) {
            throw ApiProblem::badRequest('Those dates are all holidays or non-working days');
        }
        $clash = $this->scoped($request, 'leave_requests', false)->where('staff_id', $staff->id)->whereIn('status', ['PENDING', 'APPROVED'])
            ->where('from_date', '<=', $dto['toDate'])->where('to_date', '>=', $dto['fromDate'])->exists();
        if ($clash) {
            throw ApiProblem::badRequest('You have already applied for leave over those dates');
        }
        if ($type->paid) {
            $year = (int) substr($dto['fromDate'], 0, 4);
            $balance = $this->balancesFor($request, $staff->id, $year, collect([$type]), $this->leaveInYear($request, $staff->id, $year))[0];
            $left = $balance['remainingHalfDays'];
            if ($left < $halfDays) {
                throw ApiProblem::badRequest("That is more {$type->name} than you have left this year (".self::formatHalfDays(max(0, $left)).')');
            }
        }
        $id = (string) Str::uuid();
        DB::table('leave_requests')->insert([
            'id' => $id, 'tenant_id' => $auth->tenantId, 'staff_id' => $staff->id, 'leave_type_id' => $type->id,
            'from_date' => $dto['fromDate'], 'to_date' => $dto['toDate'], 'is_half_day' => $half ? 1 : 0, 'half_days' => $halfDays,
            'reason' => trim($dto['reason']), 'status' => 'PENDING', 'updated_at' => now(),
        ]);
        $chain = WorkflowController::open($auth->tenantId, 'LEAVE_REQUEST', $id, $auth->userId, $halfDays);
        if ($chain) {
            DB::table('leave_requests')->where('id', $id)->update(['approval_request_id' => $chain]);
        }
        $this->notifyApprover($request, $staff, $dto['fromDate'], $dto['toDate'], $halfDays);

        return response()->json($this->presentLeave($request, $this->leaveRows($request)->where('leave_requests.id', $id)->get())[0], 201);
    }

    public function decide(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['approve' => ['required', 'boolean'], 'note' => ['sometimes', 'nullable', 'string', 'max:500']]);
        $auth = $this->auth($request);
        $row = $this->leaveOr404($request, $id);
        if ($row->status !== 'PENDING') {
            throw ApiProblem::badRequest('That request has already been decided');
        }
        if (! $this->mayDecide($request, $row, $auth)) {
            throw ApiProblem::forbidden('That request is not yours to decide');
        }
        // With a chain the leave row only changes once the chain has finished.
        if ($row->approval_request_id && WorkflowController::decide($row->approval_request_id, (bool) $dto['approve'], isset($dto['note']) ? trim($dto['note']) : null, $auth) === 'undecided') {
            return response()->json($this->presentLeave($request, collect([$this->leaveOr404($request, $id)]))[0]);
        }
        DB::table('leave_requests')->where('id', $id)->update([
            'status' => $dto['approve'] ? 'APPROVED' : 'REJECTED', 'decided_by' => $auth->userId, 'decided_at' => now(),
            'decision_note' => isset($dto['note']) ? trim($dto['note']) : null, 'updated_at' => now(),
        ]);
        app(\App\Services\Notifier::class)->notify($auth->tenantId, $row->staff_user_id, $dto['approve'] ? 'hr.leave.approved' : 'hr.leave.rejected',
            ['dates' => Notifier::dateRange($row->from_date, $row->to_date), 'days' => Notifier::halfDays((int) $row->half_days)], '/hr/leave');

        return response()->json($this->presentLeave($request, collect([$this->leaveOr404($request, $id)]))[0]);
    }

    public function cancel(Request $request, string $id): JsonResponse
    {
        $row = $this->leaveOr404($request, $id);
        if ($row->staff_user_id !== $this->auth($request)->userId) {
            throw ApiProblem::notFound('Leave request not found');
        }
        if (in_array($row->status, ['CANCELLED', 'REJECTED'], true)) {
            throw ApiProblem::badRequest('That request is already closed');
        }
        if ($row->status === 'APPROVED' && self::startOf($row->from_date) <= CarbonImmutable::now()->getTimestampMs()) {
            throw ApiProblem::badRequest('That leave has already started — ask for the register to be corrected');
        }
        if ($row->approval_request_id) {
            WorkflowController::cancelFor($this->auth($request)->tenantId, 'LEAVE_REQUEST', $row->id);
        }
        DB::table('leave_requests')->where('id', $id)->update(['status' => 'CANCELLED', 'updated_at' => now()]);

        return response()->json($this->presentLeave($request, collect([$this->leaveOr404($request, $id)]))[0]);
    }

    private function leaveRows(Request $request)
    {
        return $this->scoped($request, 'leave_requests', false)
            ->join('staff_profiles', 'staff_profiles.id', '=', 'leave_requests.staff_id')
            ->join('leave_types', 'leave_types.id', '=', 'leave_requests.leave_type_id')
            ->select('leave_requests.*', 'staff_profiles.user_id as staff_user_id', 'staff_profiles.reports_to_id as staff_reports_to_id',
                'leave_types.name as leave_type_name');
    }

    private function leaveOr404(Request $request, string $id): object
    {
        return $this->leaveRows($request)->where('leave_requests.id', $id)->first() ?? throw ApiProblem::notFound('Leave request not found');
    }

    private function leaveInYear(Request $request, string $staffId, int $year): Collection
    {
        return $this->leaveRows($request)->where('leave_requests.staff_id', $staffId)
            ->where('leave_requests.from_date', '>=', "{$year}-01-01")->where('leave_requests.from_date', '<', ($year + 1).'-01-01')
            ->orderByDesc('leave_requests.from_date')->get();
    }

    private function pendingLeave(Request $request): Collection
    {
        return $this->leaveRows($request)->where('leave_requests.status', 'PENDING')->orderBy('leave_requests.from_date')->limit(200)->get();
    }

    private function balancesFor(Request $request, string $staffId, int $year, Collection $types, Collection $requests): array
    {
        $set = $this->scoped($request, 'leave_balances', false)->where('staff_id', $staffId)->where('year', $year)->pluck('entitled_half_days', 'leave_type_id');

        return $types->map(function ($t) use ($set, $requests, $year) {
            $relevant = $requests->where('leave_type_id', $t->id);
            $taken = (int) $relevant->where('status', 'APPROVED')->sum('half_days');
            $pending = (int) $relevant->where('status', 'PENDING')->sum('half_days');
            $entitled = isset($set[$t->id]) ? (int) $set[$t->id] : (int) $t->annual_half_days;

            return ['leaveTypeId' => $t->id, 'leaveTypeName' => $t->name, 'paid' => (bool) $t->paid, 'year' => $year,
                'entitledHalfDays' => $entitled, 'takenHalfDays' => $taken, 'pendingHalfDays' => $pending,
                'remainingHalfDays' => $entitled - $taken - $pending];
        })->values()->all();
    }

    /** The reporting manager, else the configured fallback approver; nobody is nudged about their own request. */
    private function notifyApprover(Request $request, object $staff, string $from, string $to, int $halfDays): void
    {
        $auth = $this->auth($request);
        $approver = $staff->reports_to_id ? $this->scoped($request, 'staff_profiles')->where('id', $staff->reports_to_id)->value('user_id') : null;
        $approver ??= $this->scoped($request, 'hr_settings', false)->value('fallback_approver_id');
        if (! $approver || $approver === $auth->userId) {
            return;
        }
        $name = DB::table('users')->where('id', $staff->user_id)->value('name') ?? 'A colleague';
        app(Notifier::class)->notify($auth->tenantId, $approver, 'hr.leave.requested',
            ['staffName' => $name, 'dates' => Notifier::dateRange($from, $to), 'days' => Notifier::halfDays($halfDays)], '/hr/leave');
    }

    private function mayDecide(Request $request, object $row, AuthContext $auth): bool
    {
        if ($row->staff_user_id === $auth->userId || ! Permission::allows('hr.leave.approve', $auth->grants, $auth->denies)) {
            return false;
        }
        // A chain narrows: the key says they may decide leave at all, the chain says whose turn it is.
        if ($row->approval_request_id) {
            return WorkflowController::mayDecideNow($row->approval_request_id, $auth);
        }
        if (Permission::allows('hr.leave.view', $auth->grants, $auth->denies)) {
            return true;
        }
        $me = $this->staffByUser($request, $auth->userId);

        return $me !== null && $row->staff_reports_to_id === $me->id;
    }

    private function decidableBy(Request $request, AuthContext $auth): Collection
    {
        if (! Permission::allows('hr.leave.approve', $auth->grants, $auth->denies)) {
            return collect();
        }

        return $this->pendingLeave($request)->filter(fn ($r) => $this->mayDecide($request, $r, $auth))->values();
    }

    private function presentLeave(Request $request, Collection $rows): array
    {
        $auth = $this->auth($request);
        $people = $this->members($auth->tenantId, $rows->pluck('staff_user_id')->unique()->all());
        $now = CarbonImmutable::now()->getTimestampMs();

        return $rows->map(function ($r) use ($people, $auth, $now, $request) {
            $own = $r->staff_user_id === $auth->userId;

            return [
                'id' => $r->id, 'staffId' => $r->staff_id, 'staffName' => $people[$r->staff_user_id]->name ?? 'A colleague',
                'leaveTypeId' => $r->leave_type_id, 'leaveTypeName' => $r->leave_type_name,
                'fromDate' => substr((string) $r->from_date, 0, 10), 'toDate' => substr((string) $r->to_date, 0, 10),
                'isHalfDay' => (bool) $r->is_half_day, 'halfDays' => (int) $r->half_days, 'reason' => $r->reason, 'status' => $r->status,
                'decidedBy' => $r->decided_by, 'decidedAt' => Iso::from($r->decided_at), 'decisionNote' => $r->decision_note,
                'approvalRequestId' => $r->approval_request_id,
                'canCancel' => $own && ($r->status === 'PENDING' || ($r->status === 'APPROVED' && self::startOf($r->from_date) > $now)),
                'canDecide' => $r->status === 'PENDING' && $this->mayDecide($request, $r, $auth),
                'createdAt' => Iso::from($r->created_at),
            ];
        })->values()->all();
    }

    // ---- register, holidays, settings -----------------------------------------------------

    public function register(Request $request): JsonResponse
    {
        $date = $request->query('date') ?? CarbonImmutable::now('UTC')->toDateString();
        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) $date)) {
            throw ApiProblem::badRequest('Use YYYY-MM-DD');
        }

        return response()->json($this->registerFor($request, $date));
    }

    public function mark(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'date' => ['required', ...self::DATE],
            'entries' => ['required', 'array', 'min:1', 'max:500'],
            'entries.*.staffId' => ['required', 'uuid'],
            'entries.*.status' => ['required', 'in:'.self::ATTENDANCE],
            'entries.*.note' => ['sometimes', 'nullable', 'string', 'max:200'],
        ]);
        if (self::startOf($dto['date']) > CarbonImmutable::now()->getTimestampMs()) {
            throw ApiProblem::badRequest('The register cannot be marked for a day that has not happened');
        }
        $known = $this->staffQuery($request)->where('status', '!=', 'EXITED')->pluck('id')->flip();
        foreach ($dto['entries'] as $e) {
            if (! isset($known[$e['staffId']])) {
                throw ApiProblem::badRequest('That staff record is not on the register');
            }
        }
        $auth = $this->auth($request);
        DB::transaction(function () use ($dto, $auth) {
            foreach ($dto['entries'] as $e) {
                $key = ['tenant_id' => $auth->tenantId, 'staff_id' => $e['staffId'], 'date' => $dto['date']];
                $values = ['status' => $e['status'], 'note' => isset($e['note']) ? trim($e['note']) : null, 'marked_by' => $auth->userId, 'updated_at' => now()];
                if (DB::table('staff_attendance')->where($key)->exists()) {
                    DB::table('staff_attendance')->where($key)->update($values);
                } else {
                    DB::table('staff_attendance')->insert($key + $values + ['id' => (string) Str::uuid()]);
                }
            }
        });

        return response()->json($this->registerFor($request, $dto['date']));
    }

    public function myRegister(Request $request): JsonResponse
    {
        $now = CarbonImmutable::now('UTC');
        $from = $request->query('from') ?? $now->subDays(30)->toDateString();
        $to = $request->query('to') ?? $now->toDateString();
        $staff = $this->staffByUser($request, $this->auth($request)->userId);
        if (! $staff) {
            return response()->json([]);
        }
        $name = $this->members($this->auth($request)->tenantId, [$staff->user_id])[$staff->user_id]->name ?? $staff->employee_code;
        $marks = $this->scoped($request, 'staff_attendance', false)->where('staff_id', $staff->id)
            ->where('date', '>=', $from)->where('date', '<=', $to)->orderByDesc('date')->get();

        return response()->json($marks->map(fn ($m) => [
            'date' => substr((string) $m->date, 0, 10), 'closedReason' => null,
            'rows' => [[
                'staffId' => $staff->id, 'staffName' => $name, 'employeeCode' => $staff->employee_code, 'department' => $staff->department,
                'status' => $m->status, 'checkIn' => Iso::from($m->check_in), 'checkOut' => Iso::from($m->check_out), 'note' => $m->note, 'onLeave' => false,
            ]],
        ])->values()->all());
    }

    private function registerFor(Request $request, string $date): array
    {
        $staff = $this->staffQuery($request)->where('status', '!=', 'EXITED')
            ->orderByRaw("FIELD(status, 'ACTIVE', 'ON_NOTICE', 'EXITED')")->orderBy('employee_code')->get();
        $marks = $this->scoped($request, 'staff_attendance', false)->where('date', $date)->get()->keyBy('staff_id');
        $onLeave = $this->scoped($request, 'leave_requests', false)->where('status', 'APPROVED')
            ->where('from_date', '<=', $date)->where('to_date', '>=', $date)->pluck('staff_id')->flip();
        $holiday = $this->scoped($request, 'holidays', false)->where('date', $date)->first();
        $people = $this->members($this->auth($request)->tenantId, $staff->pluck('user_id')->all());

        return [
            'date' => $date,
            'closedReason' => $holiday ? $holiday->name : (in_array(self::isoWeekday($date), $this->settings($request)['workingDays'], true) ? null : 'Weekly off'),
            'rows' => $staff->map(fn ($s) => [
                'staffId' => $s->id, 'staffName' => $people[$s->user_id]->name ?? $s->employee_code, 'employeeCode' => $s->employee_code,
                'department' => $s->department, 'status' => $marks[$s->id]->status ?? null,
                'checkIn' => Iso::from($marks[$s->id]->check_in ?? null), 'checkOut' => Iso::from($marks[$s->id]->check_out ?? null),
                'note' => $marks[$s->id]->note ?? null, 'onLeave' => isset($onLeave[$s->id]),
            ])->values()->all(),
        ];
    }

    public function holidays(Request $request): JsonResponse
    {
        $year = filter_var($request->query('year'), FILTER_VALIDATE_INT) ?: (int) CarbonImmutable::now('UTC')->year;
        $rows = $this->scoped($request, 'holidays', false)->whereBetween('date', ["{$year}-01-01", "{$year}-12-31"])->orderBy('date')->get();

        return response()->json(['items' => $rows->map(fn ($h) => self::presentHoliday($h))->values()->all()]);
    }

    public function addHoliday(Request $request): JsonResponse
    {
        $dto = $request->validate(['date' => ['required', ...self::DATE], 'name' => ['required', 'string', 'max:120']]);
        $name = trim($dto['name']);
        if ($name === '') {
            throw ValidationException::withMessages(['name' => 'The name field is required.']);
        }
        if ($this->scoped($request, 'holidays', false)->where('date', $dto['date'])->exists()) {
            throw ApiProblem::badRequest('That day is already a holiday');
        }
        $id = (string) Str::uuid();
        DB::table('holidays')->insert(['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'date' => $dto['date'], 'name' => $name]);

        return response()->json(self::presentHoliday($this->findOr404($request, 'holidays', $id, 'Holiday not found', false)), 201);
    }

    public function removeHoliday(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'holidays', $id, 'Holiday not found', false);
        DB::table('holidays')->where('id', $id)->delete();

        return response()->json(['deleted' => true]);
    }

    public function getSettings(Request $request): JsonResponse
    {
        return response()->json($this->settings($request));
    }

    public function saveSettings(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'workingDays' => ['required', 'array', 'min:1', 'max:7'],
            'workingDays.*' => ['integer', 'min:1', 'max:7'],
            'fallbackApproverId' => ['sometimes', 'nullable', 'uuid'],
        ]);
        $tenantId = $this->auth($request)->tenantId;
        $approver = $dto['fallbackApproverId'] ?? null;
        if ($approver && ! $this->isMember($tenantId, $approver)) {
            throw ApiProblem::badRequest('That person is not a member of this institute');
        }
        $days = array_values(array_unique(array_map('intval', $dto['workingDays'])));
        sort($days);
        $values = ['working_days' => json_encode($days), 'fallback_approver_id' => $approver, 'updated_at' => now()];
        if (DB::table('hr_settings')->where('tenant_id', $tenantId)->exists()) {
            DB::table('hr_settings')->where('tenant_id', $tenantId)->update($values);
        } else {
            DB::table('hr_settings')->insert($values + ['tenant_id' => $tenantId]);
        }

        return response()->json(['workingDays' => $days, 'fallbackApproverId' => $approver]);
    }

    /** @return array{workingDays: list<int>, fallbackApproverId: ?string} */
    private function settings(Request $request): array
    {
        $row = DB::table('hr_settings')->where('tenant_id', $this->auth($request)->tenantId)->first();
        $days = $row ? (json_decode($row->working_days ?? '[]', true) ?: []) : [];

        return ['workingDays' => $days ? array_map('intval', $days) : self::DEFAULT_WORKING_DAYS, 'fallbackApproverId' => $row?->fallback_approver_id];
    }

    /** @return array{0: list<int>, 1: list<string>} */
    private function calendar(Request $request, string $from, string $to): array
    {
        $holidays = $this->scoped($request, 'holidays', false)->whereBetween('date', [$from, $to])->pluck('date')
            ->map(fn ($d) => substr((string) $d, 0, 10))->all();

        return [$this->settings($request)['workingDays'], $holidays];
    }

    // ---- shared ---------------------------------------------------------------------------

    private function staffQuery(Request $request)
    {
        return $this->scoped($request, 'staff_profiles');
    }

    private function staffOr404(Request $request, string $id): object
    {
        return $this->staffQuery($request)->where('id', $id)->first() ?? throw ApiProblem::notFound('Staff record not found');
    }

    private function staffByUser(Request $request, string $userId): ?object
    {
        return $this->staffQuery($request)->where('user_id', $userId)->first();
    }

    private function isMember(string $tenantId, string $userId): bool
    {
        return DB::table('user_tenant_memberships')->where('tenant_id', $tenantId)->where('user_id', $userId)->where('status', 'ACTIVE')->whereNull('deleted_at')->exists();
    }

    /** Active members of this institute, by user id. */
    private function members(string $tenantId, array $ids): Collection
    {
        return DB::table('users')->join('user_tenant_memberships as m', 'm.user_id', '=', 'users.id')
            ->where('m.tenant_id', $tenantId)->where('m.status', 'ACTIVE')->whereNull('m.deleted_at')->whereIn('users.id', $ids)
            ->get(['users.id', 'users.name', 'users.email'])->keyBy('id');
    }

    private static function presentType(object $t): array
    {
        return ['id' => $t->id, 'name' => $t->name, 'annualHalfDays' => (int) $t->annual_half_days, 'paid' => (bool) $t->paid,
            'description' => $t->description, 'isActive' => (bool) $t->is_active];
    }

    private static function presentHoliday(object $h): array
    {
        return ['id' => $h->id, 'date' => substr((string) $h->date, 0, 10), 'name' => $h->name];
    }

    // ---- calendar arithmetic (contracts/hr) -----------------------------------------------

    public static function isoWeekday(string $date): int
    {
        return (int) CarbonImmutable::parse($date.' 00:00:00', 'UTC')->format('N');
    }

    /** @return list<string> at most 366 dates */
    public static function datesBetween(string $from, string $to): array
    {
        $out = [];
        $cursor = CarbonImmutable::parse($from, 'UTC');
        $end = CarbonImmutable::parse($to, 'UTC');
        while ($cursor->lte($end) && count($out) < 366) {
            $out[] = $cursor->toDateString();
            $cursor = $cursor->addDay();
        }

        return $out;
    }

    public static function leaveHalfDays(string $from, string $to, bool $half, array $workingDays, array $holidays): int
    {
        $closed = array_flip($holidays);
        $open = fn (string $d) => in_array(self::isoWeekday($d), $workingDays, true) && ! isset($closed[$d]);
        if ($half) {
            return $open($from) ? 1 : 0;
        }

        return count(array_filter(self::datesBetween($from, $to), $open)) * 2;
    }

    public static function formatHalfDays(int $halfDays): string
    {
        $whole = intdiv($halfDays, 2);
        $hasHalf = $halfDays % 2 === 1;
        if ($whole === 0) {
            return $hasHalf ? '½ day' : '0 days';
        }

        return $whole.($hasHalf ? '½' : '').' '.($whole === 1 && ! $hasHalf ? 'day' : 'days');
    }

    private static function startOf(string $date): int
    {
        return CarbonImmutable::parse(substr($date, 0, 10).' 00:00:00', 'UTC')->getTimestampMs();
    }
}
