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

/**
 * Sitting an assessment. Starting an attempt copies the paper (stem, marks, key, options) into
 * attempt_questions/attempt_options, so later edits to the bank never change a sitting. The
 * key is never sent to the learner. Port of the NestJS AttemptController, AttemptService and
 * IntegrityService.
 */
class AttemptController extends Controller
{
    private const BLOCK_MESSAGES = [
        'NOT_OPEN_YET' => 'This assessment has not opened yet',
        'CLOSED' => 'This assessment has closed',
        'NO_ATTEMPTS_LEFT' => 'You have used all your attempts at this assessment',
        'NOT_TARGETED' => 'This assessment has not been set for your batch',
    ];

    public function learnerIndex(Request $request): JsonResponse
    {
        $userId = $this->auth($request)->userId;
        $now = CarbonImmutable::now();
        $courseIds = $this->scoped($request, 'enrollments')->where('user_id', $userId)->whereIn('status', ['ACTIVE', 'COMPLETED'])->pluck('course_id');
        $ids = $this->scoped($request, 'assessments')->whereIn('course_id', $courseIds)->where('status', 'PUBLISHED')->orderBy('title')->pluck('id');
        $batchIds = $this->batchIds($request, $userId);

        $items = $ids->map(function ($id) use ($request, $userId, $now, $batchIds) {
            $a = AssessmentController::paper($request, $id);
            $links = array_merge([], ...array_map(fn ($s) => $s->questions, $a->sections));
            $used = $this->scoped($request, 'attempts', false)->where('assessment_id', $id)->where('user_id', $userId)->count();
            $open = $this->scoped($request, 'attempts', false)->where('assessment_id', $id)->where('user_id', $userId)->where('status', 'IN_PROGRESS')->value('id');
            $blocked = self::blockReason($a, $used, $this->targeted($a, $batchIds), $now);

            return [
                'id' => $a->id, 'title' => $a->title, 'description' => $a->description, 'instructions' => $a->instructions,
                'courseId' => $a->course_id, 'courseTitle' => $a->course_title, 'type' => $a->type,
                'questionCount' => count($links),
                'totalMarks' => Scoring::toMarks(array_sum(array_map([AssessmentController::class, 'effective'], $links))),
                'timeLimitMinutes' => $a->time_limit_minutes === null ? null : (int) $a->time_limit_minutes,
                'attemptsAllowed' => $a->attempts_allowed === null ? null : (int) $a->attempts_allowed,
                'attemptsUsed' => $used,
                'passPercent' => $a->pass_percent === null ? null : (int) $a->pass_percent,
                'negativeMarking' => (bool) $a->negative_marking,
                'opensAt' => Iso::from($a->opens_at), 'closesAt' => Iso::from($a->closes_at),
                'openAttemptId' => $open,
                'canStart' => $open !== null || $blocked === null,
                'blockedReason' => $open === null ? $blocked : null,
                'requiresAccessCode' => $a->access_code !== null && $open === null,
            ];
        });

        return response()->json(['items' => $items->all()]);
    }

    public function start(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['accessCode' => ['sometimes', 'nullable', 'string', 'max:64']]);
        $userId = $this->auth($request)->userId;
        $tenantId = $this->auth($request)->tenantId;
        $now = CarbonImmutable::now();

        $open = $this->scoped($request, 'attempts', false)->where('assessment_id', $id)->where('user_id', $userId)->where('status', 'IN_PROGRESS')->value('id');
        if ($open) {
            return response()->json($this->present($this->expireIfDue($request, $this->loadOwn($request, $open), $now), $now), 201);
        }
        $a = AssessmentController::paper($request, $id);
        if (! $a || $a->status !== 'PUBLISHED') {
            throw ApiProblem::notFound('Assessment not found');
        }
        $enrolled = $this->scoped($request, 'enrollments')->where('course_id', $a->course_id)->where('user_id', $userId)->whereIn('status', ['ACTIVE', 'COMPLETED'])->exists();
        if (! $enrolled) {
            throw ApiProblem::forbidden('You are not enrolled in the course this assessment belongs to');
        }
        if ($a->access_code !== null && trim((string) ($dto['accessCode'] ?? '')) !== $a->access_code) {
            throw ApiProblem::forbidden(! empty($dto['accessCode']) ? 'That access code is not correct' : 'This assessment needs the access code your invigilator will give you');
        }
        // Exam eligibility by attendance (FR-ATT-2), after the access code as in attempt.service.
        if ($shortfall = LiveController::assessmentBlocker($this->auth($request)->tenantId, $a->course_id, $userId)) {
            throw ApiProblem::forbidden($shortfall);
        }
        $used = $this->scoped($request, 'attempts', false)->where('assessment_id', $id)->where('user_id', $userId)->count();
        if ($blocked = self::blockReason($a, $used, $this->targeted($a, $this->batchIds($request, $userId)), $now)) {
            throw ApiProblem::forbidden(self::BLOCK_MESSAGES[$blocked]);
        }

        $rows = [];
        foreach ($a->sections as $section) {
            $links = $a->shuffle_questions ? collect($section->questions)->shuffle()->all() : $section->questions;
            foreach ($links as $link) {
                $rows[] = [$section, $link];
            }
        }
        if (! $rows) {
            throw ApiProblem::badRequest('This assessment has no questions');
        }
        // Section clocks run back to back from the start; an untimed section has no deadline.
        $deadlines = [];
        $elapsed = 0;
        foreach ($a->sections as $section) {
            if ($section->time_limit_minutes === null) {
                $deadlines[$section->position] = null;
            } else {
                $elapsed += (int) $section->time_limit_minutes;
                $deadlines[$section->position] = $now->addMinutes($elapsed);
            }
        }
        $byLimit = $a->time_limit_minutes === null ? null : $now->addMinutes((int) $a->time_limit_minutes);
        $closes = $a->closes_at ? CarbonImmutable::parse($a->closes_at, 'UTC') : null;
        $deadline = $byLimit && $closes ? ($byLimit->lessThan($closes) ? $byLimit : $closes) : ($byLimit ?? $closes);

        $attemptId = (string) Str::uuid();
        DB::transaction(function () use ($a, $rows, $deadlines, $deadline, $attemptId, $used, $userId, $tenantId, $now) {
            DB::table('attempts')->insert([
                'id' => $attemptId, 'tenant_id' => $tenantId, 'assessment_id' => $a->id, 'user_id' => $userId, 'attempt_no' => $used + 1,
                'status' => 'IN_PROGRESS', 'started_at' => $now, 'deadline_at' => $deadline, 'auto_submitted' => false,
                'created_at' => $now, 'updated_at' => $now,
            ]);
            $options = DB::table('question_options')->whereIn('question_id', array_map(fn ($r) => $r[1]->question_id, $rows))
                ->orderBy('position')->get()->groupBy('question_id');
            foreach ($rows as $position => [$section, $link]) {
                $qid = (string) Str::uuid();
                DB::table('attempt_questions')->insert([
                    'id' => $qid, 'tenant_id' => $tenantId, 'attempt_id' => $attemptId, 'question_id' => $link->question_id,
                    'position' => $position, 'section_title' => $section->title, 'section_position' => $section->position,
                    'section_deadline_at' => $deadlines[$section->position] ?? null, 'type' => $link->type, 'stem' => $link->stem,
                    'marks' => AssessmentController::effective($link), 'negative_marks' => $link->negative_marks,
                    'numeric_answer' => $link->numeric_answer, 'numeric_tolerance' => $link->numeric_tolerance,
                    'accepted_answers' => $link->accepted_answers ?? '[]', 'selected_option_ids' => '[]', 'blank_responses' => '[]',
                    'marked_for_review' => false,
                ]);
                // For ordering, matching and gaps the stored position *is* the key, so it is kept.
                $keyed = in_array($link->type, ['ORDERING', 'MATCH', 'FILL_BLANK'], true);
                $opts = ($options[$link->question_id] ?? collect());
                if ($a->shuffle_options && ! $keyed) {
                    $opts = $opts->shuffle();
                }
                $optRows = $opts->values()->map(fn ($o, $i) => [
                    'id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'attempt_question_id' => $qid, 'text' => $o->text,
                    'is_correct' => (bool) $o->is_correct, 'position' => $keyed ? $o->position : $i, 'match_text' => $o->match_text,
                ])->all();
                if ($optRows) {
                    DB::table('attempt_options')->insert($optRows);
                }
            }
        });

        return response()->json($this->present($this->loadOwn($request, $attemptId), $now), 201);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $now = CarbonImmutable::now();

        return response()->json($this->present($this->expireIfDue($request, $this->loadOwn($request, $id), $now), $now));
    }

    public function save(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate([
            'answers' => ['required', 'array', 'min:1', 'max:200'],
            'answers.*.questionId' => ['required', 'uuid'],
            'answers.*.selectedOptionIds' => ['sometimes', 'array', 'max:20'],
            'answers.*.selectedOptionIds.*' => ['uuid'],
            'answers.*.textAnswer' => ['sometimes', 'nullable', 'string', 'max:20000'],
            'answers.*.numericAnswer' => ['sometimes', 'nullable', 'numeric'],
            'answers.*.blankResponses' => ['sometimes', 'array', 'max:10'],
            'answers.*.blankResponses.*' => ['nullable', 'string', 'max:500'],
            'answers.*.markedForReview' => ['sometimes', 'boolean'],
        ]);
        $now = CarbonImmutable::now();
        $attempt = $this->expireIfDue($request, $this->loadOwn($request, $id), $now);
        if ($attempt->status !== 'IN_PROGRESS') {
            throw ApiProblem::badRequest('This attempt has been submitted — its answers can no longer change');
        }
        $byId = collect($attempt->questions)->keyBy('id');
        DB::transaction(function () use ($dto, $byId, $now) {
            foreach ($dto['answers'] as $answer) {
                $q = $byId[$answer['questionId']] ?? throw ApiProblem::notFound('Question not found on this attempt');
                if ($q->section_deadline_at && CarbonImmutable::parse($q->section_deadline_at, 'UTC')->lessThanOrEqualTo($now)) {
                    throw ApiProblem::badRequest("Time is up for “{$q->section_title}” — its answers can no longer change");
                }
                $valid = array_column($q->options, 'id');
                if (array_diff($answer['selectedOptionIds'] ?? [], $valid)) {
                    throw ApiProblem::badRequest('That option is not offered on this question');
                }
                if (in_array($q->type, Scoring::SEQUENCE_TYPES, true) && isset($answer['selectedOptionIds'])
                    && count(array_unique($answer['selectedOptionIds'])) !== count($answer['selectedOptionIds'])) {
                    throw ApiProblem::badRequest('Each item can be used once');
                }
                if (array_key_exists('blankResponses', $answer) && $q->type !== 'FILL_BLANK') {
                    throw ApiProblem::badRequest('This question has no gaps to fill');
                }
                if (isset($answer['blankResponses']) && count($answer['blankResponses']) > self::blankCount($q)) {
                    throw ApiProblem::badRequest('This question has fewer gaps than that');
                }
                $data = [];
                if (array_key_exists('selectedOptionIds', $answer)) {
                    $data['selected_option_ids'] = json_encode(array_values($answer['selectedOptionIds']));
                }
                if (array_key_exists('textAnswer', $answer)) {
                    $data['text_answer'] = $answer['textAnswer'];
                }
                if (array_key_exists('numericAnswer', $answer)) {
                    $data['numeric_response'] = $answer['numericAnswer'] === null ? null : Scoring::toHundredths($answer['numericAnswer']);
                }
                if (array_key_exists('blankResponses', $answer)) {
                    $data['blank_responses'] = json_encode(array_map(fn ($b) => (string) $b, $answer['blankResponses']));
                }
                if (array_key_exists('markedForReview', $answer)) {
                    $data['marked_for_review'] = (bool) $answer['markedForReview'];
                }
                if (! $data) {
                    continue;
                }
                $answered = Scoring::isAnswered(
                    json_decode($data['selected_option_ids'] ?? json_encode($q->selected), true),
                    array_key_exists('text_answer', $data) ? $data['text_answer'] : $q->text_answer,
                    array_key_exists('numeric_response', $data) ? $data['numeric_response'] : $q->numeric_response,
                    json_decode($data['blank_responses'] ?? json_encode($q->blanks), true),
                );
                DB::table('attempt_questions')->where('id', $q->id)->update($data + ['answered_at' => $answered ? $now : null]);
            }
        });

        return $this->show($request, $id);
    }

    public function submit(Request $request, string $id): JsonResponse
    {
        $now = CarbonImmutable::now();
        $attempt = $this->loadOwn($request, $id);
        if ($attempt->status === 'IN_PROGRESS') {
            $overdue = $attempt->deadline_at && CarbonImmutable::parse($attempt->deadline_at, 'UTC')->lessThanOrEqualTo($now);
            DB::table('attempts')->where('id', $id)->update(['status' => 'SUBMITTED', 'submitted_at' => $now, 'auto_submitted' => $overdue, 'updated_at' => $now]);
            $attempt = $this->loadOwn($request, $id);
        }
        self::autoMark($attempt);
        $answered = count(array_filter($attempt->questions, fn ($q) => Scoring::isAnswered($q->selected, $q->text_answer, $q->numeric_response)));

        return response()->json([
            'attemptId' => $attempt->id, 'status' => $attempt->status, 'autoSubmitted' => (bool) $attempt->auto_submitted,
            'submittedAt' => Iso::from($attempt->submitted_at), 'answeredCount' => $answered, 'questionCount' => count($attempt->questions),
        ]);
    }

    // ---- integrity ----------------------------------------------------------------------

    public function reportEvents(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate([
            'events' => ['required', 'array', 'min:1', 'max:50'],
            'events.*.kind' => ['required', 'in:BLURRED,FOCUSED,PASTED,COPIED,FULLSCREEN_EXITED,RESUMED'],
            'events.*.occurredAt' => ['required', 'date'],
        ]);
        $attempt = $this->scoped($request, 'attempts', false)->where('id', $id)->where('user_id', $this->auth($request)->userId)->first();
        if (! $attempt) {
            throw ApiProblem::notFound('Attempt not found');
        }
        if ($attempt->status !== 'IN_PROGRESS') {
            throw ApiProblem::badRequest('That sitting is over');
        }
        $now = CarbonImmutable::now();
        DB::table('attempt_events')->insert(array_map(fn ($e) => [
            'id' => (string) Str::uuid(), 'tenant_id' => $this->auth($request)->tenantId, 'attempt_id' => $id, 'kind' => $e['kind'],
            'occurred_at' => CarbonImmutable::parse($e['occurredAt'])->utc(), 'created_at' => $now,
        ], $dto['events']));

        return response()->json(['recorded' => count($dto['events'])]);
    }

    public function integrity(Request $request, string $id): JsonResponse
    {
        if (! $this->scoped($request, 'attempts', false)->where('id', $id)->exists()) {
            throw ApiProblem::notFound('Attempt not found');
        }
        $events = DB::table('attempt_events')->where('attempt_id', $id)->orderBy('occurred_at')->limit(2000)->get(['kind', 'occurred_at']);
        $counts = [];
        $away = 0.0;
        $blurredAt = null;
        foreach ($events as $e) {
            $counts[$e->kind] = ($counts[$e->kind] ?? 0) + 1;
            $at = (float) CarbonImmutable::parse($e->occurred_at, 'UTC')->format('U.v');
            if ($e->kind === 'BLURRED') {
                $blurredAt = $at;
            }
            if ($e->kind === 'FOCUSED' && $blurredAt !== null) {
                $away += max(0, $at - $blurredAt);
                $blurredAt = null;
            }
        }

        return response()->json([
            'attemptId' => $id, 'counts' => (object) $counts, 'awaySeconds' => (int) round($away),
            'first' => Iso::from($events->first()?->occurred_at), 'last' => Iso::from($events->last()?->occurred_at), 'total' => $events->count(),
        ]);
    }

    // ---- shared -------------------------------------------------------------------------

    /**
     * An attempt with its questions (by position), each carrying decoded answers and its
     * options (by position), plus the assessment fields results need.
     */
    public static function loadAttempt(Request $request, string $id, ?string $userId = null): ?object
    {
        $tenantId = $request->attributes->get('auth')->tenantId;
        $attempt = DB::table('attempts as t')->join('assessments as a', 'a.id', '=', 't.assessment_id')
            ->where('t.tenant_id', $tenantId)->where('t.id', $id)->when($userId, fn ($q, $u) => $q->where('t.user_id', $u))
            ->first(['t.*', 'a.title as assessment_title', 'a.instructions as assessment_instructions', 'a.navigation_locked',
                'a.negative_marking', 'a.pass_percent']);
        if (! $attempt) {
            return null;
        }
        $questions = DB::table('attempt_questions')->where('attempt_id', $id)->orderBy('position')->get();
        $options = DB::table('attempt_options')->whereIn('attempt_question_id', $questions->pluck('id'))->orderBy('position')->get()->groupBy('attempt_question_id');
        $attempt->questions = $questions->map(function ($q) use ($options) {
            $q->selected = json_decode($q->selected_option_ids ?? '[]', true) ?: [];
            $q->blanks = json_decode($q->blank_responses ?? '[]', true) ?: [];
            $q->accepted = json_decode($q->accepted_answers ?? '[]', true) ?: [];
            $q->options = ($options[$q->id] ?? collect())->map(fn ($o) => [
                'id' => $o->id, 'text' => $o->text, 'isCorrect' => (bool) $o->is_correct, 'position' => (int) $o->position, 'matchText' => $o->match_text,
            ])->values()->all();

            return $q;
        })->all();

        return $attempt;
    }

    /** Mark every auto-gradable answer that a person has not already marked by hand. */
    public static function autoMark(object $attempt): void
    {
        foreach ($attempt->questions as $q) {
            if ($q->mark_source === 'MANUAL') {
                continue;
            }
            $awarded = Scoring::scoreQuestion(self::scoringInput($q), (bool) $attempt->negative_marking);
            if ($awarded !== null) {
                DB::table('attempt_questions')->where('id', $q->id)->update(['awarded' => $awarded, 'mark_source' => 'AUTO']);
            }
        }
    }

    public static function scoringInput(object $q, ?array $key = null): array
    {
        return [
            'type' => $q->type, 'marks' => (int) $q->marks, 'negativeMarks' => (int) $q->negative_marks,
            'numericAnswer' => ($key['numericAnswer'] ?? $q->numeric_answer) === null ? null : (int) ($key['numericAnswer'] ?? $q->numeric_answer),
            'numericTolerance' => ($key['numericTolerance'] ?? $q->numeric_tolerance) === null ? null : (int) ($key['numericTolerance'] ?? $q->numeric_tolerance),
            'acceptedAnswers' => $key['acceptedAnswers'] ?? $q->accepted,
            'selectedOptionIds' => $q->selected, 'textAnswer' => $q->text_answer,
            'numericResponse' => $q->numeric_response === null ? null : (int) $q->numeric_response,
            'blankResponses' => $q->blanks, 'options' => $key['options'] ?? $q->options,
        ];
    }

    private function loadOwn(Request $request, string $id): object
    {
        return self::loadAttempt($request, $id, $this->auth($request)->userId) ?? throw ApiProblem::notFound('Attempt not found');
    }

    /** A sitting past its deadline is submitted, as if the learner had pressed the button. */
    private function expireIfDue(Request $request, object $attempt, CarbonImmutable $now): object
    {
        if ($attempt->status !== 'IN_PROGRESS' || ! $attempt->deadline_at || CarbonImmutable::parse($attempt->deadline_at, 'UTC')->greaterThan($now)) {
            return $attempt;
        }
        DB::table('attempts')->where('id', $attempt->id)->update(['status' => 'SUBMITTED', 'submitted_at' => $attempt->deadline_at, 'auto_submitted' => true, 'updated_at' => $now]);

        return $this->loadOwn($request, $attempt->id);
    }

    private function batchIds(Request $request, string $userId): array
    {
        return DB::table('batch_members as m')->join('enrollments as e', 'e.id', '=', 'm.enrollment_id')
            ->where('m.tenant_id', $this->auth($request)->tenantId)->where('e.user_id', $userId)->whereNull('e.deleted_at')->pluck('m.batch_id')->all();
    }

    private function targeted(object $a, array $batchIds): bool
    {
        return ! $a->target_batch_ids || array_intersect($a->target_batch_ids, $batchIds);
    }

    private static function blockReason(object $a, int $used, bool $targeted, CarbonImmutable $now): ?string
    {
        return match (true) {
            ! $targeted => 'NOT_TARGETED',
            $a->opens_at && $now->lessThan(CarbonImmutable::parse($a->opens_at, 'UTC')) => 'NOT_OPEN_YET',
            $a->closes_at && $now->greaterThanOrEqualTo(CarbonImmutable::parse($a->closes_at, 'UTC')) => 'CLOSED',
            $a->attempts_allowed !== null && $used >= (int) $a->attempts_allowed => 'NO_ATTEMPTS_LEFT',
            default => null,
        };
    }

    private static function blankCount(object $q): int
    {
        return count(array_unique(array_column($q->options, 'position')));
    }

    private static function secondsLeft(?string $deadline, CarbonImmutable $now): ?int
    {
        if (! $deadline) {
            return null;
        }

        return max(0, (int) floor(CarbonImmutable::parse($deadline, 'UTC')->getTimestamp() - $now->getTimestamp()));
    }

    /** The learner's view: no key, no per-option correctness. */
    private function present(object $t, CarbonImmutable $now): array
    {
        $inProgress = $t->status === 'IN_PROGRESS';
        $expired = fn ($q) => $q->section_deadline_at !== null && CarbonImmutable::parse($q->section_deadline_at, 'UTC')->lessThanOrEqualTo($now);
        $sections = [];
        foreach ($t->questions as $q) {
            $p = (int) $q->section_position;
            if (isset($sections[$p])) {
                $sections[$p]['questionCount']++;

                continue;
            }
            $sections[$p] = [
                'position' => $p, 'title' => $q->section_title, 'deadlineAt' => Iso::from($q->section_deadline_at),
                'remainingSeconds' => $inProgress ? self::secondsLeft($q->section_deadline_at, $now) : 0,
                'expired' => $expired($q), 'questionCount' => 1,
            ];
        }
        ksort($sections);

        return [
            'id' => $t->id, 'assessmentId' => $t->assessment_id, 'title' => $t->assessment_title, 'instructions' => $t->assessment_instructions,
            'attemptNo' => (int) $t->attempt_no, 'status' => $t->status, 'autoSubmitted' => (bool) $t->auto_submitted,
            'navigationLocked' => (bool) $t->navigation_locked,
            'totalMarks' => Scoring::toMarks(array_sum(array_map(fn ($q) => (int) $q->marks, $t->questions))),
            'startedAt' => Iso::from($t->started_at), 'deadlineAt' => Iso::from($t->deadline_at), 'submittedAt' => Iso::from($t->submitted_at),
            'serverTime' => Iso::from($now->format('Y-m-d H:i:s.v')),
            'remainingSeconds' => $inProgress ? self::secondsLeft($t->deadline_at, $now) : 0,
            'sections' => array_values($sections),
            'questions' => array_map(fn ($q) => [
                'id' => $q->id, 'position' => (int) $q->position, 'sectionTitle' => $q->section_title, 'sectionPosition' => (int) $q->section_position,
                'sectionExpired' => $expired($q), 'type' => $q->type, 'stem' => $q->stem,
                'marks' => Scoring::toMarks($q->marks), 'negativeMarks' => Scoring::toMarks($q->negative_marks),
                'options' => self::displayOptions($q), 'prompts' => self::prompts($q),
                'blankCount' => $q->type === 'FILL_BLANK' ? self::blankCount($q) : 0,
                'selectedOptionIds' => $q->selected, 'textAnswer' => $q->text_answer,
                'numericAnswer' => Scoring::toMarks($q->numeric_response), 'blankResponses' => $q->blanks,
                'markedForReview' => (bool) $q->marked_for_review,
                'answered' => Scoring::isAnswered($q->selected, $q->text_answer, $q->numeric_response, $q->blanks),
            ], $t->questions),
        ];
    }

    /** Ordering/match items are shown in a stable shuffle seeded by the question, never in key order. */
    private static function displayOptions(object $q): array
    {
        if ($q->type === 'FILL_BLANK') {
            return [];
        }
        if (! in_array($q->type, Scoring::SEQUENCE_TYPES, true)) {
            return array_map(fn ($o) => ['id' => $o['id'], 'text' => $o['text'], 'position' => $o['position']], $q->options);
        }
        $items = $q->options;
        usort($items, fn ($a, $b) => Scoring::fnv($q->id.$a['id']) <=> Scoring::fnv($q->id.$b['id']));

        return array_map(fn ($o, $i) => [
            'id' => $o['id'], 'text' => $q->type === 'MATCH' ? ($o['matchText'] ?? $o['text']) : $o['text'], 'position' => $i,
        ], $items, array_keys($items));
    }

    private static function prompts(object $q): array
    {
        if ($q->type !== 'MATCH') {
            return [];
        }

        return array_map(fn ($o, $i) => ['index' => $i, 'text' => $o['text']], $q->options, array_keys($q->options));
    }
}
