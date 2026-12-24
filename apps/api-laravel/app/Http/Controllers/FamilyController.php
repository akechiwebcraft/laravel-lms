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
 * Guardian links and the parent's view (modules/family). A parent sees a learner only through a
 * staff-made link: every parent route resolves the children from the signed-in guardian's own
 * links, and a learner id not on that list is a 404.
 */
class FamilyController extends Controller
{
    public function index(Request $request, string $learnerId): JsonResponse
    {
        if (! $this->member($request, $learnerId)) {
            throw ApiProblem::notFound('User not found');
        }

        return response()->json(['items' => $this->links($request)->where('g.learner_id', $learnerId)->orderBy('g.created_at')->get()
            ->map(fn ($r) => self::present($r))->all()]);
    }

    public function link(Request $request, string $learnerId): JsonResponse
    {
        $dto = $request->validate([
            'guardianUserId' => ['required', 'uuid'],
            'relationship' => ['sometimes', 'nullable', 'string', 'min:2', 'max:80'],
        ]);
        if ($dto['guardianUserId'] === $learnerId) {
            throw ApiProblem::badRequest('A person cannot be their own guardian');
        }
        if (! $this->member($request, $learnerId)) {
            throw ApiProblem::notFound('Learner not found');
        }
        if (! $this->member($request, $dto['guardianUserId'])) {
            throw ApiProblem::notFound('That person is not a member of this institute');
        }
        $relationship = trim((string) ($dto['relationship'] ?? '')) ?: null;
        $existing = $this->scoped($request, 'guardian_links', false)->where('guardian_id', $dto['guardianUserId'])->where('learner_id', $learnerId)->first();
        if ($existing && $existing->deleted_at === null) {
            throw ApiProblem::badRequest('That guardian is already linked to this learner');
        }
        $now = CarbonImmutable::now();
        $me = $this->auth($request)->userId;
        if ($existing) {
            // An unlinked pair is revived rather than duplicated (the pair is unique per tenant).
            DB::table('guardian_links')->where('id', $existing->id)->update(['deleted_at' => null, 'relationship' => $relationship, 'created_by' => $me, 'updated_at' => $now]);
            $id = $existing->id;
        } else {
            $id = (string) Str::uuid();
            DB::table('guardian_links')->insert(['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'guardian_id' => $dto['guardianUserId'],
                'learner_id' => $learnerId, 'relationship' => $relationship, 'created_by' => $me, 'created_at' => $now, 'updated_at' => $now]);
        }

        return response()->json(self::present($this->links($request)->where('g.id', $id)->first()), 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['relationship' => ['sometimes', 'nullable', 'string', 'min:2', 'max:80']]);
        $this->findOr404($request, 'guardian_links', $id, 'Link not found');
        $this->scoped($request, 'guardian_links')->where('id', $id)
            ->update(['relationship' => trim((string) ($dto['relationship'] ?? '')) ?: null, 'updated_at' => CarbonImmutable::now()]);

        return response()->json(self::present($this->links($request)->where('g.id', $id)->first()));
    }

    public function unlink(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'guardian_links', $id, 'Link not found');
        $this->scoped($request, 'guardian_links')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->json(['unlinked' => true]);
    }

    // ---- the parent's view ---------------------------------------------------------------

    public function children(Request $request): JsonResponse
    {
        $items = [];
        foreach ($this->links($request)->where('g.guardian_id', $this->auth($request)->userId)->orderBy('g.created_at')->get() as $link) {
            $courses = $this->childCourses($request, $link->learner_id);
            $total = array_sum(array_column($courses, 'totalLessons'));
            $items[] = [
                'userId' => $link->learner_id, 'name' => $link->learner_name, 'email' => $link->learner_email, 'relationship' => $link->relationship,
                'courseCount' => count($courses), 'completedCount' => count(array_filter($courses, fn ($c) => $c['status'] === 'COMPLETED')),
                'progressPercent' => $total === 0 ? null : round(array_sum(array_column($courses, 'completedLessons')) / $total * 1000) / 10,
            ];
        }

        return response()->json(['items' => $items]);
    }

    public function child(Request $request, string $learnerId): JsonResponse
    {
        $link = $this->links($request)->where('g.guardian_id', $this->auth($request)->userId)->where('g.learner_id', $learnerId)->first();
        if (! $link) {
            throw ApiProblem::notFound('No such child');
        }
        // The very gradebook the learner sees (released results only), read for the child.
        $grades = (new GradebookController)->myGrades($request, $learnerId);

        return response()->json([
            'userId' => $link->learner_id, 'name' => $link->learner_name, 'email' => $link->learner_email, 'relationship' => $link->relationship,
            'courses' => $this->childCourses($request, $learnerId), 'grades' => $grades['courses'], 'attendance' => $this->childAttendance($request, $learnerId),
        ]);
    }

    private function childCourses(Request $request, string $learnerId): array
    {
        $t = $this->auth($request)->tenantId;
        $enrolments = DB::table('enrollments as e')->join('courses as c', 'c.id', '=', 'e.course_id')
            ->where('e.tenant_id', $t)->where('e.user_id', $learnerId)->whereNull('e.deleted_at')
            ->orderByDesc('e.enrolled_at')->get(['e.id', 'e.course_id', 'e.status', 'e.enrolled_at', 'e.completed_at', 'c.title']);
        $done = DB::table('lesson_progress')->where('tenant_id', $t)->whereIn('enrollment_id', $enrolments->pluck('id'))->where('status', 'COMPLETED')
            ->groupBy('enrollment_id')->selectRaw('enrollment_id, count(*) n')->pluck('n', 'enrollment_id');
        $totals = DB::table('lessons as l')->join('units as u', 'u.id', '=', 'l.unit_id')->join('course_modules as m', 'm.id', '=', 'u.module_id')
            ->where('l.tenant_id', $t)->whereIn('m.course_id', $enrolments->pluck('course_id'))
            ->whereNull('l.deleted_at')->whereNull('u.deleted_at')->whereNull('m.deleted_at')
            ->groupBy('m.course_id')->selectRaw('m.course_id, count(*) n')->pluck('n', 'course_id');

        return $enrolments->map(function ($e) use ($done, $totals) {
            $total = (int) ($totals[$e->course_id] ?? 0);
            $completed = min((int) ($done[$e->id] ?? 0), $total);

            return [
                'courseId' => $e->course_id, 'title' => $e->title, 'status' => $e->status, 'enrolledAt' => Iso::from($e->enrolled_at),
                'completedAt' => Iso::from($e->completed_at), 'completedLessons' => $completed, 'totalLessons' => $total,
                'percent' => $total <= 0 ? 0 : (int) round($completed / $total * 100),
            ];
        })->values()->all();
    }

    private function childAttendance(Request $request, string $learnerId): array
    {
        $rows = DB::table('attendance_records as r')->join('live_sessions as s', 's.id', '=', 'r.session_id')->leftJoin('courses as c', 'c.id', '=', 's.course_id')
            ->where('r.tenant_id', $this->auth($request)->tenantId)->where('r.user_id', $learnerId)->where('s.starts_at', '<=', CarbonImmutable::now())
            ->orderByDesc('s.starts_at')->limit(120)->get(['r.status', 's.id', 's.title', 's.starts_at', 'c.title as course_title']);
        $counts = ['present' => 0, 'late' => 0, 'absent' => 0, 'excused' => 0, 'unmarked' => 0];
        foreach ($rows as $r) {
            $counts[match ($r->status) { 'PRESENT' => 'present', 'LATE' => 'late', 'ABSENT' => 'absent', 'EXCUSED' => 'excused', default => 'unmarked' }]++;
        }

        return $counts + [
            'percent' => LiveController::attendancePercent($rows->pluck('status')->all()),
            'recent' => $rows->take(10)->map(fn ($r) => ['sessionId' => $r->id, 'title' => $r->title, 'courseTitle' => $r->course_title,
                'startsAt' => Iso::from($r->starts_at), 'status' => $r->status])->values()->all(),
        ];
    }

    // ---- helpers -------------------------------------------------------------------------

    private function member(Request $request, string $userId): bool
    {
        return DB::table('users as u')->join('user_tenant_memberships as m', 'm.user_id', '=', 'u.id')
            ->where('u.id', $userId)->whereNull('u.deleted_at')->where('m.tenant_id', $this->auth($request)->tenantId)->whereNull('m.deleted_at')->exists();
    }

    private function links(Request $request)
    {
        return DB::table('guardian_links as g')->join('users as gu', 'gu.id', '=', 'g.guardian_id')->join('users as lu', 'lu.id', '=', 'g.learner_id')
            ->where('g.tenant_id', $this->auth($request)->tenantId)->whereNull('g.deleted_at')
            ->select('g.*', 'gu.name as guardian_name', 'gu.email as guardian_email', 'lu.name as learner_name', 'lu.email as learner_email');
    }

    private static function present(object $r): array
    {
        return [
            'id' => $r->id, 'guardianId' => $r->guardian_id, 'guardianName' => $r->guardian_name, 'guardianEmail' => $r->guardian_email,
            'learnerId' => $r->learner_id, 'learnerName' => $r->learner_name, 'learnerEmail' => $r->learner_email,
            'relationship' => $r->relationship, 'createdAt' => Iso::from($r->created_at),
        ];
    }
}
