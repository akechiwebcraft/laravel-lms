<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Scoring;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Assessment authoring: the paper (sections → linked bank questions), its rules, the batches
 * it is set for, and publishing. Port of the NestJS AssessmentController/AssessmentService.
 * Once published, the paper is frozen — an attempt is scored against the paper it was sat on.
 */
class AssessmentController extends Controller
{
    private const TYPES = 'PRACTICE,GRADED,MOCK,MIDTERM,FINAL,SURVEY';

    private const PUBLISHED_EDITABLE = ['closesAt', 'accessCode'];

    private const COLUMNS = [
        'title' => 'title', 'description' => 'description', 'instructions' => 'instructions', 'type' => 'type',
        'timeLimitMinutes' => 'time_limit_minutes', 'attemptsAllowed' => 'attempts_allowed', 'scoringPolicy' => 'scoring_policy',
        'negativeMarking' => 'negative_marking', 'passPercent' => 'pass_percent', 'shuffleQuestions' => 'shuffle_questions',
        'shuffleOptions' => 'shuffle_options', 'navigationLocked' => 'navigation_locked', 'accessCode' => 'access_code',
    ];

    public function index(Request $request): JsonResponse
    {
        $q = $request->validate([
            'courseId' => ['nullable', 'uuid'],
            'status' => ['nullable', 'in:DRAFT,PUBLISHED,CLOSED'],
            'type' => ['nullable', 'in:'.self::TYPES],
            'q' => ['nullable', 'string', 'max:160'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);
        $page = (int) ($q['page'] ?? 1);
        $pageSize = (int) ($q['pageSize'] ?? 20);
        $query = $this->scoped($request, 'assessments')
            ->when($q['courseId'] ?? null, fn ($w, $v) => $w->where('course_id', $v))
            ->when($q['status'] ?? null, fn ($w, $v) => $w->where('status', $v))
            ->when($q['type'] ?? null, fn ($w, $v) => $w->where('type', $v))
            ->when($q['q'] ?? null, fn ($w, $v) => $w->where('title', 'like', '%'.addcslashes($v, '%_\\').'%'));
        $total = (clone $query)->count();
        $ids = $query->orderByDesc('updated_at')->offset(($page - 1) * $pageSize)->limit($pageSize)->pluck('id');

        return response()->json([
            'items' => $ids->map(fn ($id) => self::summary(self::paper($request, $id)))->all(),
            'page' => $page, 'pageSize' => $pageSize, 'total' => $total,
        ]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return response()->json(self::detail($this->load($request, $id)));
    }

    public function store(Request $request): JsonResponse
    {
        $dto = $this->validated($request, creating: true);
        $this->findOr404($request, 'courses', $dto['courseId'], 'Course not found');
        $dto += ['type' => 'GRADED', 'scoringPolicy' => 'BEST', 'negativeMarking' => false, 'shuffleQuestions' => false, 'shuffleOptions' => false, 'navigationLocked' => false];
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('assessments')->insert($this->columns($dto) + [
            'id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'course_id' => $dto['courseId'], 'status' => 'DRAFT',
            'created_by' => $this->auth($request)->userId, 'created_at' => $now, 'updated_at' => $now,
        ]);

        return response()->json(self::detail($this->load($request, $id)), 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $existing = $this->load($request, $id);
        $dto = $this->validated($request, creating: false);
        if ($existing->status !== 'DRAFT') {
            $refused = array_diff(array_keys($dto), self::PUBLISHED_EDITABLE);
            if ($refused) {
                throw ApiProblem::conflict('A '.strtolower($existing->status).' assessment can no longer be edited — only '.implode(' and ', self::PUBLISHED_EDITABLE).'. Refused: '.implode(', ', $refused));
            }
        }
        $timeLimit = array_key_exists('timeLimitMinutes', $dto) ? $dto['timeLimitMinutes'] : $existing->time_limit_minutes;
        if ($timeLimit !== null) {
            $allotted = (int) $this->scoped($request, 'assessment_sections', false)->where('assessment_id', $id)->sum('time_limit_minutes');
            if ($allotted > $timeLimit) {
                throw ApiProblem::badRequest("The sections are allotted {$allotted} minutes, which is more than the paper's {$timeLimit}");
            }
        }
        $opens = array_key_exists('opensAt', $dto) ? $dto['opensAt'] : $existing->opens_at;
        $closes = array_key_exists('closesAt', $dto) ? $dto['closesAt'] : $existing->closes_at;
        if ($opens && $closes && CarbonImmutable::parse($closes, 'UTC')->lessThanOrEqualTo(CarbonImmutable::parse($opens, 'UTC'))) {
            throw ApiProblem::badRequest('The closing time must be after the opening time');
        }
        $this->scoped($request, 'assessments')->where('id', $id)->update($this->columns($dto) + ['updated_at' => CarbonImmutable::now()]);

        return $this->show($request, $id);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $this->load($request, $id);
        $this->scoped($request, 'assessments')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->json(null);
    }

    public function publish(Request $request, string $id): JsonResponse
    {
        $paper = $this->load($request, $id);
        $blockers = [];
        if ($paper->status !== 'DRAFT') {
            $blockers[] = 'Only a draft assessment can be published';
        }
        if (! $paper->sections) {
            $blockers[] = 'Add at least one section';
        } elseif (collect($paper->sections)->every(fn ($s) => ! $s->questions)) {
            $blockers[] = 'Add at least one question';
        }
        if ($blockers) {
            throw ApiProblem::badRequest(implode('; ', $blockers));
        }
        $now = CarbonImmutable::now();
        $this->scoped($request, 'assessments')->where('id', $id)->update(['status' => 'PUBLISHED', 'published_at' => $now, 'updated_at' => $now]);

        return $this->show($request, $id);
    }

    public function close(Request $request, string $id): JsonResponse
    {
        if ($this->load($request, $id)->status !== 'PUBLISHED') {
            throw ApiProblem::badRequest('Only a published assessment can be closed');
        }
        $this->scoped($request, 'assessments')->where('id', $id)->update(['status' => 'CLOSED', 'updated_at' => CarbonImmutable::now()]);

        return $this->show($request, $id);
    }

    // ---- sections -----------------------------------------------------------------------

    public function addSection(Request $request, string $id): JsonResponse
    {
        $paper = $this->load($request, $id);
        self::assertDraft($paper->status, 'section');
        $dto = $request->validate($this->sectionRules(true));
        if (count($paper->sections) >= 20) {
            throw ApiProblem::badRequest('An assessment can have at most 20 sections');
        }
        $this->assertSectionTiming($request, $paper, $dto['timeLimitMinutes'] ?? null);
        $sectionId = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('assessment_sections')->insert([
            'id' => $sectionId, 'tenant_id' => $this->auth($request)->tenantId, 'assessment_id' => $id, 'title' => $dto['title'],
            'instructions' => $dto['instructions'] ?? null, 'time_limit_minutes' => $dto['timeLimitMinutes'] ?? null,
            'position' => $this->nextPosition($request, 'assessment_sections', 'assessment_id', $id), 'created_at' => $now, 'updated_at' => $now,
        ]);
        $this->touchPaper($request, $id);

        return response()->json($this->sectionOf($request, $id, $sectionId), 201);
    }

    public function updateSection(Request $request, string $sectionId): JsonResponse
    {
        $section = $this->loadSection($request, $sectionId);
        $dto = $request->validate($this->sectionRules(false));
        if (array_key_exists('timeLimitMinutes', $dto)) {
            $this->assertSectionTiming($request, $this->load($request, $section->assessment_id), $dto['timeLimitMinutes'], $sectionId);
        }
        $values = [];
        foreach (['title' => 'title', 'instructions' => 'instructions', 'timeLimitMinutes' => 'time_limit_minutes'] as $key => $column) {
            if (array_key_exists($key, $dto)) {
                $values[$column] = $dto[$key];
            }
        }
        $this->scoped($request, 'assessment_sections', false)->where('id', $sectionId)->update($values + ['updated_at' => CarbonImmutable::now()]);
        $this->touchPaper($request, $section->assessment_id);

        return response()->json($this->sectionOf($request, $section->assessment_id, $sectionId));
    }

    public function removeSection(Request $request, string $sectionId): JsonResponse
    {
        $section = $this->loadSection($request, $sectionId);
        DB::transaction(function () use ($request, $sectionId) {
            $this->scoped($request, 'assessment_questions', false)->where('section_id', $sectionId)->delete();
            $this->scoped($request, 'assessment_sections', false)->where('id', $sectionId)->delete();
        });
        $this->touchPaper($request, $section->assessment_id);

        return response()->json(null);
    }

    // ---- paper questions ----------------------------------------------------------------

    public function addQuestion(Request $request, string $sectionId): JsonResponse
    {
        $section = $this->loadSection($request, $sectionId, 'question');
        $dto = $request->validate(['questionId' => ['required', 'uuid'], 'marksOverride' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:1000', Scoring::marksRule()]]);
        $this->findOr404($request, 'questions', $dto['questionId'], 'Question not found');
        if ($this->scoped($request, 'assessment_questions', false)->where('section_id', $sectionId)->where('question_id', $dto['questionId'])->exists()) {
            throw ApiProblem::conflict('That question is already in this section');
        }
        $linkId = (string) Str::uuid();
        DB::table('assessment_questions')->insert([
            'id' => $linkId, 'tenant_id' => $this->auth($request)->tenantId, 'section_id' => $sectionId, 'question_id' => $dto['questionId'],
            'position' => $this->nextPosition($request, 'assessment_questions', 'section_id', $sectionId),
            'marks_override' => isset($dto['marksOverride']) ? Scoring::toHundredths($dto['marksOverride']) : null, 'created_at' => CarbonImmutable::now(),
        ]);
        $this->touchPaper($request, $section->assessment_id);
        $link = collect(self::paper($request, $section->assessment_id)->sections)->flatMap(fn ($s) => $s->questions)->firstWhere('id', $linkId);

        return response()->json(self::paperQuestion($link), 201);
    }

    /** Draw up to `count` random bank questions matching a blueprint that are not on the paper yet. */
    public function fill(Request $request, string $sectionId): JsonResponse
    {
        $section = $this->loadSection($request, $sectionId, 'question');
        $dto = $request->validate([
            'bankId' => ['sometimes', 'nullable', 'uuid'],
            'tags' => ['sometimes', 'array', 'max:10'],
            'tags.*' => ['string', 'min:1', 'max:60'],
            'difficulty' => ['sometimes', 'nullable', 'in:EASY,MEDIUM,HARD'],
            'type' => ['sometimes', 'nullable', 'in:MCQ,MSQ,TRUE_FALSE,NUMERIC,SHORT_ANSWER,ORDERING,MATCH,FILL_BLANK,ESSAY'],
            'count' => ['required', 'integer', 'min:1', 'max:50'],
            'marksOverride' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:1000', Scoring::marksRule()],
        ]);
        $onPaper = DB::table('assessment_questions as aq')->join('assessment_sections as s', 's.id', '=', 'aq.section_id')
            ->where('s.assessment_id', $section->assessment_id)->pluck('aq.question_id');
        $pool = $this->scoped($request, 'questions')->whereNotIn('id', $onPaper)
            ->whereIn('bank_id', $this->scoped($request, 'question_banks')->select('id'))
            ->when($dto['bankId'] ?? null, fn ($q, $v) => $q->where('bank_id', $v))
            ->when($dto['difficulty'] ?? null, fn ($q, $v) => $q->where('difficulty', $v))
            ->when($dto['type'] ?? null, fn ($q, $v) => $q->where('type', $v));
        foreach ($dto['tags'] ?? [] as $tag) {
            $pool->whereJsonContains('tags', $tag); // every tag: "algebra + quadratics" names one topic
        }
        $available = (clone $pool)->count();
        $ids = $pool->limit(2000)->pluck('id')->shuffle()->take($dto['count'])->values();
        $start = $this->nextPosition($request, 'assessment_questions', 'section_id', $sectionId);
        $override = isset($dto['marksOverride']) ? Scoring::toHundredths($dto['marksOverride']) : null;
        if ($ids->isNotEmpty()) {
            DB::table('assessment_questions')->insert($ids->map(fn ($qid, $i) => [
                'id' => (string) Str::uuid(), 'tenant_id' => $this->auth($request)->tenantId, 'section_id' => $sectionId,
                'question_id' => $qid, 'position' => $start + $i, 'marks_override' => $override, 'created_at' => CarbonImmutable::now(),
            ])->all());
            $this->touchPaper($request, $section->assessment_id);
        }
        $added = collect(self::paper($request, $section->assessment_id)->sections)->firstWhere('id', $sectionId)->questions;
        $added = array_values(array_filter($added, fn ($l) => $ids->contains($l->question_id)));

        return response()->json([
            'requested' => $dto['count'], 'added' => count($added), 'available' => $available,
            'shortfall' => max(0, $dto['count'] - count($added)), 'questions' => array_map([self::class, 'paperQuestion'], $added),
        ]);
    }

    public function reorderQuestions(Request $request, string $sectionId): JsonResponse
    {
        $section = $this->loadSection($request, $sectionId, 'question');
        $dto = $request->validate(['orderedIds' => ['required', 'array', 'min:1'], 'orderedIds.*' => ['uuid']]);
        $current = $this->scoped($request, 'assessment_questions', false)->where('section_id', $sectionId)->pluck('id')->all();
        $given = $dto['orderedIds'];
        if (count($current) !== count($given) || array_diff($current, $given)) {
            throw ApiProblem::badRequest('The order must list every question in this section exactly once');
        }
        DB::transaction(function () use ($request, $given) {
            foreach ($given as $position => $linkId) {
                $this->scoped($request, 'assessment_questions', false)->where('id', $linkId)->update(['position' => $position]);
            }
        });
        $this->touchPaper($request, $section->assessment_id);

        return response()->json($this->sectionOf($request, $section->assessment_id, $sectionId));
    }

    public function removeQuestion(Request $request, string $linkId): JsonResponse
    {
        $link = $this->scoped($request, 'assessment_questions', false)->where('id', $linkId)->first();
        if (! $link) {
            throw ApiProblem::notFound('Question not found on this paper');
        }
        $section = $this->loadSection($request, $link->section_id, 'question');
        $this->scoped($request, 'assessment_questions', false)->where('id', $linkId)->delete();
        $this->touchPaper($request, $section->assessment_id);

        return response()->json(null);
    }

    public function setTargets(Request $request, string $id): JsonResponse
    {
        $paper = $this->load($request, $id);
        $dto = $request->validate(['batchIds' => ['present', 'array', 'max:200'], 'batchIds.*' => ['uuid']]);
        if ($paper->status === 'CLOSED') {
            throw ApiProblem::conflict('A closed assessment can no longer be set for a batch');
        }
        $unique = array_values(array_unique($dto['batchIds']));
        if ($unique && $this->scoped($request, 'batches')->whereIn('id', $unique)->where('course_id', $paper->course_id)->count() !== count($unique)) {
            throw ApiProblem::badRequest('Every batch must belong to the course this assessment examines');
        }
        DB::transaction(function () use ($request, $id, $unique) {
            $this->scoped($request, 'assessment_targets', false)->where('assessment_id', $id)->delete();
            foreach ($unique as $batchId) {
                DB::table('assessment_targets')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->auth($request)->tenantId, 'assessment_id' => $id, 'batch_id' => $batchId, 'created_at' => CarbonImmutable::now()]);
            }
        });

        return response()->json($unique);
    }

    /** A bank question is leaving: take it off draft papers; refuse if a published paper uses it. */
    public static function detachQuestionFromDrafts(Request $request, string $questionId): void
    {
        $tenantId = $request->attributes->get('auth')->tenantId;
        $links = DB::table('assessment_questions as aq')->join('assessment_sections as s', 's.id', '=', 'aq.section_id')
            ->join('assessments as a', 'a.id', '=', 's.assessment_id')->where('aq.tenant_id', $tenantId)
            ->where('aq.question_id', $questionId)->get(['aq.id', 'a.status']);
        if ($links->contains(fn ($l) => $l->status !== 'DRAFT')) {
            throw ApiProblem::conflict('This question is on a published assessment and cannot be deleted. Close or replace the paper first.');
        }
        DB::table('assessment_questions')->whereIn('id', $links->pluck('id'))->delete();
    }

    // ---- loading and presenting ---------------------------------------------------------

    /**
     * The assessment with its sections (by position), each with its linked questions (by
     * position) and their bank question, plus the course title and target batch ids.
     */
    public static function paper(Request $request, string $id): ?object
    {
        $tenantId = $request->attributes->get('auth')->tenantId;
        $a = DB::table('assessments as a')->leftJoin('courses as c', 'c.id', '=', 'a.course_id')
            ->where('a.tenant_id', $tenantId)->whereNull('a.deleted_at')->where('a.id', $id)->first(['a.*', 'c.title as course_title']);
        if (! $a) {
            return null;
        }
        $sections = DB::table('assessment_sections')->where('tenant_id', $tenantId)->where('assessment_id', $id)->orderBy('position')->get();
        $links = DB::table('assessment_questions as aq')->join('questions as q', 'q.id', '=', 'aq.question_id')
            ->whereIn('aq.section_id', $sections->pluck('id'))->orderBy('aq.position')
            ->get(['aq.*', 'q.type', 'q.stem', 'q.difficulty', 'q.bank_id', 'q.marks as question_marks', 'q.negative_marks',
                'q.numeric_answer', 'q.numeric_tolerance', 'q.accepted_answers'])->groupBy('section_id');
        $a->sections = $sections->map(function ($s) use ($links) {
            $s->questions = ($links[$s->id] ?? collect())->values()->all();

            return $s;
        })->all();
        $a->target_batch_ids = DB::table('assessment_targets')->where('assessment_id', $id)->pluck('batch_id')->all();

        return $a;
    }

    public static function effective(object $link): int
    {
        return (int) ($link->marks_override ?? $link->question_marks);
    }

    public static function paperQuestion(object $l): array
    {
        return [
            'id' => $l->id, 'questionId' => $l->question_id, 'position' => (int) $l->position,
            'marks' => Scoring::toMarks(self::effective($l)), 'marksOverride' => Scoring::toMarks($l->marks_override),
            'type' => $l->type, 'stem' => $l->stem, 'difficulty' => $l->difficulty, 'bankId' => $l->bank_id,
        ];
    }

    public static function presentSection(object $s): array
    {
        return [
            'id' => $s->id, 'title' => $s->title, 'instructions' => $s->instructions,
            'timeLimitMinutes' => $s->time_limit_minutes === null ? null : (int) $s->time_limit_minutes, 'position' => (int) $s->position,
            'questions' => array_map([self::class, 'paperQuestion'], $s->questions),
            'totalMarks' => Scoring::toMarks(array_sum(array_map([self::class, 'effective'], $s->questions))),
        ];
    }

    public static function summary(object $a): array
    {
        $links = array_merge([], ...array_map(fn ($s) => $s->questions, $a->sections));

        return [
            'id' => $a->id, 'courseId' => $a->course_id, 'courseTitle' => $a->course_title, 'title' => $a->title,
            'description' => $a->description, 'instructions' => $a->instructions, 'type' => $a->type, 'status' => $a->status,
            'timeLimitMinutes' => $a->time_limit_minutes === null ? null : (int) $a->time_limit_minutes,
            'attemptsAllowed' => $a->attempts_allowed === null ? null : (int) $a->attempts_allowed,
            'scoringPolicy' => $a->scoring_policy, 'negativeMarking' => (bool) $a->negative_marking,
            'passPercent' => $a->pass_percent === null ? null : (int) $a->pass_percent,
            'shuffleQuestions' => (bool) $a->shuffle_questions, 'shuffleOptions' => (bool) $a->shuffle_options,
            'navigationLocked' => (bool) $a->navigation_locked, 'opensAt' => Iso::from($a->opens_at), 'closesAt' => Iso::from($a->closes_at),
            'accessCode' => $a->access_code, 'publishedAt' => Iso::from($a->published_at), 'questionCount' => count($links),
            'totalMarks' => Scoring::toMarks(array_sum(array_map([self::class, 'effective'], $links))),
            'createdAt' => Iso::from($a->created_at), 'updatedAt' => Iso::from($a->updated_at),
        ];
    }

    public static function detail(object $a): array
    {
        return self::summary($a) + ['sections' => array_map([self::class, 'presentSection'], $a->sections), 'targetBatchIds' => $a->target_batch_ids];
    }

    private function load(Request $request, string $id): object
    {
        return self::paper($request, $id) ?? throw ApiProblem::notFound('Assessment not found');
    }

    private function loadSection(Request $request, string $sectionId, string $what = 'section'): object
    {
        $section = DB::table('assessment_sections as s')->join('assessments as a', 'a.id', '=', 's.assessment_id')
            ->where('s.tenant_id', $this->auth($request)->tenantId)->whereNull('a.deleted_at')->where('s.id', $sectionId)
            ->first(['s.*', 'a.status as assessment_status']);
        if (! $section) {
            throw ApiProblem::notFound('Section not found');
        }
        self::assertDraft($section->assessment_status, $what);

        return $section;
    }

    private function sectionOf(Request $request, string $assessmentId, string $sectionId): array
    {
        return self::presentSection(collect(self::paper($request, $assessmentId)->sections)->firstWhere('id', $sectionId));
    }

    private static function assertDraft(string $status, string $what): void
    {
        if ($status !== 'DRAFT') {
            throw ApiProblem::conflict('A '.strtolower($status)." assessment's {$what}s cannot change — an attempt is scored against the paper it was sat on");
        }
    }

    private function assertSectionTiming(Request $request, object $paper, ?int $minutes, ?string $exceptSectionId = null): void
    {
        if ($minutes === null || $paper->time_limit_minutes === null) {
            return;
        }
        $total = $minutes + (int) $this->scoped($request, 'assessment_sections', false)->where('assessment_id', $paper->id)
            ->when($exceptSectionId, fn ($q, $v) => $q->where('id', '!=', $v))->sum('time_limit_minutes');
        if ($total > (int) $paper->time_limit_minutes) {
            throw ApiProblem::badRequest("The sections would be allotted {$total} minutes, which is more than the paper's {$paper->time_limit_minutes}");
        }
    }

    private function nextPosition(Request $request, string $table, string $parent, string $parentId): int
    {
        $max = $this->scoped($request, $table, false)->where($parent, $parentId)->max('position');

        return $max === null ? 0 : (int) $max + 1;
    }

    private function touchPaper(Request $request, string $id): void
    {
        $this->scoped($request, 'assessments')->where('id', $id)->update(['updated_at' => CarbonImmutable::now()]);
    }

    private function sectionRules(bool $creating): array
    {
        return [
            'title' => [$creating ? 'required' : 'sometimes', 'string', 'min:1', 'max:160'],
            'instructions' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'timeLimitMinutes' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:1440'],
        ];
    }

    private function validated(Request $request, bool $creating): array
    {
        $dto = $request->validate([
            'courseId' => $creating ? ['required', 'uuid'] : ['prohibited'],
            'title' => [$creating ? 'required' : 'sometimes', 'string', 'min:3', 'max:160'],
            'description' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'type' => ['sometimes', 'in:'.self::TYPES],
            'instructions' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'timeLimitMinutes' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:1440'],
            'attemptsAllowed' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:100'],
            'scoringPolicy' => ['sometimes', 'in:BEST,LAST,AVERAGE'],
            'negativeMarking' => ['sometimes', 'boolean'],
            'passPercent' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100'],
            'shuffleQuestions' => ['sometimes', 'boolean'],
            'shuffleOptions' => ['sometimes', 'boolean'],
            'navigationLocked' => ['sometimes', 'boolean'],
            'opensAt' => ['sometimes', 'nullable', 'date'],
            'closesAt' => ['sometimes', 'nullable', 'date'],
            'accessCode' => ['sometimes', 'nullable', 'string', 'min:4', 'max:64'],
        ], ['title.min' => 'Give the assessment a title of at least 3 characters', 'title.required' => 'Give the assessment a title of at least 3 characters']);
        if (! empty($dto['opensAt']) && ! empty($dto['closesAt']) && strtotime($dto['closesAt']) <= strtotime($dto['opensAt'])) {
            throw ValidationException::withMessages(['closesAt' => 'The closing time must be after the opening time']);
        }
        foreach (['opensAt', 'closesAt'] as $key) {
            if (array_key_exists($key, $dto) && $dto[$key] !== null) {
                $dto[$key] = CarbonImmutable::parse($dto[$key])->utc()->format('Y-m-d H:i:s.v');
            }
        }

        return $dto;
    }

    private function columns(array $dto): array
    {
        $out = [];
        foreach (self::COLUMNS + ['opensAt' => 'opens_at', 'closesAt' => 'closes_at'] as $key => $column) {
            if (array_key_exists($key, $dto)) {
                // ISO strings (`…Z`) are not DATETIME literals; strict MariaDB refuses them.
                $out[$column] = in_array($key, ['opensAt', 'closesAt'], true) && $dto[$key] !== null
                    ? \Carbon\CarbonImmutable::parse($dto[$key])->utc() : $dto[$key];
            }
        }

        return $out;
    }
}
