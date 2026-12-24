<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The learner's side of a course: the catalogue, enrolments (self, by staff, in bulk), the
 * course player outline, lesson content and progress. Port of the NestJS catalog, enrollment
 * and learn-course controllers.
 *
 * An enrolment is *live* when it is not deleted and its `expires_at` is empty or in the future;
 * expiry needs no background job, it is simply filtered on read.
 */
class LearnController extends Controller
{
    // ---- catalogue ----------------------------------------------------------------------

    public function catalog(Request $request): JsonResponse
    {
        $q = $request->validate([
            'q' => ['nullable', 'string', 'max:160'],
            'categoryId' => ['nullable', 'uuid'],
            'level' => ['nullable', 'in:BEGINNER,INTERMEDIATE,ADVANCED'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:50'],
        ]);
        $page = (int) ($q['page'] ?? 1);
        $pageSize = (int) ($q['pageSize'] ?? 12);

        $query = $this->published($request)
            ->when($q['categoryId'] ?? null, fn ($w, $v) => $w->where('c.category_id', $v))
            ->when($q['level'] ?? null, fn ($w, $v) => $w->where('c.level', $v))
            ->when($q['q'] ?? null, function ($w, $v) {
                $like = '%'.addcslashes($v, '%_\\').'%';
                $w->where(fn ($x) => $x->where('c.title', 'like', $like)->orWhere('c.summary', 'like', $like));
            });
        $total = (clone $query)->count();
        $rows = $query->orderBy('c.title')->offset(($page - 1) * $pageSize)->limit($pageSize)->get();
        $enrolled = $this->liveEnrollments($request)->where('user_id', $this->auth($request)->userId)
            ->whereIn('course_id', $rows->pluck('id'))->pluck('course_id')->all();

        return response()->json([
            'items' => $rows->map(fn ($c) => $this->catalogCourse($c, in_array($c->id, $enrolled, true)))->all(),
            'page' => $page,
            'pageSize' => $pageSize,
            'total' => $total,
        ]);
    }

    public function catalogCourse(object $c, bool $enrolled): array
    {
        return [
            'id' => $c->id,
            'title' => $c->title,
            'slug' => $c->slug,
            'summary' => $c->summary,
            'level' => $c->level,
            'language' => $c->language,
            'priceMinor' => (int) $c->price_minor,
            'currency' => trim($c->currency),
            'durationMinutes' => $c->duration_minutes === null ? null : (int) $c->duration_minutes,
            'categoryId' => $c->category_id,
            'categoryName' => $c->category_name,
            'selfEnrolment' => (bool) $c->self_enrolment,
            'enrolled' => $enrolled,
        ];
    }

    public function catalogShow(Request $request, string $courseId): JsonResponse
    {
        $course = $this->published($request)->where('c.id', $courseId)->first();
        if (! $course) {
            throw ApiProblem::notFound('Course not found');
        }
        $enrolled = $this->liveEnrollment($request, $courseId) !== null;
        $tree = StructureController::tree($request, $courseId, $this->auth($request)->tenantId);
        $lessonCount = 0;
        $modules = array_map(function ($m) use (&$lessonCount) {
            return ['id' => $m['id'], 'title' => $m['title'], 'units' => array_map(function ($u) use (&$lessonCount) {
                $lessonCount += count($u['lessons']);

                return ['id' => $u['id'], 'title' => $u['title'], 'lessons' => array_map(fn ($l) => [
                    'id' => $l['id'], 'title' => $l['title'], 'kind' => $l['kind'],
                    'durationMinutes' => $l['durationMinutes'], 'isPreview' => $l['isPreview'],
                ], $u['lessons'])];
            }, $m['units'])];
        }, $tree);

        return response()->json($this->catalogCourse($course, $enrolled) + [
            'description' => $course->description,
            'lessonCount' => $lessonCount,
            'modules' => $modules,
        ]);
    }

    public function selfEnrol(Request $request, string $courseId): JsonResponse
    {
        $course = $this->published($request)->where('c.id', $courseId)->first();
        if (! $course) {
            throw ApiProblem::notFound('Course not found');
        }
        if (! $course->self_enrolment) {
            throw ApiProblem::badRequest('This course is not open to join — ask your teacher for an invite code');
        }
        if ((int) $course->price_minor > 0) {
            throw ApiProblem::badRequest('This course is paid and cannot be joined yet');
        }
        $userId = $this->auth($request)->userId;
        if ($this->liveEnrollment($request, $courseId, $userId)) {
            throw ApiProblem::conflict('You are already enrolled in this course');
        }

        return response()->json(['courseId' => $courseId, 'enrollmentId' => $this->enrol($request, $course, $userId)], 201);
    }

    // ---- invite codes (learn/invite) ----------------------------------------------------

    private const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    public function invites(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');

        return response()->json($this->scoped($request, 'invite_codes')->where('course_id', $courseId)->orderByDesc('created_at')->get()
            ->map(fn ($i) => self::invite($i))->all());
    }

    public function createInvite(Request $request, string $courseId): JsonResponse
    {
        $dto = $request->validate(['maxUses' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:100000'], 'expiresAt' => ['sometimes', 'nullable', 'date']]);
        $course = $this->findOr404($request, 'courses', $courseId, 'Course not found');
        if ($course->status !== 'PUBLISHED') {
            throw ApiProblem::badRequest('Publish the course before creating invite codes');
        }
        $expires = ! empty($dto['expiresAt']) ? CarbonImmutable::parse($dto['expiresAt'])->utc() : null;
        if ($expires && $expires->lte(CarbonImmutable::now())) {
            throw ApiProblem::badRequest('Expiry must be in the future');
        }
        $auth = $this->auth($request);
        for ($attempt = 0; $attempt < 5; $attempt++) {
            $code = '';
            foreach (str_split(random_bytes(8)) as $byte) {
                $code .= self::INVITE_ALPHABET[ord($byte) % 32];
            }
            if (DB::table('invite_codes')->where('code', $code)->exists()) {
                continue;
            }
            $id = (string) Str::uuid();
            DB::table('invite_codes')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'course_id' => $courseId, 'code' => $code,
                'max_uses' => $dto['maxUses'] ?? null, 'expires_at' => $expires, 'created_by' => $auth->userId, 'created_at' => now(), 'updated_at' => now()]);

            return response()->json(self::invite(DB::table('invite_codes')->where('id', $id)->first()), 201);
        }
        throw ApiProblem::conflict('Could not generate a unique code — please try again');
    }

    public function revokeInvite(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'invite_codes', $id, 'Invite code not found');
        DB::table('invite_codes')->where('id', $id)->update(['status' => 'REVOKED', 'updated_at' => now()]);

        return response()->json(['revoked' => true]);
    }

    public function redeemInvite(Request $request): JsonResponse
    {
        $raw = $request->validate(['code' => ['required', 'string', 'min:4', 'max:32']], ['code.*' => 'Enter your invite code'])['code'];
        $code = preg_replace('/[\s-]/', '', strtoupper(trim($raw)));
        $invite = $this->scoped($request, 'invite_codes')->where('code', $code)->first();
        if (! $invite || $invite->status !== 'ACTIVE') {
            throw ApiProblem::notFound('That invite code is not valid');
        }
        if ($invite->expires_at && CarbonImmutable::parse($invite->expires_at, 'UTC')->lte(CarbonImmutable::now())) {
            throw ApiProblem::badRequest('That invite code has expired');
        }
        $course = $this->published($request)->where('c.id', $invite->course_id)->first();
        if (! $course) {
            throw ApiProblem::badRequest('This course is not open for enrolment');
        }
        if ($this->liveEnrollment($request, $invite->course_id)) {
            throw ApiProblem::conflict('You are already enrolled in this course');
        }
        // One conditional update, so two learners racing for the last use cannot both get it.
        $consumed = DB::table('invite_codes')->where('id', $invite->id)->where('status', 'ACTIVE')
            ->when($invite->max_uses !== null, fn ($q) => $q->where('uses', '<', $invite->max_uses))
            ->update(['uses' => DB::raw('uses + 1'), 'updated_at' => now()]);
        if (! $consumed) {
            throw ApiProblem::conflict('That invite code has reached its limit');
        }
        $this->enrol($request, $course, $this->auth($request)->userId);

        return response()->json(['courseId' => $invite->course_id], 201);
    }

    private static function invite(object $i): array
    {
        return ['id' => $i->id, 'courseId' => $i->course_id, 'code' => $i->code, 'maxUses' => $i->max_uses === null ? null : (int) $i->max_uses,
            'uses' => (int) $i->uses, 'expiresAt' => Iso::from($i->expires_at), 'status' => $i->status, 'createdAt' => Iso::from($i->created_at)];
    }

    // ---- enrolments (staff) -------------------------------------------------------------

    public function courseEnrollments(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        return response()->json($this->roster($request)->where('enrollments.course_id', $courseId)
            ->orderByDesc('enrollments.enrolled_at')->get()->map(fn ($e) => $this->rosterRow($e))->all());
    }

    private function roster(Request $request)
    {
        return $this->scoped($request, 'enrollments')->join('users as u', 'u.id', '=', 'enrollments.user_id')
            ->select('enrollments.*', 'u.name as learner_name', 'u.email as learner_email');
    }

    /** @return array<string, mixed> */
    private function rosterRow(object $e): array
    {
        return [
            'id' => $e->id,
            'courseId' => $e->course_id,
            'userId' => $e->user_id,
            'learnerName' => $e->learner_name,
            'learnerEmail' => $e->learner_email,
            'status' => $e->status,
            'enrolledAt' => Iso::from($e->enrolled_at),
            'completedAt' => Iso::from($e->completed_at),
            'expiresAt' => Iso::from($e->expires_at),
            'accessExpired' => $this->expired($e->expires_at),
        ];
    }

    public function enrolByEmail(Request $request, string $courseId): JsonResponse
    {
        $course = $this->publishedForStaff($request, $courseId);
        $dto = $request->validate(['email' => ['required', 'email', 'max:320']], ['email.*' => 'Enter the learner’s email address']);
        $userId = $this->memberId($request, $dto['email']);
        if (! $userId) {
            throw ApiProblem::notFound('No active member of this institute has that email address');
        }
        if ($this->liveEnrollment($request, $courseId, $userId)) {
            throw ApiProblem::conflict('That learner is already enrolled in this course');
        }
        $id = $this->enrol($request, $course, $userId);
        $this->notifyEnrolled($request, $course, $userId);

        return response()->json($this->rosterRow($this->roster($request)->where('enrollments.id', $id)->first()), 201);
    }

    public function bulkEnrol(Request $request, string $courseId): JsonResponse
    {
        $course = $this->publishedForStaff($request, $courseId);
        $dto = $request->validate([
            'emails' => ['required', 'array', 'min:1', 'max:200'],
            'emails.*' => ['email', 'max:320'],
        ], ['emails.min' => 'Enter at least one email address', 'emails.max' => 'Enrol at most 200 learners at a time']);

        $rows = [];
        $counts = ['ENROLLED' => 0, 'ALREADY_ENROLLED' => 0, 'NOT_A_MEMBER' => 0];
        foreach (array_values(array_unique(array_map(fn ($e) => strtolower(trim($e)), $dto['emails']))) as $email) {
            $userId = $this->memberId($request, $email);
            $outcome = match (true) {
                $userId === null => 'NOT_A_MEMBER',
                $this->liveEnrollment($request, $courseId, $userId) !== null => 'ALREADY_ENROLLED',
                default => 'ENROLLED',
            };
            if ($outcome === 'ENROLLED') {
                $this->enrol($request, $course, $userId);
                $this->notifyEnrolled($request, $course, $userId);
            }
            $counts[$outcome]++;
            $rows[] = ['email' => $email, 'outcome' => $outcome];
        }

        return response()->json([
            'rows' => $rows,
            'enrolled' => $counts['ENROLLED'],
            'alreadyEnrolled' => $counts['ALREADY_ENROLLED'],
            'notMembers' => $counts['NOT_A_MEMBER'],
            'total' => count($rows),
        ]);
    }

    public function removeEnrollment(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'enrollments', $id, 'Enrollment not found');
        $this->scoped($request, 'enrollments')->where('id', $id)
            ->update(['deleted_at' => CarbonImmutable::now(), 'status' => 'CANCELLED', 'updated_at' => CarbonImmutable::now()]);

        return response()->json(null);
    }

    public function myEnrollments(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'enrollments')->join('courses as c', 'c.id', '=', 'enrollments.course_id')
            ->whereNull('c.deleted_at')->where('enrollments.user_id', $this->auth($request)->userId)
            ->orderByDesc('enrollments.enrolled_at')
            ->get(['enrollments.*', 'c.title', 'c.slug', 'c.summary', 'c.level', 'c.status as course_status']);

        return response()->json($rows->map(fn ($e) => [
            'id' => $e->id,
            'courseId' => $e->course_id,
            'title' => $e->title,
            'slug' => $e->slug,
            'summary' => $e->summary,
            'level' => $e->level,
            'courseStatus' => $e->course_status,
            'status' => $e->status,
            'enrolledAt' => Iso::from($e->enrolled_at),
            'completedAt' => Iso::from($e->completed_at),
            'expiresAt' => Iso::from($e->expires_at),
            'accessExpired' => $this->expired($e->expires_at),
            'daysRemaining' => $this->daysRemaining($e->expires_at),
        ])->all());
    }

    // ---- the course player --------------------------------------------------------------

    public function learnerCourse(Request $request, string $courseId): JsonResponse
    {
        $course = $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $enrollment = $this->requireEnrollment($request, $courseId);
        $completed = DB::table('lesson_progress')->where('enrollment_id', $enrollment->id)->where('status', 'COMPLETED')->pluck('lesson_id')->flip();

        $modules = array_map(fn ($m) => ['id' => $m['id'], 'title' => $m['title'], 'units' => array_map(fn ($u) => [
            'id' => $u['id'], 'title' => $u['title'], 'lessons' => array_map(fn ($l) => [
                'id' => $l['id'], 'title' => $l['title'], 'kind' => $l['kind'], 'isPreview' => $l['isPreview'], 'completed' => isset($completed[$l['id']]),
            ], $u['lessons']),
        ], $m['units'])], StructureController::tree($request, $courseId, $this->auth($request)->tenantId));
        $flags = array_merge(...array_map(fn ($m) => array_merge([], ...array_map(fn ($u) => array_column($u['lessons'], 'completed'), $m['units'])), $modules ?: [['units' => []]]));
        $total = count($flags);
        $done = count(array_filter($flags));

        return response()->json([
            'id' => $course->id,
            'title' => $course->title,
            'summary' => $course->summary,
            'level' => $course->level,
            'modules' => $modules,
            'progress' => ['completed' => $done, 'total' => $total, 'percent' => $total > 0 ? (int) round($done / $total * 100) : 0],
            'access' => ['expiresAt' => Iso::from($enrollment->expires_at), 'daysRemaining' => $this->daysRemaining($enrollment->expires_at)],
        ]);
    }

    public function learnerLessonContent(Request $request, string $lessonId): JsonResponse
    {
        [$lesson] = $this->lessonWithEnrollment($request, $lessonId);

        return response()->json(['lessonId' => $lesson->id, 'body' => $lesson->body]);
    }

    public function setProgress(Request $request, string $lessonId): JsonResponse
    {
        $dto = $request->validate(['completed' => ['required', 'boolean']]);
        [$lesson, $enrollment, $courseId] = $this->lessonWithEnrollment($request, $lessonId);
        $this->writeProgress($request, $enrollment, $lessonId, (bool) $dto['completed']);
        $this->refreshCompletion($request, $courseId, $enrollment->id);

        return response()->json(null);
    }

    /**
     * Offline progress replay: events are applied oldest first; for each lesson/video only the
     * newest event in the batch wins (the rest are `superseded`); events from the future beyond
     * the 5-minute clock allowance, or for a course the learner cannot open, are `rejected`.
     */
    public function syncProgress(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'events' => ['required', 'array', 'min:1', 'max:100'],
            'events.*.eventId' => ['required', 'uuid'],
            'events.*.occurredAt' => ['required', 'date'],
            'events.*.kind' => ['required', 'in:lesson,position'],
            'events.*.lessonId' => ['required_if:events.*.kind,lesson', 'uuid'],
            'events.*.completed' => ['required_if:events.*.kind,lesson', 'boolean'],
            'events.*.mediaId' => ['required_if:events.*.kind,position', 'uuid'],
            'events.*.positionSeconds' => ['required_if:events.*.kind,position', 'integer', 'min:0', 'max:86400'],
        ]);
        $events = $dto['events'];
        $latest = [];
        foreach ($events as $i => $e) {
            $target = $e['kind'] === 'lesson' ? 'lesson:'.$e['lessonId'] : 'position:'.$e['mediaId'];
            if (! isset($latest[$target]) || strtotime($e['occurredAt']) >= strtotime($events[$latest[$target]]['occurredAt'])) {
                $latest[$target] = $i;
            }
        }
        $limit = CarbonImmutable::now()->addMinutes(5);
        $results = [];
        $counts = ['applied' => 0, 'superseded' => 0, 'rejected' => 0];
        foreach ($events as $i => $e) {
            $target = $e['kind'] === 'lesson' ? 'lesson:'.$e['lessonId'] : 'position:'.$e['mediaId'];
            [$outcome, $reason] = match (true) {
                CarbonImmutable::parse($e['occurredAt'])->greaterThan($limit) => ['rejected', 'Event time is in the future'],
                $latest[$target] !== $i => ['superseded', 'A newer event for the same item was in this batch'],
                default => $this->applyEvent($request, $e),
            };
            $counts[$outcome]++;
            $results[] = ['eventId' => $e['eventId'], 'outcome' => $outcome, 'reason' => $reason];
        }

        return response()->json(['results' => $results] + $counts);
    }

    /** @return array{0: string, 1: ?string} */
    private function applyEvent(Request $request, array $e): array
    {
        try {
            if ($e['kind'] === 'lesson') {
                [, $enrollment, $courseId] = $this->lessonWithEnrollment($request, $e['lessonId']);
                $this->writeProgress($request, $enrollment, $e['lessonId'], (bool) $e['completed']);
                $this->refreshCompletion($request, $courseId, $enrollment->id);
            } else {
                $enrollment = MediaController::enrollmentForMedia($this, $request, $e['mediaId']);
                MediaController::savePlayback($request, $this->auth($request)->tenantId, $enrollment->id, $e['mediaId'], (int) $e['positionSeconds']);
            }

            return ['applied', null];
        } catch (ApiProblem $p) {
            return ['rejected', $p->detail];
        }
    }

    // ---- helpers ------------------------------------------------------------------------

    private function published(Request $request)
    {
        return DB::table('courses as c')->leftJoin('categories as cat', 'cat.id', '=', 'c.category_id')
            ->where('c.tenant_id', $this->auth($request)->tenantId)->whereNull('c.deleted_at')->where('c.status', 'PUBLISHED')
            ->select('c.*', 'cat.name as category_name');
    }

    private function publishedForStaff(Request $request, string $courseId): object
    {
        $course = $this->findOr404($request, 'courses', $courseId, 'Course not found');
        if ($course->status !== 'PUBLISHED') {
            throw ApiProblem::badRequest('Publish the course before enrolling learners');
        }

        return $course;
    }

    private function liveEnrollments(Request $request)
    {
        return $this->scoped($request, 'enrollments')
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', CarbonImmutable::now()));
    }

    public function liveEnrollment(Request $request, string $courseId, ?string $userId = null): ?object
    {
        return $this->liveEnrollments($request)->where('course_id', $courseId)
            ->where('user_id', $userId ?? $this->auth($request)->userId)->first();
    }

    public function requireEnrollment(Request $request, string $courseId): object
    {
        $enrollment = $this->liveEnrollment($request, $courseId);
        if ($enrollment) {
            return $enrollment;
        }
        $expired = $this->scoped($request, 'enrollments')->where('course_id', $courseId)->where('user_id', $this->auth($request)->userId)
            ->where('expires_at', '<=', CarbonImmutable::now())->exists();
        throw ApiProblem::forbidden($expired ? 'Your access to this course has expired' : 'You are not enrolled in this course');
    }

    /** @return array{0: object, 1: object, 2: string} lesson, enrolment, course id */
    public function lessonWithEnrollment(Request $request, string $lessonId): array
    {
        $lesson = $this->scoped($request, 'lessons')->join('units as u', 'u.id', '=', 'lessons.unit_id')
            ->join('course_modules as m', 'm.id', '=', 'u.module_id')->whereNull('u.deleted_at')->whereNull('m.deleted_at')
            ->where('lessons.id', $lessonId)->first(['lessons.*', 'm.course_id']);
        if (! $lesson) {
            throw ApiProblem::notFound('Lesson not found');
        }

        return [$lesson, $this->requireEnrollment($request, $lesson->course_id), $lesson->course_id];
    }

    private function memberId(Request $request, string $email): ?string
    {
        return DB::table('users as u')->join('user_tenant_memberships as m', 'm.user_id', '=', 'u.id')
            ->where('m.tenant_id', $this->auth($request)->tenantId)->where('m.status', 'ACTIVE')->whereNull('m.deleted_at')
            ->where('u.status', 'ACTIVE')->where('u.email', strtolower(trim($email)))->value('u.id');
    }

    /** Staff enrolment tells the learner; enrolling yourself does not (enrollment.service notifyEnrolled). */
    private function notifyEnrolled(Request $request, object $course, string $userId): void
    {
        app(\App\Services\Notifier::class)->notify($this->auth($request)->tenantId, $userId, 'learn.enrollment.created',
            ['courseTitle' => $course->title], "/learn/courses/{$course->id}");
    }

    /** Creates the enrolment, or revives the learner's earlier (expired) one for this course. */
    private function enrol(Request $request, object $course, string $userId): string
    {
        $now = CarbonImmutable::now();
        $values = [
            'status' => 'ACTIVE',
            'enrolled_at' => $now,
            'completed_at' => null,
            'expires_at' => $course->access_days === null ? null : $now->addDays((int) $course->access_days),
            'enrolled_by' => $this->auth($request)->userId,
            'deleted_at' => null,
            'updated_at' => $now,
        ];
        $existing = $this->scoped($request, 'enrollments', false)->where('course_id', $course->id)->where('user_id', $userId)
            ->whereNull('deleted_at')->value('id');
        if ($existing) {
            $this->scoped($request, 'enrollments', false)->where('id', $existing)->update($values);

            return $existing;
        }
        $id = (string) Str::uuid();
        DB::table('enrollments')->insert($values + [
            'id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'course_id' => $course->id, 'user_id' => $userId, 'created_at' => $now,
        ]);
        PlatformController::publishWebhook($this->auth($request)->tenantId, 'learn.enrollment.created',
            ['enrollmentId' => $id, 'courseId' => $course->id, 'courseTitle' => $course->title, 'userId' => $userId]);

        return $id;
    }

    private function writeProgress(Request $request, object $enrollment, string $lessonId, bool $completed): void
    {
        $now = CarbonImmutable::now();
        DB::table('lesson_progress')->upsert([[
            'id' => (string) Str::uuid(),
            'tenant_id' => $this->auth($request)->tenantId,
            'enrollment_id' => $enrollment->id,
            'lesson_id' => $lessonId,
            'status' => $completed ? 'COMPLETED' : 'NOT_STARTED',
            'completed_at' => $completed ? $now : null,
            'created_at' => $now,
            'updated_at' => $now,
        ]], ['enrollment_id', 'lesson_id'], ['status', 'completed_at', 'updated_at']);
    }

    /** All lessons done → the enrolment is COMPLETED; un-ticking one reopens it. */
    private function refreshCompletion(Request $request, string $courseId, string $enrollmentId): void
    {
        $lessonIds = collect(StructureController::tree($request, $courseId, $this->auth($request)->tenantId))
            ->flatMap(fn ($m) => collect($m['units'])->flatMap(fn ($u) => collect($u['lessons'])->pluck('id')));
        $done = DB::table('lesson_progress')->where('enrollment_id', $enrollmentId)->where('status', 'COMPLETED')
            ->whereIn('lesson_id', $lessonIds)->count();
        $full = $lessonIds->count() > 0 && $done === $lessonIds->count();
        $status = $this->scoped($request, 'enrollments')->where('id', $enrollmentId)->value('status');
        if ($full && $status === 'ACTIVE') {
            $this->scoped($request, 'enrollments')->where('id', $enrollmentId)->update(['status' => 'COMPLETED', 'completed_at' => CarbonImmutable::now(), 'updated_at' => CarbonImmutable::now()]);
        } elseif (! $full && $status === 'COMPLETED') {
            $this->scoped($request, 'enrollments')->where('id', $enrollmentId)->update(['status' => 'ACTIVE', 'completed_at' => null, 'updated_at' => CarbonImmutable::now()]);
        }
    }

    private function expired(?string $expiresAt): bool
    {
        return $expiresAt !== null && CarbonImmutable::parse($expiresAt, 'UTC')->lessThanOrEqualTo(CarbonImmutable::now());
    }

    private function daysRemaining(?string $expiresAt): ?int
    {
        if ($expiresAt === null) {
            return null;
        }
        $seconds = CarbonImmutable::parse($expiresAt, 'UTC')->getTimestamp() - time();

        return $seconds <= 0 ? 0 : (int) ceil($seconds / 86400);
    }
}
