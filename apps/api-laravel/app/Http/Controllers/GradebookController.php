<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Scoring;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The gradebook (port of modules/grade): every published assessment and assignment of a course
 * as a column, each enrolled learner as a row, with teacher overrides, a weighted category
 * scheme with drop-lowest, and a grade scale that turns a percentage into a band and GPA points.
 * Assessment marks count only once released; assignment marks carry the late penalty.
 */
class GradebookController extends Controller
{
    private const KINDS = ['ASSESSMENT', 'ASSIGNMENT'];

    public function forCourse(Request $request, string $courseId): JsonResponse
    {
        return response()->json($this->gradebook($request, $courseId));
    }

    public function mine(Request $request): JsonResponse
    {
        return response()->json($this->myGrades($request));
    }

    public function mineForCourse(Request $request, string $courseId): JsonResponse
    {
        $userId = $this->auth($request)->userId;
        if (! $this->isEnrolled($request, $courseId, $userId)) {
            throw ApiProblem::forbidden('You are not enrolled in this course');
        }
        $found = collect($this->myGrades($request)['courses'])->firstWhere('courseId', $courseId);
        if (! $found) {
            throw ApiProblem::notFound('Course not found');
        }

        return response()->json($found);
    }

    // ---- scales ---------------------------------------------------------------------------

    public function scales(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'grade_scales', false)->orderByDesc('is_default')->orderBy('name')->get();

        return response()->json(['items' => $rows->map(fn ($s) => $this->presentScale($request, $s))->values()->all()]);
    }

    public function storeScale(Request $request): JsonResponse
    {
        $dto = $this->scaleDto($request);
        $tenantId = $this->auth($request)->tenantId;
        $id = (string) Str::uuid();
        DB::transaction(function () use ($request, $dto, $tenantId, $id) {
            if ($dto['isDefault']) {
                $this->scoped($request, 'grade_scales', false)->where('is_default', 1)->update(['is_default' => 0]);
            }
            DB::table('grade_scales')->insert(['id' => $id, 'tenant_id' => $tenantId, 'name' => $dto['name'],
                'is_default' => $dto['isDefault'] ? 1 : 0, 'updated_at' => now()]);
            $this->insertBands($tenantId, $id, $dto['bands']);
        });

        return response()->json($this->readScale($request, $id), 201);
    }

    public function updateScale(Request $request, string $scaleId): JsonResponse
    {
        $this->findOr404($request, 'grade_scales', $scaleId, 'Grade scale not found', false);
        $dto = $this->scaleDto($request);
        $tenantId = $this->auth($request)->tenantId;
        DB::transaction(function () use ($request, $dto, $tenantId, $scaleId) {
            if ($dto['isDefault']) {
                $this->scoped($request, 'grade_scales', false)->where('is_default', 1)->where('id', '!=', $scaleId)->update(['is_default' => 0]);
            }
            DB::table('grade_scale_bands')->where('scale_id', $scaleId)->delete();
            DB::table('grade_scales')->where('id', $scaleId)->update(['name' => $dto['name'], 'is_default' => $dto['isDefault'] ? 1 : 0, 'updated_at' => now()]);
            $this->insertBands($tenantId, $scaleId, $dto['bands']);
        });

        return response()->json($this->readScale($request, $scaleId));
    }

    public function destroyScale(Request $request, string $scaleId): JsonResponse
    {
        $this->findOr404($request, 'grade_scales', $scaleId, 'Grade scale not found', false);
        $courses = $this->scoped($request, 'courses')->where('grade_scale_id', $scaleId)->count();
        if ($courses > 0) {
            throw ApiProblem::badRequest("{$courses} course(s) report against this scale — move them to another one first");
        }
        DB::transaction(function () use ($scaleId) {
            DB::table('grade_scale_bands')->where('scale_id', $scaleId)->delete();
            DB::table('grade_scales')->where('id', $scaleId)->delete();
        });

        return response()->json(['ok' => true]);
    }

    public function setCourseScale(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $dto = $request->validate(['scaleId' => ['present', 'nullable', 'uuid']]);
        if ($dto['scaleId'] !== null) {
            $this->findOr404($request, 'grade_scales', $dto['scaleId'], 'Grade scale not found', false);
        }
        DB::table('courses')->where('id', $courseId)->update(['grade_scale_id' => $dto['scaleId'], 'updated_at' => now()]);

        return response()->json($this->gradebook($request, $courseId));
    }

    // ---- scheme and overrides -------------------------------------------------------------

    public function setScheme(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $dto = $request->validate([
            'categories' => ['present', 'array', 'max:20'],
            'categories.*.name' => ['required', 'string', 'min:1', 'max:120'],
            'categories.*.weightPercent' => ['required', 'integer', 'min:0', 'max:100'],
            'categories.*.dropLowest' => ['sometimes', 'integer', 'min:0', 'max:20'],
            'categories.*.items' => ['sometimes', 'array', 'max:200'],
            'categories.*.items.*.itemKind' => ['required', 'in:'.implode(',', self::KINDS)],
            'categories.*.items.*.itemId' => ['required', 'uuid'],
        ]);
        $categories = array_map(fn ($c) => $c + ['dropLowest' => 0, 'items' => []], $dto['categories']);

        if ($categories) {
            $total = array_sum(array_column($categories, 'weightPercent'));
            if ($total !== 100) {
                throw ApiProblem::badRequest("The categories must add up to 100%, not {$total}%");
            }
            $seen = [];
            foreach ($categories as $c) {
                foreach ($c['items'] as $item) {
                    $key = $item['itemKind'].':'.$item['itemId'];
                    if (isset($seen[$key])) {
                        throw ApiProblem::badRequest('An item can only be in one category — two would count it twice');
                    }
                    $seen[$key] = true;
                }
            }
            $known = collect($this->grid($request, $courseId)['items'])->mapWithKeys(fn ($i) => [$i['kind'].':'.$i['id'] => true]);
            foreach (array_keys($seen) as $key) {
                if (! isset($known[$key])) {
                    throw ApiProblem::badRequest('Every item in a category must be part of this course’s gradebook');
                }
            }
        }

        $tenantId = $this->auth($request)->tenantId;
        DB::transaction(function () use ($courseId, $tenantId, $categories) {
            DB::table('grade_category_items')->where('tenant_id', $tenantId)->where('course_id', $courseId)->delete();
            DB::table('grade_categories')->where('tenant_id', $tenantId)->where('course_id', $courseId)->delete();
            foreach ($categories as $position => $c) {
                $id = (string) Str::uuid();
                DB::table('grade_categories')->insert(['id' => $id, 'tenant_id' => $tenantId, 'course_id' => $courseId, 'name' => $c['name'],
                    'weight_percent' => $c['weightPercent'], 'drop_lowest' => $c['dropLowest'], 'position' => $position, 'updated_at' => now()]);
                foreach ($c['items'] as $item) {
                    DB::table('grade_category_items')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'course_id' => $courseId,
                        'category_id' => $id, 'item_kind' => $item['itemKind'], 'item_id' => $item['itemId']]);
                }
            }
        });

        return response()->json($this->gradebook($request, $courseId));
    }

    public function setOverride(Request $request, string $courseId): JsonResponse
    {
        $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $dto = $request->validate([
            'itemKind' => ['required', 'in:'.implode(',', self::KINDS)],
            'itemId' => ['required', 'uuid'],
            'userId' => ['required', 'uuid'],
            'marks' => ['present', 'nullable', 'numeric', 'min:0', 'max:10000', Scoring::marksRule()],
            'reason' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ]);
        if (! $this->isEnrolled($request, $courseId, $dto['userId'])) {
            throw ApiProblem::badRequest('That learner is not enrolled in this course');
        }
        $auth = $this->auth($request);
        $match = fn () => DB::table('grade_overrides')->where('tenant_id', $auth->tenantId)->where('course_id', $courseId)
            ->where('user_id', $dto['userId'])->where('item_kind', $dto['itemKind'])->where('item_id', $dto['itemId']);

        if ($dto['marks'] === null) {
            $match()->delete();

            return response()->json($this->gradebook($request, $courseId));
        }

        $item = collect($this->grid($request, $courseId)['items'])->first(fn ($i) => $i['kind'] === $dto['itemKind'] && $i['id'] === $dto['itemId']);
        if (! $item) {
            throw ApiProblem::notFound('That item is not in this course’s gradebook');
        }
        if ($dto['marks'] > $item['maxMarks']) {
            throw ApiProblem::badRequest("An override cannot exceed the {$item['maxMarks']} marks this item is worth");
        }
        $values = ['marks' => Scoring::toHundredths($dto['marks']), 'reason' => $dto['reason'] ?? null, 'created_by' => $auth->userId, 'updated_at' => now()];
        if ($match()->exists()) {
            $match()->update($values);
        } else {
            DB::table('grade_overrides')->insert($values + ['id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'course_id' => $courseId,
                'user_id' => $dto['userId'], 'item_kind' => $dto['itemKind'], 'item_id' => $dto['itemId']]);
        }

        return response()->json($this->gradebook($request, $courseId));
    }

    // ---- building the book ----------------------------------------------------------------

    private function gradebook(Request $request, string $courseId): array
    {
        $course = $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $grid = $this->grid($request, $courseId);
        $learners = $this->scoped($request, 'enrollments')->join('users', 'users.id', '=', 'enrollments.user_id')
            ->where('enrollments.course_id', $courseId)->whereIn('enrollments.status', ['ACTIVE', 'COMPLETED'])
            ->orderBy('enrollments.enrolled_at')->get(['enrollments.user_id', 'users.name', 'users.email']);
        $overrides = $this->overrides($request, $courseId);
        $scheme = $this->scheme($request, $courseId);
        $scale = $this->scaleForCourse($request, $course->grade_scale_id);

        $rows = $learners->map(function ($l) use ($grid, $overrides, $scheme, $scale) {
            $cells = array_map(fn ($item) => ($grid['cellFor'])($item, $l->user_id, $overrides), $grid['items']);
            $totals = self::lineTotal($cells, $grid['items']);
            $weighting = self::weighted($scheme, $grid['items'], $cells);

            return ['userId' => $l->user_id, 'name' => $l->name, 'email' => $l->email, 'cells' => $cells]
                + $totals + $weighting + ['award' => self::award($scale, $totals, $weighting)];
        })->values()->all();

        return [
            'courseId' => $courseId,
            'courseTitle' => $course->title,
            'items' => $grid['items'],
            'rows' => $rows,
            'scheme' => $scheme,
            'uncategorisedItems' => self::uncategorised($scheme, $grid['items']),
            'scale' => $scale,
        ];
    }

    /** Also read by placement, for the eligibility check (as NestJS injects GradebookService). */
    public function myGrades(Request $request, ?string $userId = null): array
    {
        $userId ??= $this->auth($request)->userId;
        $courseIds = $this->scoped($request, 'enrollments')->where('user_id', $userId)->whereIn('status', ['ACTIVE', 'COMPLETED'])
            ->orderBy('enrolled_at')->pluck('course_id');
        $courses = [];
        foreach ($courseIds as $courseId) {
            $course = $this->scoped($request, 'courses')->where('id', $courseId)->first();
            if (! $course) {
                continue;
            }
            $grid = $this->grid($request, $courseId);
            $overrides = $this->overrides($request, $courseId, $userId);
            $scheme = $this->scheme($request, $courseId);
            $scale = $this->scaleForCourse($request, $course->grade_scale_id);
            $cells = array_map(fn ($item) => ($grid['cellFor'])($item, $userId, $overrides), $grid['items']);
            $totals = self::lineTotal($cells, $grid['items']);
            $weighting = self::weighted($scheme, $grid['items'], $cells);
            $courses[] = ['courseId' => $courseId, 'courseTitle' => $course->title, 'items' => $grid['items'], 'cells' => $cells]
                + $totals + $weighting + ['award' => self::award($scale, $totals, $weighting), 'scale' => $scale];
        }

        return ['courses' => $courses, 'gradePointAverage' => self::gradePointAverage(array_column($courses, 'award'))];
    }

    /** @return array{items: list<array>, cellFor: \Closure} */
    private function grid(Request $request, string $courseId): array
    {
        $assessments = $this->scoped($request, 'assessments')->where('course_id', $courseId)->whereIn('status', ['PUBLISHED', 'CLOSED'])
            ->orderBy('created_at')->get();
        $assignments = $this->scoped($request, 'assignments')->where('course_id', $courseId)->whereIn('status', ['PUBLISHED', 'CLOSED'])
            ->orderBy('created_at')->get();

        $items = [];
        $attemptsBy = [];
        foreach ($assessments as $a) {
            $max = (int) DB::table('assessment_questions')
                ->join('assessment_sections', 'assessment_sections.id', '=', 'assessment_questions.section_id')
                ->join('questions', 'questions.id', '=', 'assessment_questions.question_id')
                ->where('assessment_sections.assessment_id', $a->id)
                ->sum(DB::raw('COALESCE(assessment_questions.marks_override, questions.marks)'));
            $items[] = ['kind' => 'ASSESSMENT', 'id' => $a->id, 'title' => $a->title, 'maxMarks' => Scoring::toMarks($max), 'dueAt' => Iso::from($a->closes_at)];
            $attempts = DB::table('attempts')->where('assessment_id', $a->id)->where('status', 'SUBMITTED')->whereNotNull('released_at')
                ->get(['id', 'user_id', 'attempt_no']);
            $awarded = DB::table('attempt_questions')->whereIn('attempt_id', $attempts->pluck('id'))->get(['attempt_id', 'awarded'])->groupBy('attempt_id');
            $attemptsBy[$a->id] = ['policy' => $a->scoring_policy, 'attempts' => $attempts->map(fn ($t) => [
                'userId' => $t->user_id, 'attemptNo' => (int) $t->attempt_no,
                'awarded' => ($awarded[$t->id] ?? collect())->map(fn ($q) => $q->awarded === null ? null : (int) $q->awarded)->all(),
            ])->all()];
        }
        $submissionsBy = [];
        foreach ($assignments as $a) {
            $items[] = ['kind' => 'ASSIGNMENT', 'id' => $a->id, 'title' => $a->title, 'maxMarks' => Scoring::toMarks((int) $a->max_marks), 'dueAt' => Iso::from($a->due_at)];
            $submissionsBy[$a->id] = ['policy' => $a->late_policy, 'perDay' => (int) $a->late_penalty_percent_per_day,
                'submissions' => DB::table('submissions')->where('assignment_id', $a->id)->get(['user_id', 'awarded', 'days_late'])->keyBy('user_id')];
        }

        $cellFor = function (array $item, string $userId, $overrides) use ($attemptsBy, $submissionsBy): array {
            $override = $overrides->first(fn ($o) => $o->user_id === $userId && $o->item_kind === $item['kind'] && $o->item_id === $item['id']);
            $base = $item['kind'] === 'ASSESSMENT'
                ? self::assessmentMark($attemptsBy[$item['id']] ?? null, $userId)
                : self::assignmentMark($submissionsBy[$item['id']] ?? null, $userId);
            $overrideMarks = $override ? Scoring::toMarks((int) $override->marks) : null;

            return [
                'itemKind' => $item['kind'],
                'itemId' => $item['id'],
                'marks' => $base['marks'],
                'overrideMarks' => $overrideMarks,
                'finalMarks' => $overrideMarks ?? $base['marks'],
                'overrideReason' => $override?->reason,
                'pending' => $overrideMarks !== null ? null : $base['pending'],
            ];
        };

        return ['items' => $items, 'cellFor' => $cellFor];
    }

    private static function assessmentMark(?array $a, string $userId): array
    {
        if (! $a) {
            return ['marks' => null, 'pending' => 'Not available'];
        }
        $mine = array_values(array_filter($a['attempts'], fn ($t) => $t['userId'] === $userId));
        if (! $mine) {
            return ['marks' => null, 'pending' => 'Not sat, or results not released'];
        }
        $final = Scoring::finalScore($a['policy'], array_map(fn ($t) => ['attemptNo' => $t['attemptNo'], 'score' => Scoring::attemptScore($t['awarded'])], $mine));

        return $final === null ? ['marks' => null, 'pending' => 'Waiting to be marked'] : ['marks' => Scoring::toMarks($final), 'pending' => null];
    }

    private static function assignmentMark(?array $a, string $userId): array
    {
        if (! $a) {
            return ['marks' => null, 'pending' => 'Not available'];
        }
        $mine = $a['submissions'][$userId] ?? null;
        if (! $mine) {
            return ['marks' => null, 'pending' => 'Not handed in'];
        }
        if ($mine->awarded === null) {
            return ['marks' => null, 'pending' => 'Waiting to be marked'];
        }
        $late = (int) $mine->days_late;
        $penalty = $a['policy'] === 'PENALISED' && $late > 0 ? min(100, $a['perDay'] * $late) : 0;
        $awarded = (int) $mine->awarded;
        $final = $penalty > 0 ? max(0, (int) round($awarded * (1 - $penalty / 100))) : $awarded;

        return ['marks' => Scoring::toMarks($final), 'pending' => null];
    }

    private function overrides(Request $request, string $courseId, ?string $userId = null)
    {
        return $this->scoped($request, 'grade_overrides', false)->where('course_id', $courseId)
            ->when($userId, fn ($q) => $q->where('user_id', $userId))->get();
    }

    private function scheme(Request $request, string $courseId): array
    {
        $members = $this->scoped($request, 'grade_category_items', false)->where('course_id', $courseId)->get()->groupBy('category_id');

        return $this->scoped($request, 'grade_categories', false)->where('course_id', $courseId)->orderBy('position')->get()
            ->map(fn ($c) => [
                'id' => $c->id, 'name' => $c->name, 'weightPercent' => (int) $c->weight_percent, 'dropLowest' => (int) $c->drop_lowest,
                'position' => (int) $c->position,
                'items' => ($members[$c->id] ?? collect())->map(fn ($m) => ['itemKind' => $m->item_kind, 'itemId' => $m->item_id])->values()->all(),
            ])->values()->all();
    }

    private function isEnrolled(Request $request, string $courseId, string $userId): bool
    {
        return $this->scoped($request, 'enrollments')->where('course_id', $courseId)->where('user_id', $userId)
            ->whereIn('status', ['ACTIVE', 'COMPLETED'])->exists();
    }

    // ---- scales: reading and writing ------------------------------------------------------

    private function scaleDto(Request $request): array
    {
        $dto = $request->validate([
            'name' => ['required', 'string', 'min:1', 'max:120'],
            'isDefault' => ['sometimes', 'boolean'],
            'bands' => ['required', 'array', 'min:1', 'max:20'],
            'bands.*.label' => ['required', 'string', 'min:1', 'max:40'],
            'bands.*.minPercent' => ['required', 'integer', 'min:0', 'max:100'],
            'bands.*.gradePoints' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:10000'],
            'bands.*.isPass' => ['sometimes', 'boolean'],
        ]);
        $bands = array_map(fn ($b) => ['label' => $b['label'], 'minPercent' => (int) $b['minPercent'],
            'gradePoints' => isset($b['gradePoints']) ? (int) $b['gradePoints'] : null, 'isPass' => (bool) ($b['isPass'] ?? true)], $dto['bands']);

        $floors = array_unique(array_column($bands, 'minPercent'));
        if (count($floors) !== count($bands)) {
            throw ApiProblem::badRequest('Two bands cannot start at the same percentage — the grade would be ambiguous');
        }
        if (! in_array(0, $floors, true)) {
            throw ApiProblem::badRequest('The lowest band must start at 0% so that no result falls outside the scale');
        }
        $withPoints = count(array_filter($bands, fn ($b) => $b['gradePoints'] !== null));
        if ($withPoints !== 0 && $withPoints !== count($bands)) {
            throw ApiProblem::badRequest('Either every band carries grade points or none does — a GPA averaged over part of a scale means nothing');
        }

        return ['name' => $dto['name'], 'isDefault' => (bool) ($dto['isDefault'] ?? false), 'bands' => $bands];
    }

    private function insertBands(string $tenantId, string $scaleId, array $bands): void
    {
        foreach ($bands as $b) {
            DB::table('grade_scale_bands')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'scale_id' => $scaleId,
                'label' => $b['label'], 'min_percent' => $b['minPercent'], 'grade_points' => $b['gradePoints'], 'is_pass' => $b['isPass'] ? 1 : 0]);
        }
    }

    private function readScale(Request $request, string $scaleId): array
    {
        return $this->presentScale($request, $this->findOr404($request, 'grade_scales', $scaleId, 'Grade scale not found', false));
    }

    private function scaleForCourse(Request $request, ?string $gradeScaleId): ?array
    {
        $q = $this->scoped($request, 'grade_scales', false);
        $row = $gradeScaleId ? $q->where('id', $gradeScaleId)->first() : $q->where('is_default', 1)->first();

        return $row ? $this->presentScale($request, $row) : null;
    }

    private function presentScale(Request $request, object $s): array
    {
        return [
            'id' => $s->id,
            'name' => $s->name,
            'isDefault' => (bool) $s->is_default,
            'bands' => DB::table('grade_scale_bands')->where('scale_id', $s->id)->orderByDesc('min_percent')->get()->map(fn ($b) => [
                'id' => $b->id, 'label' => $b->label, 'minPercent' => (int) $b->min_percent,
                'gradePoints' => $b->grade_points === null ? null : (int) $b->grade_points, 'isPass' => (bool) $b->is_pass,
            ])->all(),
            'courseCount' => $this->scoped($request, 'courses')->where('grade_scale_id', $s->id)->count(),
        ];
    }

    // ---- arithmetic (contracts/grade/gradebook.schema.ts) ---------------------------------

    /** @return array{total: int|float, outOf: int|float, percent: int|float|null} */
    public static function lineTotal(array $cells, array $items): array
    {
        $total = 0;
        $outOf = 0;
        foreach ($cells as $i => $cell) {
            if ($cell['finalMarks'] === null) {
                continue;
            }
            $total += $cell['finalMarks'];
            $outOf += $items[$i]['maxMarks'] ?? 0;
        }

        return ['total' => self::num(round($total, 2)), 'outOf' => self::num(round($outOf, 2)),
            'percent' => $outOf > 0 ? self::num(round($total / $outOf * 1000) / 10) : null];
    }

    public static function bandFor(int|float|null $percent, array $bands): ?array
    {
        if ($percent === null || ! $bands) {
            return null;
        }
        usort($bands, fn ($a, $b) => $b['minPercent'] <=> $a['minPercent']);
        foreach ($bands as $band) {
            if ($percent >= $band['minPercent']) {
                return ['label' => $band['label'], 'gradePoints' => $band['gradePoints'] === null ? null : self::num($band['gradePoints'] / 100), 'isPass' => $band['isPass']];
            }
        }

        return null;
    }

    public static function gradePointAverage(array $awards): int|float|null
    {
        $points = array_values(array_filter(array_map(fn ($a) => $a['gradePoints'] ?? null, $awards), fn ($p) => $p !== null));

        return $points ? self::num(round(array_sum($points) / count($points) * 100) / 100) : null;
    }

    /** @param list<array{categoryId: string, name: string, weightPercent: int, dropLowest: int, scores: list<array{earned: int|float, outOf: int|float}>}> $categories */
    public static function weightedTotal(array $categories): array
    {
        $results = array_map(function ($c) {
            $usable = array_values(array_filter($c['scores'], fn ($s) => $s['outOf'] > 0));
            usort($usable, fn ($a, $b) => $a['earned'] / $a['outOf'] <=> $b['earned'] / $b['outOf']);
            $dropped = min($c['dropLowest'], max(0, count($usable) - 1));
            $kept = array_slice($usable, $dropped);
            $earned = array_sum(array_column($kept, 'earned'));
            $outOf = array_sum(array_column($kept, 'outOf'));

            return ['categoryId' => $c['categoryId'], 'name' => $c['name'], 'weightPercent' => $c['weightPercent'],
                'percent' => $outOf > 0 ? self::num(round($earned / $outOf * 1000) / 10) : null, 'dropped' => $dropped, 'effectiveWeight' => 0];
        }, $categories);

        $carried = array_sum(array_map(fn ($r) => $r['percent'] === null ? 0 : $r['weightPercent'], $results));
        $carrying = count(array_filter($results, fn ($r) => $r['percent'] !== null));
        if ($carrying === 0 || $carried === 0) {
            return ['categories' => $results, 'weightedPercent' => null];
        }
        $weighted = 0;
        foreach ($results as &$r) {
            if ($r['percent'] === null) {
                continue;
            }
            $r['effectiveWeight'] = self::num(round($r['weightPercent'] / $carried * 1000) / 10);
            $weighted += $r['percent'] * ($r['weightPercent'] / $carried);
        }
        unset($r);

        return ['categories' => $results, 'weightedPercent' => self::num(round($weighted * 10) / 10)];
    }

    private static function weighted(array $scheme, array $items, array $cells): array
    {
        if (! $scheme) {
            return ['categories' => [], 'weightedPercent' => null];
        }
        $max = [];
        foreach ($items as $i) {
            $max[$i['kind'].':'.$i['id']] = $i['maxMarks'];
        }
        $mark = [];
        foreach ($cells as $c) {
            $mark[$c['itemKind'].':'.$c['itemId']] = $c['finalMarks'];
        }

        return self::weightedTotal(array_map(fn ($c) => [
            'categoryId' => $c['id'], 'name' => $c['name'], 'weightPercent' => $c['weightPercent'], 'dropLowest' => $c['dropLowest'],
            'scores' => array_values(array_filter(array_map(function ($m) use ($max, $mark) {
                $key = $m['itemKind'].':'.$m['itemId'];

                return isset($mark[$key], $max[$key]) ? ['earned' => $mark[$key], 'outOf' => $max[$key]] : null;
            }, $c['items']))),
        ], $scheme));
    }

    private static function award(?array $scale, array $totals, array $weighting): ?array
    {
        if (! $scale) {
            return null;
        }
        $standing = $weighting['categories'] ? $weighting['weightedPercent'] : $totals['percent'];

        return self::bandFor($standing, $scale['bands']);
    }

    private static function uncategorised(array $scheme, array $items): array
    {
        if (! $scheme) {
            return [];
        }
        $claimed = [];
        foreach ($scheme as $c) {
            foreach ($c['items'] as $i) {
                $claimed[$i['itemKind'].':'.$i['itemId']] = true;
            }
        }

        return array_values(array_map(fn ($i) => ['itemKind' => $i['kind'], 'itemId' => $i['id']],
            array_filter($items, fn ($i) => ! isset($claimed[$i['kind'].':'.$i['id']]))));
    }

    /** Whole numbers as ints, so JSON reads 8 rather than 8.0, as JavaScript would. */
    private static function num(int|float $v): int|float
    {
        return is_float($v) && floor($v) === $v && abs($v) < PHP_INT_MAX ? (int) $v : $v;
    }
}
