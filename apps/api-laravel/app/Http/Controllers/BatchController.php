<?php

namespace App\Http\Controllers;

use App\Services\Notifier;
use App\Support\ApiProblem;
use App\Support\Iso;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Batches inside a course, their members, waitlist and weekly timetable (port of learn/batch + timetable). */
class BatchController extends Controller
{
    private const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

    public function index(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $rows = $this->scoped($request, 'batches')->where('course_id', $courseId)->orderBy('created_at')->get();

        return response()->json($this->present($rows));
    }

    public function store(Request $request, string $courseId): JsonResponse
    {
        $dto = $this->trim($request->validate(['name' => ['required', 'string', 'max:120'], 'code' => ['sometimes', 'nullable', 'string', 'max:32'],
            'capacity' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:100000']], ['name.required' => 'Give the batch a name']));
        if (($dto['name'] ?? '') === '') {
            throw \Illuminate\Validation\ValidationException::withMessages(['name' => 'Give the batch a name']);
        }
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::table('batches')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'course_id' => $courseId, 'name' => $dto['name'],
            'code' => ($dto['code'] ?? null) ?: null, 'capacity' => $dto['capacity'] ?? null, 'created_by' => $auth->userId,
            'created_at' => now(), 'updated_at' => now()]);

        return response()->json($this->reload($request, $id), 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $dto = $this->trim($request->validate(['name' => ['sometimes', 'string', 'min:1', 'max:120'], 'code' => ['sometimes', 'nullable', 'string', 'max:32'],
            'capacity' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:100000'], 'status' => ['sometimes', 'in:ACTIVE,ARCHIVED']]));
        if (! $dto) {
            throw ApiProblem::badRequest('Provide at least one field to change');
        }
        $this->batchOr404($request, $id);
        DB::table('batches')->where('id', $id)->update($dto + ['updated_at' => now()]);

        return response()->json($this->reload($request, $id));
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $this->batchOr404($request, $id);
        DB::transaction(function () use ($id) {
            DB::table('batch_members')->where('batch_id', $id)->delete();
            DB::table('batches')->where('id', $id)->update(['deleted_at' => now(), 'updated_at' => now()]);
        });

        return response()->json(['deleted' => true]);
    }

    public function assign(Request $request, string $id): JsonResponse
    {
        $enrollmentId = $request->validate(['enrollmentId' => ['required', 'uuid']], ['enrollmentId.*' => 'Choose a learner to add'])['enrollmentId'];
        $batch = $this->batchOr404($request, $id);
        $enrollment = $this->enrollmentFor($request, $batch, $enrollmentId);
        $existing = $this->memberOf($request, $enrollmentId);
        if ($existing) {
            throw ApiProblem::conflict($existing->batch_id === $id ? 'That learner is already in this batch' : 'That learner is already in another batch');
        }
        $this->assertRoom($request, $batch);
        $this->addMember($request, $id, $enrollmentId);
        $this->notify($request, 'learn.batch.assigned', $batch, $enrollment);

        return response()->json($this->reload($request, $id), 201);
    }

    public function unassign(Request $request, string $id, string $enrollmentId): JsonResponse
    {
        $this->batchOr404($request, $id);
        DB::table('batch_members')->where('tenant_id', $this->auth($request)->tenantId)->where('batch_id', $id)->where('enrollment_id', $enrollmentId)->delete();

        return response()->json($this->reload($request, $id));
    }

    public function transfer(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['enrollmentId' => ['required', 'uuid'], 'fromBatchId' => ['required', 'uuid']],
            ['enrollmentId.*' => 'Choose a learner to move', 'fromBatchId.*' => 'Name the batch the learner is moving from']);
        if ($dto['fromBatchId'] === $id) {
            throw ApiProblem::badRequest('The learner is already in that batch');
        }
        $target = $this->batchOr404($request, $id);
        $enrollment = $this->enrollmentFor($request, $target, $dto['enrollmentId']);
        $current = $this->memberOf($request, $dto['enrollmentId']) ?? throw ApiProblem::badRequest('That learner is not in a batch yet — add them instead');
        if ($current->batch_id === $id) {
            throw ApiProblem::conflict('That learner is already in this batch');
        }
        if ($current->batch_id !== $dto['fromBatchId']) {
            throw ApiProblem::conflict('That learner has already been moved to another batch');
        }
        $this->assertRoom($request, $target);
        DB::transaction(function () use ($request, $dto, $id) {
            DB::table('batch_members')->where('batch_id', $dto['fromBatchId'])->where('enrollment_id', $dto['enrollmentId'])->delete();
            $this->addMember($request, $id, $dto['enrollmentId']);
        });
        $this->notify($request, 'learn.batch.transferred', $target, $enrollment);

        return response()->json($this->reload($request, $id), 201);
    }

    public function waitlist(Request $request, string $id): JsonResponse
    {
        $enrollmentId = $request->validate(['enrollmentId' => ['required', 'uuid']], ['enrollmentId.*' => 'Choose a learner to waitlist'])['enrollmentId'];
        $batch = $this->batchOr404($request, $id);
        $this->enrollmentFor($request, $batch, $enrollmentId);
        if ($this->memberOf($request, $enrollmentId)) {
            throw ApiProblem::conflict('That learner is already in a batch');
        }
        $waiting = DB::table('batch_waitlist_entries')->where('tenant_id', $this->auth($request)->tenantId)->where('enrollment_id', $enrollmentId)->first();
        if ($waiting) {
            throw ApiProblem::conflict($waiting->batch_id === $id ? 'That learner is already on this waitlist' : 'That learner is already on another batch’s waitlist');
        }
        $max = (int) DB::table('batch_waitlist_entries')->where('batch_id', $id)->max('position');
        DB::table('batch_waitlist_entries')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->auth($request)->tenantId, 'batch_id' => $id,
            'enrollment_id' => $enrollmentId, 'position' => $max + 1, 'added_by' => $this->auth($request)->userId, 'created_at' => now()]);

        return response()->json($this->reload($request, $id), 201);
    }

    public function removeWaitlist(Request $request, string $id, string $enrollmentId): JsonResponse
    {
        $this->batchOr404($request, $id);
        DB::table('batch_waitlist_entries')->where('tenant_id', $this->auth($request)->tenantId)->where('batch_id', $id)->where('enrollment_id', $enrollmentId)->delete();

        return response()->json($this->reload($request, $id));
    }

    public function promote(Request $request, string $id, string $enrollmentId): JsonResponse
    {
        $batch = $this->batchOr404($request, $id);
        $waiting = DB::table('batch_waitlist_entries')->where('tenant_id', $this->auth($request)->tenantId)->where('enrollment_id', $enrollmentId)->first();
        if (! $waiting || $waiting->batch_id !== $id) {
            throw ApiProblem::notFound('Waitlist entry not found');
        }
        if ($this->memberOf($request, $enrollmentId)) {
            throw ApiProblem::conflict('That learner is already in a batch');
        }
        $this->assertRoom($request, $batch);
        DB::transaction(function () use ($request, $id, $enrollmentId) {
            DB::table('batch_waitlist_entries')->where('batch_id', $id)->where('enrollment_id', $enrollmentId)->delete();
            $this->addMember($request, $id, $enrollmentId);
        });
        $enrollment = $this->enrollmentRow($request, $enrollmentId);
        if ($enrollment) {
            $this->notify($request, 'learn.waitlist.promoted', $batch, $enrollment);
        }

        return response()->json($this->reload($request, $id), 201);
    }

    // ---- timetable ----------------------------------------------------------------------------

    public function storeEntry(Request $request, string $batchId): JsonResponse
    {
        $dto = $this->trim($request->validate(['title' => ['required', 'string', 'max:120'], 'day' => ['required', 'in:'.implode(',', self::DAYS)],
            'startMinute' => ['required', 'integer', 'min:0', 'max:1439'], 'endMinute' => ['required', 'integer', 'min:1', 'max:1440'],
            'location' => ['sometimes', 'nullable', 'string', 'max:120']], ['title.required' => 'Give the class a title']));
        if ($dto['endMinute'] <= $dto['startMinute']) {
            throw \Illuminate\Validation\ValidationException::withMessages(['endMinute' => 'End time must be after start time']);
        }
        $this->batchOr404($request, $batchId);
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::table('timetable_entries')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'batch_id' => $batchId, 'title' => $dto['title'],
            'day' => $dto['day'], 'start_minute' => $dto['startMinute'], 'end_minute' => $dto['endMinute'], 'location' => ($dto['location'] ?? null) ?: null,
            'created_by' => $auth->userId, 'created_at' => now(), 'updated_at' => now()]);

        return response()->json(self::entry(DB::table('timetable_entries')->where('id', $id)->first()), 201);
    }

    public function destroyEntry(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'timetable_entries', $id, 'Timetable entry not found');
        DB::table('timetable_entries')->where('id', $id)->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    public function learnerSchedule(Request $request, string $courseId): JsonResponse
    {
        app(LearnController::class)->requireEnrollment($request, $courseId);
        $userId = $this->auth($request)->userId;
        $batch = DB::table('batch_members as bm')->join('enrollments as e', 'e.id', '=', 'bm.enrollment_id')->join('batches as b', 'b.id', '=', 'bm.batch_id')
            ->where('bm.tenant_id', $this->auth($request)->tenantId)->where('e.course_id', $courseId)->where('e.user_id', $userId)
            ->whereNull('e.deleted_at')->whereNull('b.deleted_at')->first(['b.id', 'b.name']);
        if (! $batch) {
            return response()->json(['batchName' => null, 'entries' => []]);
        }

        return response()->json(['batchName' => $batch->name, 'entries' => $this->entries([$batch->id])->map(fn ($e) => self::entry($e))->values()->all()]);
    }

    // ---- helpers ------------------------------------------------------------------------------

    private function batchOr404(Request $request, string $id): object
    {
        return $this->findOr404($request, 'batches', $id, 'Batch not found');
    }

    private function enrollmentRow(Request $request, string $enrollmentId): ?object
    {
        return DB::table('enrollments as e')->join('courses as c', 'c.id', '=', 'e.course_id')->where('e.tenant_id', $this->auth($request)->tenantId)
            ->where('e.id', $enrollmentId)->whereNull('e.deleted_at')->first(['e.*', 'c.title as course_title']);
    }

    private function enrollmentFor(Request $request, object $batch, string $enrollmentId): object
    {
        $enrollment = $this->enrollmentRow($request, $enrollmentId) ?? throw ApiProblem::notFound('Enrollment not found');
        if ($enrollment->course_id !== $batch->course_id) {
            throw ApiProblem::badRequest('That learner is not enrolled in this batch’s course');
        }

        return $enrollment;
    }

    private function memberOf(Request $request, string $enrollmentId): ?object
    {
        return DB::table('batch_members')->where('tenant_id', $this->auth($request)->tenantId)->where('enrollment_id', $enrollmentId)->first(['id', 'batch_id']);
    }

    private function assertRoom(Request $request, object $batch): void
    {
        if ($batch->capacity === null) {
            return;
        }
        $count = DB::table('batch_members as bm')->join('enrollments as e', 'e.id', '=', 'bm.enrollment_id')
            ->where('bm.batch_id', $batch->id)->whereNull('e.deleted_at')->count();
        if ($count >= (int) $batch->capacity) {
            throw ApiProblem::conflict('This batch is full');
        }
    }

    private function addMember(Request $request, string $batchId, string $enrollmentId): void
    {
        $auth = $this->auth($request);
        DB::table('batch_members')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'batch_id' => $batchId,
            'enrollment_id' => $enrollmentId, 'added_by' => $auth->userId, 'created_at' => now()]);
    }

    private function notify(Request $request, string $kind, object $batch, object $enrollment): void
    {
        app(Notifier::class)->notify($this->auth($request)->tenantId, $enrollment->user_id, $kind,
            ['batchName' => $batch->name, 'courseTitle' => $enrollment->course_title], "/learn/courses/{$batch->course_id}");
    }

    private function reload(Request $request, string $id): array
    {
        return $this->present(collect([$this->batchOr404($request, $id)]))[0];
    }

    private function entries(array $batchIds)
    {
        return DB::table('timetable_entries')->whereIn('batch_id', $batchIds)->whereNull('deleted_at')
            ->orderByRaw("FIELD(day, 'MON','TUE','WED','THU','FRI','SAT','SUN')")->orderBy('start_minute')->get();
    }

    private function present($batches): array
    {
        $ids = $batches->pluck('id')->all();
        $people = fn (string $table, string $order) => DB::table("{$table} as x")->join('enrollments as e', 'e.id', '=', 'x.enrollment_id')
            ->join('users as u', 'u.id', '=', 'e.user_id')->whereIn('x.batch_id', $ids)->whereNull('e.deleted_at')->orderBy("x.{$order}")
            ->get(['x.*', 'u.id as uid', 'u.name as uname', 'u.email as uemail'])->groupBy('batch_id');
        $members = $people('batch_members', 'created_at');
        $waitlist = $people('batch_waitlist_entries', 'position');
        $timetable = $this->entries($ids)->groupBy('batch_id');
        $person = fn ($x) => ['id' => $x->id, 'enrollmentId' => $x->enrollment_id, 'userId' => $x->uid, 'learnerName' => $x->uname, 'learnerEmail' => $x->uemail];

        return $batches->map(fn ($b) => [
            'id' => $b->id, 'courseId' => $b->course_id, 'name' => $b->name, 'code' => $b->code, 'status' => $b->status,
            'capacity' => $b->capacity === null ? null : (int) $b->capacity,
            'members' => ($members[$b->id] ?? collect())->map(fn ($m) => $person($m) + ['addedAt' => Iso::from($m->created_at)])->values()->all(),
            'waitlist' => ($waitlist[$b->id] ?? collect())->map(fn ($w) => $person($w) + ['position' => (int) $w->position, 'addedAt' => Iso::from($w->created_at)])->values()->all(),
            'timetable' => ($timetable[$b->id] ?? collect())->map(fn ($t) => self::entry($t))->values()->all(),
            'createdAt' => Iso::from($b->created_at),
        ])->values()->all();
    }

    public static function entry(object $t): array
    {
        return ['id' => $t->id, 'batchId' => $t->batch_id, 'title' => $t->title, 'day' => $t->day, 'startMinute' => (int) $t->start_minute,
            'endMinute' => (int) $t->end_minute, 'location' => $t->location];
    }

    private function trim(array $dto): array
    {
        return array_map(fn ($v) => is_string($v) ? trim($v) : $v, $dto);
    }
}
