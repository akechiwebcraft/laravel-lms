<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** Live classes on an external meeting link, attendance, the course register and regularisation (port of modules/live). */
class LiveController extends Controller
{
    private const STATUSES = 'PRESENT,LATE,ABSENT,EXCUSED';

    private const JOIN_OPENS_MINUTES_BEFORE = 15;

    // ---- sessions (staff) ---------------------------------------------------------------------

    public function index(Request $request): JsonResponse
    {
        $q = $request->validate(['courseId' => ['sometimes', 'uuid'], 'status' => ['sometimes', 'in:SCHEDULED,CANCELLED,ENDED'],
            'page' => ['sometimes', 'integer', 'min:1'], 'pageSize' => ['sometimes', 'integer', 'min:1', 'max:100']]);
        $page = (int) ($q['page'] ?? 1);
        $size = (int) ($q['pageSize'] ?? 20);
        $base = $this->scoped($request, 'live_sessions')->when($q['courseId'] ?? null, fn ($w, $v) => $w->where('course_id', $v))
            ->when($q['status'] ?? null, fn ($w, $v) => $w->where('status', $v));
        $total = (clone $base)->count();
        $rows = $base->orderByDesc('starts_at')->offset(($page - 1) * $size)->limit($size)->get();

        return response()->json(['items' => $this->present($rows, true), 'page' => $page, 'pageSize' => $size, 'total' => $total]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return response()->json($this->one($request, $id));
    }

    public function store(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'courseId' => ['required', 'uuid'], 'title' => ['required', 'string', 'min:3', 'max:160'], 'description' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'batchId' => ['sometimes', 'nullable', 'uuid'], 'provider' => ['sometimes', 'in:EXTERNAL'], 'joinUrl' => ['required', 'url', 'max:2000'],
            'hostId' => ['sometimes', 'nullable', 'uuid'], 'room' => ['sometimes', 'nullable', 'string', 'max:120'],
            'startsAt' => ['required', 'date'], 'endsAt' => ['required', 'date'],
            'repeat' => ['sometimes', 'array'], 'repeat.frequency' => ['required_with:repeat', 'in:DAILY,WEEKLY'],
            'repeat.daysOfWeek' => ['sometimes', 'array', 'max:7'], 'repeat.daysOfWeek.*' => ['integer', 'min:0', 'max:6'],
            'repeat.count' => ['required_with:repeat', 'integer', 'min:2', 'max:60'], 'ignoreConflicts' => ['sometimes', 'boolean'],
        ]);
        $starts = CarbonImmutable::parse($dto['startsAt'])->utc();
        $ends = CarbonImmutable::parse($dto['endsAt'])->utc();
        if ($ends->lte($starts)) {
            throw ValidationException::withMessages(['endsAt' => 'A class must end after it starts']);
        }
        $this->findOr404($request, 'courses', $dto['courseId'], 'Course not found');
        $this->assertBatch($request, $dto['batchId'] ?? null, $dto['courseId']);
        $this->assertHost($request, $dto['hostId'] ?? null);
        $room = trim((string) ($dto['room'] ?? '')) ?: null;
        $occurrences = self::expandSeries($starts, $ends, $dto['repeat'] ?? null);
        if (! ($dto['ignoreConflicts'] ?? false)) {
            $clash = $this->conflict($request, $occurrences, $dto['hostId'] ?? null, $room, $dto['batchId'] ?? null);
            if ($clash) {
                throw ApiProblem::conflict($clash);
            }
        }
        $auth = $this->auth($request);
        $seriesId = count($occurrences) > 1 ? (string) Str::uuid() : null;
        $first = null;
        DB::transaction(function () use ($occurrences, $dto, $auth, $seriesId, $room, &$first) {
            foreach ($occurrences as [$s, $e]) {
                $id = (string) Str::uuid();
                $first ??= $id;
                DB::table('live_sessions')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'course_id' => $dto['courseId'], 'batch_id' => $dto['batchId'] ?? null,
                    'title' => $dto['title'], 'description' => $dto['description'] ?? null, 'provider' => $dto['provider'] ?? 'EXTERNAL', 'join_url' => $dto['joinUrl'],
                    'host_id' => $dto['hostId'] ?? null, 'room' => $room, 'series_id' => $seriesId, 'starts_at' => $s, 'ends_at' => $e,
                    'created_by' => $auth->userId, 'created_at' => now(), 'updated_at' => now()]);
            }
        });

        return response()->json($this->one($request, $first), 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['title' => ['sometimes', 'string', 'min:3', 'max:160'], 'description' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'batchId' => ['sometimes', 'nullable', 'uuid'], 'joinUrl' => ['sometimes', 'url', 'max:2000'], 'hostId' => ['sometimes', 'nullable', 'uuid'],
            'room' => ['sometimes', 'nullable', 'string', 'max:120'], 'startsAt' => ['sometimes', 'date'], 'endsAt' => ['sometimes', 'date']]);
        $existing = $this->sessionOr404($request, $id);
        $starts = isset($dto['startsAt']) ? CarbonImmutable::parse($dto['startsAt'])->utc() : CarbonImmutable::parse($existing->starts_at, 'UTC');
        $ends = isset($dto['endsAt']) ? CarbonImmutable::parse($dto['endsAt'])->utc() : CarbonImmutable::parse($existing->ends_at, 'UTC');
        if ($ends->lte($starts)) {
            throw ApiProblem::badRequest('A class must end after it starts');
        }
        $this->assertBatch($request, $dto['batchId'] ?? null, $existing->course_id);
        $this->assertHost($request, $dto['hostId'] ?? null);
        $map = ['title' => 'title', 'description' => 'description', 'batchId' => 'batch_id', 'joinUrl' => 'join_url', 'hostId' => 'host_id'];
        $fields = [];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $dto)) {
                $fields[$column] = $dto[$key];
            }
        }
        if (array_key_exists('room', $dto)) {
            $fields['room'] = trim((string) $dto['room']) ?: null;
        }
        if (isset($dto['startsAt'])) {
            $fields['starts_at'] = $starts;
        }
        if (isset($dto['endsAt'])) {
            $fields['ends_at'] = $ends;
        }
        DB::table('live_sessions')->where('id', $id)->update($fields + ['updated_at' => now()]);

        return response()->json($this->one($request, $id));
    }

    public function cancel(Request $request, string $id): JsonResponse
    {
        if ($this->sessionOr404($request, $id)->status !== 'SCHEDULED') {
            throw ApiProblem::badRequest('Only a scheduled class can be cancelled');
        }
        DB::table('live_sessions')->where('id', $id)->update(['status' => 'CANCELLED', 'updated_at' => now()]);

        // NestJS returns the class without its host's name here.
        return response()->json($this->present($this->scoped($request, 'live_sessions')->where('id', $id)->get(), true, false)[0], 201);
    }

    public function cancelSeries(Request $request, string $id): JsonResponse
    {
        $existing = $this->sessionOr404($request, $id);
        if (! $existing->series_id) {
            throw ApiProblem::badRequest('That class is not part of a repeating set');
        }
        $count = $this->scoped($request, 'live_sessions')->where('series_id', $existing->series_id)->where('status', 'SCHEDULED')
            ->where('starts_at', '>=', $existing->starts_at)->update(['status' => 'CANCELLED', 'updated_at' => now()]);

        return response()->json(['cancelled' => $count], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $this->sessionOr404($request, $id);
        DB::table('live_sessions')->where('id', $id)->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    // ---- attendance ---------------------------------------------------------------------------

    public function sheet(Request $request, string $id): JsonResponse
    {
        return response()->json($this->attendanceSheet($request, $this->sessionOr404($request, $id)));
    }

    public function mark(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['entries' => ['required', 'array', 'min:1', 'max:500'], 'entries.*.userId' => ['required', 'uuid'],
            'entries.*.status' => ['required', 'in:'.self::STATUSES], 'entries.*.note' => ['sometimes', 'nullable', 'string', 'max:500']]);
        $session = $this->sessionOr404($request, $id);
        $expected = $this->expectedLearners($request, $session)->pluck('user_id')->flip();
        foreach ($dto['entries'] as $entry) {
            if (! isset($expected[$entry['userId']])) {
                throw ApiProblem::badRequest('That learner is not expected at this class');
            }
        }
        $this->writeMarks($request, $id, $this->auth($request)->userId, $dto['entries']);

        return response()->json($this->attendanceSheet($request, $session), 201);
    }

    public function register(Request $request, string $courseId): JsonResponse
    {
        return response()->json($this->courseRegister($request, $courseId));
    }

    public function setRule(Request $request, string $courseId): JsonResponse
    {
        $dto = $request->validate(['minPercent' => ['required', 'integer', 'min:0', 'max:100'], 'blocksAssessment' => ['sometimes', 'boolean']]);
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $values = ['min_percent' => $dto['minPercent'], 'blocks_assessment' => (bool) ($dto['blocksAssessment'] ?? false), 'updated_at' => now()];
        if (DB::table('attendance_rules')->where('course_id', $courseId)->exists()) {
            DB::table('attendance_rules')->where('course_id', $courseId)->update($values);
        } else {
            DB::table('attendance_rules')->insert($values + ['id' => (string) Str::uuid(), 'tenant_id' => $this->auth($request)->tenantId,
                'course_id' => $courseId, 'created_at' => now()]);
        }

        return response()->json($this->courseRegister($request, $courseId));
    }

    public function clearRule(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        DB::table('attendance_rules')->where('tenant_id', $this->auth($request)->tenantId)->where('course_id', $courseId)->delete();

        return response()->json($this->courseRegister($request, $courseId));
    }

    public function setCheckInCode(Request $request, string $id): JsonResponse
    {
        $request->validate(['code' => ['present', 'nullable', 'string', 'min:4', 'max:16']]);
        $this->sessionOr404($request, $id);
        DB::table('live_sessions')->where('id', $id)->update(['check_in_code' => $request->input('code'), 'updated_at' => now()]);

        return response()->json($this->present($this->scoped($request, 'live_sessions')->where('id', $id)->get(), true, false)[0]);
    }

    public function checkIn(Request $request, string $id): JsonResponse
    {
        $code = $request->validate(['code' => ['required', 'string', 'min:1', 'max:16']])['code'];
        $session = $this->sessionOr404($request, $id);
        $userId = $this->auth($request)->userId;
        if (! $session->check_in_code) {
            throw ApiProblem::badRequest('Self check-in is not open for this class');
        }
        $this->assertAttendee($request, $session, $userId);
        $now = CarbonImmutable::now();
        $starts = CarbonImmutable::parse($session->starts_at, 'UTC');
        if ($session->status === 'CANCELLED') {
            throw ApiProblem::badRequest('This class was cancelled');
        }
        if ($now->lt($starts)) {
            throw ApiProblem::badRequest('This class has not started yet');
        }
        if ($now->gt(CarbonImmutable::parse($session->ends_at, 'UTC'))) {
            throw ApiProblem::badRequest('This class has ended');
        }
        if (strtoupper(trim($code)) !== strtoupper(trim($session->check_in_code))) {
            throw ApiProblem::badRequest('That code is not right');
        }
        $status = $now->getTimestampMs() > $starts->getTimestampMs() + 5 * 60_000 ? 'LATE' : 'PRESENT';
        $this->writeMarks($request, $id, $userId, [['userId' => $userId, 'status' => $status, 'note' => 'Self check-in']]);

        return response()->json(['sessionId' => $id, 'status' => $status, 'markedAt' => Iso::from($now)], 201);
    }

    // ---- regularisation -----------------------------------------------------------------------

    public function regularizations(Request $request): JsonResponse
    {
        $q = $request->validate(['courseId' => ['sometimes', 'uuid'], 'status' => ['sometimes', 'in:PENDING,APPROVED,REJECTED']]);

        return response()->json(['items' => $this->regularizationRows($request, $q['courseId'] ?? null, $q['status'] ?? null, null)]);
    }

    public function myRegularizations(Request $request): JsonResponse
    {
        return response()->json(['items' => $this->regularizationRows($request, null, null, $this->auth($request)->userId)]);
    }

    public function requestRegularization(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['requestedStatus' => ['required', 'in:'.self::STATUSES], 'reason' => ['required', 'string', 'min:5', 'max:1000']]);
        $session = $this->sessionOr404($request, $id);
        $auth = $this->auth($request);
        if (! $this->enrolled($request, $session->course_id, $auth->userId)) {
            throw ApiProblem::forbidden('You are not enrolled in the course this class belongs to');
        }
        if (DB::table('attendance_regularizations')->where('tenant_id', $auth->tenantId)->where('session_id', $id)->where('user_id', $auth->userId)->where('status', 'PENDING')->exists()) {
            throw ApiProblem::badRequest('You already have a request open for this class');
        }
        $rid = (string) Str::uuid();
        DB::table('attendance_regularizations')->insert(['id' => $rid, 'tenant_id' => $auth->tenantId, 'session_id' => $id, 'user_id' => $auth->userId,
            'requested_status' => $dto['requestedStatus'], 'reason' => $dto['reason'], 'created_at' => now(), 'updated_at' => now()]);

        return response()->json($this->regularizationRows($request, null, null, null, $rid)[0], 201);
    }

    public function decide(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['approve' => ['required', 'boolean'], 'note' => ['sometimes', 'nullable', 'string', 'max:1000']]);
        $auth = $this->auth($request);
        $row = DB::table('attendance_regularizations')->where('tenant_id', $auth->tenantId)->where('id', $id)->first() ?? throw ApiProblem::notFound('Request not found');
        if ($row->status !== 'PENDING') {
            throw ApiProblem::badRequest('That request has already been decided');
        }
        DB::transaction(function () use ($request, $dto, $row, $auth, $id) {
            DB::table('attendance_regularizations')->where('id', $id)->update(['status' => $dto['approve'] ? 'APPROVED' : 'REJECTED',
                'decided_by' => $auth->userId, 'decided_at' => now(), 'decision_note' => $dto['note'] ?? null, 'updated_at' => now()]);
            if ($dto['approve']) {
                $this->writeMarks($request, $row->session_id, $auth->userId, [['userId' => $row->user_id, 'status' => $row->requested_status, 'note' => "Regularized: {$row->reason}"]]);
            }
        });

        return response()->json($this->regularizationRows($request, null, null, null, $id)[0], 201);
    }

    // ---- learner ------------------------------------------------------------------------------

    public function learnerList(Request $request): JsonResponse
    {
        $auth = $this->auth($request);
        $enrollments = DB::table('enrollments as e')->leftJoin('batch_members as bm', 'bm.enrollment_id', '=', 'e.id')->where('e.tenant_id', $auth->tenantId)
            ->where('e.user_id', $auth->userId)->whereIn('e.status', ['ACTIVE', 'COMPLETED'])->whereNull('e.deleted_at')->get(['e.course_id', 'bm.batch_id']);
        if ($enrollments->isEmpty()) {
            return response()->json(['items' => []]);
        }
        $batchIds = $enrollments->pluck('batch_id')->filter()->values()->all();
        $rows = $this->scoped($request, 'live_sessions')->whereIn('course_id', $enrollments->pluck('course_id'))
            ->where(fn ($q) => $q->whereNull('batch_id')->when($batchIds, fn ($w) => $w->orWhereIn('batch_id', $batchIds)))->orderBy('starts_at')->get();
        $mine = DB::table('attendance_records')->whereIn('session_id', $rows->pluck('id'))->where('user_id', $auth->userId)->pluck('status', 'session_id');
        $now = CarbonImmutable::now();

        return response()->json(['items' => collect($this->present($rows, false, false))->map(function ($s) use ($mine, $now) {
            unset($s['joinUrl']);
            $blocked = self::joinBlocker($s['status'], CarbonImmutable::parse($s['startsAt']), CarbonImmutable::parse($s['endsAt']), $now);

            return $s + ['canJoin' => $blocked === null, 'blockedReason' => $blocked, 'myAttendance' => $mine[$s['id']] ?? null];
        })->all()]);
    }

    public function join(Request $request, string $id): JsonResponse
    {
        $session = $this->scoped($request, 'live_sessions')->where('id', $id)->first() ?? throw ApiProblem::notFound('Class not found');
        $auth = $this->auth($request);
        $this->assertAttendee($request, $session, $auth->userId);
        $now = CarbonImmutable::now();
        $blocked = self::joinBlocker($session->status, CarbonImmutable::parse($session->starts_at, 'UTC'), CarbonImmutable::parse($session->ends_at, 'UTC'), $now);
        if ($blocked) {
            throw ApiProblem::forbidden($blocked);
        }
        $existing = DB::table('attendance_records')->where('session_id', $id)->where('user_id', $auth->userId)->first(['id', 'joined_at']);
        if (! $existing) {
            DB::table('attendance_records')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'session_id' => $id,
                'user_id' => $auth->userId, 'joined_at' => $now, 'created_at' => now(), 'updated_at' => now()]);
        } elseif ($existing->joined_at === null) {
            DB::table('attendance_records')->where('id', $existing->id)->update(['joined_at' => $now, 'updated_at' => now()]);
        }

        return response()->json(['joinUrl' => $session->join_url], 201);
    }

    /** live.service assessmentBlocker: the reason a learner may not start an attempt, or null. */
    public static function assessmentBlocker(string $tenantId, string $courseId, string $userId): ?string
    {
        $rule = DB::table('attendance_rules')->where('tenant_id', $tenantId)->where('course_id', $courseId)->first();
        if (! $rule || ! $rule->blocks_assessment) {
            return null;
        }
        $marks = DB::table('live_sessions as s')->leftJoin('attendance_records as a', fn ($j) => $j->on('a.session_id', '=', 's.id')->where('a.user_id', $userId))
            ->where('s.tenant_id', $tenantId)->where('s.course_id', $courseId)->whereNull('s.deleted_at')->where('s.status', '!=', 'CANCELLED')->pluck('a.status')->all();
        $percent = self::attendancePercent($marks);
        if ($percent !== null && $percent < $rule->min_percent) {
            return 'Your attendance on this course is '.self::num($percent)."%, below the {$rule->min_percent}% required to sit this assessment";
        }

        return null;
    }

    // ---- rules shared with contracts/live -----------------------------------------------------

    /** @return list<array{0: CarbonImmutable, 1: CarbonImmutable}> */
    public static function expandSeries(CarbonImmutable $starts, CarbonImmutable $ends, ?array $repeat): array
    {
        $out = [[$starts, $ends]];
        if (! $repeat) {
            return $out;
        }
        $duration = $ends->getTimestampMs() - $starts->getTimestampMs();
        $days = array_values(array_unique($repeat['daysOfWeek'] ?? []));
        $wanted = $repeat['frequency'] === 'WEEKLY' && $days ? $days : null;
        $step = $repeat['frequency'] === 'DAILY' || $wanted ? 1 : 7;
        $cursor = $starts;
        for ($guard = 0; count($out) < $repeat['count'] && $guard < 366; $guard++) {
            $cursor = $cursor->addDays($step);
            if ($wanted && ! in_array($cursor->dayOfWeek, $wanted, true)) {
                continue;
            }
            $out[] = [$cursor, $cursor->addMilliseconds($duration)];
        }

        return $out;
    }

    public static function joinBlocker(string $status, CarbonImmutable $starts, CarbonImmutable $ends, CarbonImmutable $now): ?string
    {
        if ($status === 'CANCELLED') {
            return 'This class was cancelled';
        }
        if ($now->gt($ends)) {
            return 'This class has ended';
        }
        if ($now->lt($starts->subMinutes(self::JOIN_OPENS_MINUTES_BEFORE))) {
            return 'This class has not opened yet';
        }

        return null;
    }

    /** @param list<string|null> $marks */
    public static function attendancePercent(array $marks): ?float
    {
        $counted = array_filter($marks, fn ($s) => $s !== null && $s !== 'EXCUSED');
        if (! $counted) {
            return null;
        }
        $present = count(array_filter($counted, fn ($s) => $s === 'PRESENT' || $s === 'LATE'));

        return floor($present / count($counted) * 1000 + 0.5) / 10;
    }

    // ---- helpers ------------------------------------------------------------------------------

    private function sessionOr404(Request $request, string $id): object
    {
        return $this->scoped($request, 'live_sessions')->where('id', $id)->first() ?? throw ApiProblem::notFound('Class not found');
    }

    private function one(Request $request, string $id): array
    {
        $this->sessionOr404($request, $id);

        return $this->present($this->scoped($request, 'live_sessions')->where('id', $id)->get(), true)[0];
    }

    private function assertBatch(Request $request, ?string $batchId, string $courseId): void
    {
        if ($batchId && ! $this->scoped($request, 'batches')->where('id', $batchId)->where('course_id', $courseId)->exists()) {
            throw ApiProblem::badRequest('That batch does not belong to this course');
        }
    }

    private function assertHost(Request $request, ?string $hostId): void
    {
        if ($hostId && ! DB::table('user_tenant_memberships')->where('tenant_id', $this->auth($request)->tenantId)->where('user_id', $hostId)->whereNull('deleted_at')->exists()) {
            throw ApiProblem::notFound('That host is not a member of this institute');
        }
    }

    private function conflict(Request $request, array $occurrences, ?string $hostId, ?string $room, ?string $batchId): ?string
    {
        if (! $hostId && ! $room && ! $batchId) {
            return null;
        }
        $from = $occurrences[0][0];
        $to = end($occurrences)[1];
        // utf8mb4_unicode_ci compares rooms case-insensitively, as Prisma's `mode: insensitive` did.
        $candidates = $this->scoped($request, 'live_sessions')->where('status', '!=', 'CANCELLED')->where('starts_at', '<', $to)->where('ends_at', '>', $from)
            ->where(function ($q) use ($hostId, $room, $batchId) {
                $hostId && $q->orWhere('host_id', $hostId);
                $room && $q->orWhere('room', $room);
                $batchId && $q->orWhere('batch_id', $batchId);
            })->orderBy('starts_at')->get();
        foreach ($occurrences as [$s, $e]) {
            foreach ($candidates as $c) {
                $cs = CarbonImmutable::parse($c->starts_at, 'UTC');
                if (! ($s->lt(CarbonImmutable::parse($c->ends_at, 'UTC')) && $cs->lt($e))) {
                    continue;
                }
                $when = $cs->format('Y-m-d H:i');
                if ($hostId && $c->host_id === $hostId) {
                    return "That host is already taking “{$c->title}” at {$when}";
                }
                if ($room && $c->room && mb_strtolower(trim($c->room)) === mb_strtolower($room)) {
                    return "{$room} is already booked for “{$c->title}” at {$when}";
                }
                if ($batchId && $c->batch_id === $batchId) {
                    return "That batch already has “{$c->title}” at {$when}";
                }
            }
        }

        return null;
    }

    private function enrolled(Request $request, string $courseId, string $userId): bool
    {
        return $this->scoped($request, 'enrollments')->where('course_id', $courseId)->where('user_id', $userId)->whereIn('status', ['ACTIVE', 'COMPLETED'])->exists();
    }

    private function assertAttendee(Request $request, object $session, string $userId): void
    {
        if (! $this->enrolled($request, $session->course_id, $userId)) {
            throw ApiProblem::forbidden('You are not enrolled in the course this class belongs to');
        }
        if ($session->batch_id && ! DB::table('batch_members as bm')->join('enrollments as e', 'e.id', '=', 'bm.enrollment_id')
            ->where('bm.batch_id', $session->batch_id)->where('e.user_id', $userId)->whereNull('e.deleted_at')->exists()) {
            throw ApiProblem::forbidden('This class is for another batch');
        }
    }

    private function expectedLearners(Request $request, object $session): Collection
    {
        return DB::table('enrollments as e')->join('users as u', 'u.id', '=', 'e.user_id')->where('e.tenant_id', $this->auth($request)->tenantId)
            ->where('e.course_id', $session->course_id)->whereIn('e.status', ['ACTIVE', 'COMPLETED'])->whereNull('e.deleted_at')
            ->when($session->batch_id, fn ($q) => $q->join('batch_members as bm', 'bm.enrollment_id', '=', 'e.id')->where('bm.batch_id', $session->batch_id))
            ->orderBy('e.enrolled_at')->get(['e.user_id', 'u.name', 'u.email']);
    }

    private function attendanceSheet(Request $request, object $session): array
    {
        $records = DB::table('attendance_records')->where('session_id', $session->id)->get()->keyBy('user_id');

        return ['sessionId' => $session->id, 'sessionTitle' => $session->title, 'rows' => $this->expectedLearners($request, $session)->map(fn ($l) => [
            'userId' => $l->user_id, 'name' => $l->name, 'email' => $l->email, 'status' => $records[$l->user_id]->status ?? null,
            'note' => $records[$l->user_id]->note ?? null, 'joinedAt' => Iso::from($records[$l->user_id]->joined_at ?? null),
        ])->all()];
    }

    private function writeMarks(Request $request, string $sessionId, string $markedBy, array $entries): void
    {
        $tenantId = $this->auth($request)->tenantId;
        $at = now();
        foreach ($entries as $entry) {
            $values = ['status' => $entry['status'], 'note' => $entry['note'] ?? null, 'marked_by' => $markedBy, 'marked_at' => $at, 'updated_at' => $at];
            $existing = DB::table('attendance_records')->where('session_id', $sessionId)->where('user_id', $entry['userId'])->value('id');
            if ($existing) {
                DB::table('attendance_records')->where('id', $existing)->update($values);
            } else {
                DB::table('attendance_records')->insert($values + ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'session_id' => $sessionId,
                    'user_id' => $entry['userId'], 'created_at' => $at]);
            }
        }
    }

    private function courseRegister(Request $request, string $courseId): array
    {
        $course = $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $tenantId = $this->auth($request)->tenantId;
        $sessions = $this->scoped($request, 'live_sessions')->where('course_id', $courseId)->where('status', '!=', 'CANCELLED')->orderBy('starts_at')->get();
        $marks = DB::table('attendance_records')->whereIn('session_id', $sessions->pluck('id'))->get()->groupBy('session_id')
            ->map(fn ($rows) => $rows->pluck('status', 'user_id'));
        $learners = DB::table('enrollments as e')->join('users as u', 'u.id', '=', 'e.user_id')->where('e.tenant_id', $tenantId)->where('e.course_id', $courseId)
            ->whereIn('e.status', ['ACTIVE', 'COMPLETED'])->whereNull('e.deleted_at')->orderBy('e.enrolled_at')->get(['e.user_id', 'u.name', 'u.email']);
        $rule = DB::table('attendance_rules')->where('tenant_id', $tenantId)->where('course_id', $courseId)->first();

        return [
            'courseId' => $courseId, 'courseTitle' => $course->title,
            'sessions' => $sessions->map(fn ($s) => ['id' => $s->id, 'title' => $s->title, 'startsAt' => Iso::from($s->starts_at), 'status' => $s->status])->all(),
            'rows' => $learners->map(function ($l) use ($sessions, $marks, $rule) {
                $row = $sessions->map(fn ($s) => ($marks[$s->id] ?? collect())[$l->user_id] ?? null)->all();
                $counted = array_filter($row, fn ($s) => $s !== null && $s !== 'EXCUSED');
                $percent = self::attendancePercent($row);

                return ['userId' => $l->user_id, 'name' => $l->name, 'email' => $l->email, 'marks' => $row,
                    'present' => count(array_filter($counted, fn ($s) => $s === 'PRESENT' || $s === 'LATE')), 'counted' => count($counted),
                    'percent' => $percent === null ? null : self::num($percent),
                    'meetsMinimum' => ! $rule || $percent === null ? null : $percent >= $rule->min_percent];
            })->all(),
            'rule' => $rule ? ['minPercent' => (int) $rule->min_percent, 'blocksAssessment' => (bool) $rule->blocks_assessment] : null,
        ];
    }

    private function regularizationRows(Request $request, ?string $courseId, ?string $status, ?string $userId, ?string $id = null): array
    {
        $rows = DB::table('attendance_regularizations as r')->join('live_sessions as s', 's.id', '=', 'r.session_id')
            ->where('r.tenant_id', $this->auth($request)->tenantId)->when($id, fn ($q, $v) => $q->where('r.id', $v))
            ->when($courseId, fn ($q, $v) => $q->where('s.course_id', $v))->when($status, fn ($q, $v) => $q->where('r.status', $v))
            ->when($userId, fn ($q, $v) => $q->where('r.user_id', $v))->orderByDesc('r.created_at')
            ->get(['r.*', 's.title as session_title', 's.starts_at as session_starts_at']);
        $names = DB::table('users')->whereIn('id', $rows->pluck('user_id')->unique())->pluck('name', 'id');
        $current = DB::table('attendance_records')->whereIn('session_id', $rows->pluck('session_id')->unique())->whereIn('user_id', $rows->pluck('user_id')->unique())
            ->get()->mapWithKeys(fn ($a) => ["{$a->session_id}:{$a->user_id}" => $a->status]);

        return $rows->map(fn ($r) => ['id' => $r->id, 'sessionId' => $r->session_id, 'sessionTitle' => $r->session_title,
            'sessionStartsAt' => Iso::from($r->session_starts_at), 'userId' => $r->user_id, 'userName' => $names[$r->user_id] ?? 'Unknown',
            'currentStatus' => $current["{$r->session_id}:{$r->user_id}"] ?? null, 'requestedStatus' => $r->requested_status, 'reason' => $r->reason,
            'status' => $r->status, 'decidedBy' => $r->decided_by, 'decidedAt' => Iso::from($r->decided_at), 'decisionNote' => $r->decision_note,
            'createdAt' => Iso::from($r->created_at)])->all();
    }

    private function present(Collection $rows, bool $forStaff, bool $withHost = true): array
    {
        $ids = $rows->pluck('id');
        $courses = DB::table('courses')->whereIn('id', $rows->pluck('course_id')->unique())->pluck('title', 'id');
        $batches = DB::table('batches')->whereIn('id', $rows->pluck('batch_id')->filter()->unique())->pluck('name', 'id');
        $hosts = $withHost ? DB::table('users')->whereIn('id', $rows->pluck('host_id')->filter()->unique())->pluck('name', 'id') : collect();
        $attendance = DB::table('attendance_records')->whereIn('session_id', $ids)->whereNotNull('status')->get()->groupBy('session_id');

        return $rows->map(function ($r) use ($courses, $batches, $hosts, $attendance, $forStaff) {
            $marked = $attendance[$r->id] ?? collect();

            return ['id' => $r->id, 'courseId' => $r->course_id, 'courseTitle' => $courses[$r->course_id] ?? null, 'batchId' => $r->batch_id,
                'batchName' => $r->batch_id ? ($batches[$r->batch_id] ?? null) : null, 'title' => $r->title, 'description' => $r->description,
                'provider' => $r->provider, 'status' => $r->status, 'startsAt' => Iso::from($r->starts_at), 'endsAt' => Iso::from($r->ends_at),
                'hostId' => $r->host_id, 'hostName' => $r->host_id ? ($hosts[$r->host_id] ?? null) : null, 'room' => $r->room, 'seriesId' => $r->series_id,
                'joinUrl' => $forStaff ? $r->join_url : null, 'attendanceMarked' => $marked->count(),
                'presentCount' => $marked->whereIn('status', ['PRESENT', 'LATE'])->count(), 'createdAt' => Iso::from($r->created_at)];
        })->values()->all();
    }

    private static function num(float $v): float|int
    {
        return floor($v) == $v ? (int) $v : $v;
    }
}
