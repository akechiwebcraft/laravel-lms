<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Scoring;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Marking and results: the marking queue, manual marks, the attempt register, releasing
 * results, item analysis and re-marking a question. A learner sees a result only once it is
 * released. Port of the NestJS EvaluationController/EvaluationService.
 */
class EvaluationController extends Controller
{
    public function queue(Request $request, string $id): JsonResponse
    {
        $a = $this->assessment($request, $id);
        $items = collect($this->submitted($request, $id))->map(fn ($t) => [
            'attemptId' => $t->id, 'attemptNo' => (int) $t->attempt_no, 'submittedAt' => Iso::from($t->submitted_at),
            'candidateRef' => '#'.substr($t->id, 0, 8),
            'pendingQuestions' => count(array_filter($t->questions, fn ($q) => $q->awarded === null)),
            'totalMarks' => Scoring::toMarks(array_sum(array_map(fn ($q) => (int) $q->marks, $t->questions))),
        ])->filter(fn ($i) => $i['pendingQuestions'] > 0)->values();

        return response()->json(['assessmentId' => $id, 'assessmentTitle' => $a->title, 'items' => $items->all()]);
    }

    public function forMarking(Request $request, string $id): JsonResponse
    {
        return response()->json(self::detail($this->attempt($request, $id), false));
    }

    public function grade(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate([
            'marks' => ['required', 'array', 'min:1', 'max:200'],
            'marks.*.questionId' => ['required', 'uuid'],
            'marks.*.awarded' => ['required', 'numeric', 'min:-1000', 'max:1000', Scoring::marksRule()],
            'marks.*.feedback' => ['sometimes', 'nullable', 'string', 'max:5000'],
        ]);
        $attempt = $this->attempt($request, $id);
        if ($attempt->status !== 'SUBMITTED') {
            throw ApiProblem::badRequest('An attempt can only be marked once it has been submitted');
        }
        $byId = collect($attempt->questions)->keyBy('id');
        DB::transaction(function () use ($dto, $byId) {
            foreach ($dto['marks'] as $mark) {
                $q = $byId[$mark['questionId']] ?? throw ApiProblem::notFound('Question not found on this attempt');
                $awarded = Scoring::toHundredths($mark['awarded']);
                if ($awarded < 0 || $awarded > (int) $q->marks) {
                    throw ApiProblem::badRequest('A mark must be between 0 and '.Scoring::toMarks($q->marks).' for this question');
                }
                DB::table('attempt_questions')->where('id', $q->id)->update(['awarded' => $awarded, 'mark_source' => 'MANUAL', 'feedback' => $mark['feedback'] ?? null]);
            }
        });

        return $this->forMarking($request, $id);
    }

    public function register(Request $request, string $id): JsonResponse
    {
        $a = $this->assessment($request, $id);
        $ids = $this->scoped($request, 'attempts', false)->where('assessment_id', $id)->orderBy('started_at')->orderBy('attempt_no')->pluck('id');
        $attempts = $ids->map(fn ($aid) => AttemptController::loadAttempt($request, $aid));
        $people = DB::table('users')->whereIn('id', $attempts->pluck('user_id')->unique())->get(['id', 'name', 'email'])->keyBy('id');

        return response()->json(['assessmentId' => $id, 'assessmentTitle' => $a->title, 'items' => $attempts->map(function ($t) use ($people) {
            $d = self::detail($t, false);

            return [
                'attemptId' => $t->id, 'attemptNo' => (int) $t->attempt_no, 'userId' => $t->user_id,
                'learnerName' => $people[$t->user_id]->name ?? 'Unknown learner', 'learnerEmail' => $people[$t->user_id]->email ?? '',
                'status' => $d['status'], 'evaluation' => $d['evaluation'], 'startedAt' => Iso::from($t->started_at),
                'submittedAt' => $d['submittedAt'], 'autoSubmitted' => (bool) $t->auto_submitted, 'score' => $d['score'],
                'totalMarks' => $d['totalMarks'], 'percent' => $d['percent'], 'released' => $d['released'],
            ];
        })->all()]);
    }

    public function review(Request $request, string $id): JsonResponse
    {
        $t = $this->attempt($request, $id);
        $person = DB::table('users')->where('id', $t->user_id)->first(['name', 'email']);

        return response()->json(self::detail($t, false) + [
            'userId' => $t->user_id, 'learnerName' => $person->name ?? 'Unknown learner', 'learnerEmail' => $person->email ?? '',
            'autoSubmitted' => (bool) $t->auto_submitted,
        ]);
    }

    /** Release every fully marked attempt; the rest wait. */
    public function release(Request $request, string $id): JsonResponse
    {
        $this->assessment($request, $id);
        $attempts = $this->submitted($request, $id);
        $ready = array_filter($attempts, fn ($t) => collect($t->questions)->every(fn ($q) => $q->awarded !== null));
        $ids = array_values(array_map(fn ($t) => $t->id, array_filter($ready, fn ($t) => $t->released_at === null)));
        if ($ids) {
            DB::table('attempts')->whereIn('id', $ids)->update(['released_at' => CarbonImmutable::now(), 'updated_at' => CarbonImmutable::now()]);
        }

        return response()->json(['released' => count($ids), 'pending' => count($attempts) - count($ready)]);
    }

    public function itemAnalysis(Request $request, string $id): JsonResponse
    {
        $a = $this->assessment($request, $id);
        $attempts = $this->submitted($request, $id);
        $items = [];
        foreach ($attempts as $t) {
            $total = array_sum(array_map(fn ($q) => (int) ($q->awarded ?? 0), $t->questions));
            foreach ($t->questions as $q) {
                $items[$q->question_id] ??= ['questionId' => $q->question_id, 'stem' => $q->stem, 'sectionTitle' => $q->section_title,
                    'type' => $q->type, 'marks' => (int) $q->marks, 'rows' => [], 'options' => []];
                foreach ($q->options as $o) {
                    $items[$q->question_id]['options'][$o['text']] ??= ['isCorrect' => $o['isCorrect'], 'chosen' => 0];
                    if (in_array($o['id'], $q->selected, true)) {
                        $items[$q->question_id]['options'][$o['text']]['chosen']++;
                    }
                }
                $items[$q->question_id]['rows'][] = ['total' => $total, 'awarded' => $q->awarded === null ? null : (int) $q->awarded,
                    'answered' => Scoring::isAnswered($q->selected, $q->text_answer, $q->numeric_response)];
            }
        }

        return response()->json([
            'assessmentId' => $id, 'assessmentTitle' => $a->title, 'attemptsCounted' => count($attempts),
            'discriminationMinimum' => Scoring::DISCRIMINATION_MIN_ATTEMPTS,
            'items' => array_values(array_map(function ($item) {
                $attempted = count(array_filter($item['rows'], fn ($r) => $r['answered']));
                $options = [];
                foreach ($item['options'] as $text => $s) {
                    $options[] = ['text' => (string) $text, 'isCorrect' => $s['isCorrect'], 'chosen' => $s['chosen'],
                        'chosenPercent' => $attempted === 0 ? 0 : round($s['chosen'] / $attempted * 1000) / 10];
                }
                $difficulty = Scoring::itemDifficulty(array_column($item['rows'], 'awarded'), $item['marks']);
                $discrimination = Scoring::itemDiscrimination($item['rows'], $item['marks']);
                $marked = array_filter(array_column($item['rows'], 'awarded'), fn ($v) => $v !== null);
                $average = $marked ? array_sum($marked) / count($marked) : 0;

                return [
                    'questionId' => $item['questionId'], 'stem' => $item['stem'], 'sectionTitle' => $item['sectionTitle'], 'type' => $item['type'],
                    'marks' => Scoring::toMarks($item['marks']), 'responses' => count($item['rows']), 'attempted' => $attempted,
                    'difficultyIndex' => $difficulty, 'discriminationIndex' => $discrimination, 'averageMarks' => Scoring::toMarks((int) round($average)),
                    'options' => $options, 'flags' => Scoring::itemFlags($difficulty, $discrimination, $attempted, $options),
                ];
            }, $items)),
        ]);
    }

    /**
     * Re-mark one question on every submitted attempt: either from the bank's current key
     * (RESYNC_KEY — skipped where the options no longer match) or full marks to everyone.
     */
    public function regrade(Request $request, string $id, string $questionId): JsonResponse
    {
        $dto = $request->validate(['mode' => ['required', 'in:RESYNC_KEY,AWARD_FULL'], 'reason' => ['required', 'string', 'min:3', 'max:500']]);
        $a = $this->assessment($request, $id);
        $bank = null;
        if ($dto['mode'] === 'RESYNC_KEY') {
            $bank = $this->scoped($request, 'questions')->where('id', $questionId)->first();
            if (! $bank) {
                throw ApiProblem::notFound('That question is no longer in the bank, so there is no key to re-mark from');
            }
            $bank->options = DB::table('question_options')->where('question_id', $questionId)->pluck('is_correct', 'text')->map(fn ($v) => (bool) $v)->all();
        }
        $result = ['questionId' => $questionId, 'mode' => $dto['mode'], 'attemptsTouched' => 0, 'marksChanged' => 0,
            'releasedAffected' => 0, 'skippedMismatched' => 0, 'manualReplaced' => 0];

        DB::transaction(function () use ($request, $id, $questionId, $dto, $bank, $a, &$result) {
            foreach ($this->submitted($request, $id) as $t) {
                $q = collect($t->questions)->firstWhere('question_id', $questionId);
                if (! $q) {
                    continue;
                }
                $result['attemptsTouched']++;
                if ($dto['mode'] === 'AWARD_FULL') {
                    $awarded = (int) $q->marks;
                } else {
                    $texts = array_column($q->options, 'text');
                    if (count($bank->options) !== count($q->options) || array_diff($texts, array_map('strval', array_keys($bank->options)))) {
                        $result['skippedMismatched']++;

                        continue;
                    }
                    $options = array_map(fn ($o) => ['isCorrect' => $bank->options[$o['text']] ?? false] + $o, $q->options);
                    foreach ($options as $o) {
                        DB::table('attempt_options')->where('id', $o['id'])->update(['is_correct' => $o['isCorrect']]);
                    }
                    $key = ['numericAnswer' => $bank->numeric_answer, 'numericTolerance' => $bank->numeric_tolerance,
                        'acceptedAnswers' => json_decode($bank->accepted_answers ?? '[]', true) ?: [], 'options' => $options];
                    DB::table('attempt_questions')->where('id', $q->id)->update(['numeric_answer' => $key['numericAnswer'],
                        'numeric_tolerance' => $key['numericTolerance'], 'accepted_answers' => json_encode($key['acceptedAnswers'])]);
                    $awarded = Scoring::scoreQuestion(AttemptController::scoringInput($q, $key), (bool) $a->negative_marking);
                    if ($awarded === null) {
                        continue;
                    }
                }
                if ($q->awarded === null || (int) $q->awarded !== $awarded) {
                    $result['marksChanged']++;
                    if ($t->released_at !== null) {
                        $result['releasedAffected']++;
                    }
                }
                if ($q->mark_source === 'MANUAL') {
                    $result['manualReplaced']++;
                }
                DB::table('attempt_questions')->where('id', $q->id)->update(['awarded' => $awarded, 'mark_source' => 'AUTO']);
            }
        });

        return response()->json($result);
    }

    // ---- learner ------------------------------------------------------------------------

    public function ownResult(Request $request, string $id): JsonResponse
    {
        $t = AttemptController::loadAttempt($request, $id, $this->auth($request)->userId) ?? throw ApiProblem::notFound('Attempt not found');
        if ($t->status !== 'SUBMITTED') {
            throw ApiProblem::badRequest('This attempt has not been submitted yet');
        }
        if (! $t->released_at) {
            throw ApiProblem::forbidden('Results for this assessment have not been released yet');
        }

        return response()->json(self::detail($t, true));
    }

    public function ownAssessmentResult(Request $request, string $id): JsonResponse
    {
        $a = $this->assessment($request, $id);
        $ids = $this->scoped($request, 'attempts', false)->where('assessment_id', $id)->where('user_id', $this->auth($request)->userId)
            ->where('status', 'SUBMITTED')->orderBy('attempt_no')->pluck('id');
        $rows = $ids->map(function ($aid) use ($request) {
            $t = AttemptController::loadAttempt($request, $aid);
            $released = $t->released_at !== null;
            $score = $released ? Scoring::attemptScore(array_map(fn ($q) => $q->awarded === null ? null : (int) $q->awarded, $t->questions)) : null;
            $total = array_sum(array_map(fn ($q) => (int) $q->marks, $t->questions));

            return ['attemptId' => $t->id, 'attemptNo' => (int) $t->attempt_no, 'submittedAt' => Iso::from($t->submitted_at),
                'evaluation' => self::evaluation($t), 'score' => Scoring::toMarks($score),
                'percent' => $score === null ? null : Scoring::percent($score, $total), 'released' => $released, 'raw' => $score, 'total' => $total];
        });
        $counted = $rows->where('released', true)->values();
        $final = Scoring::finalScore($a->scoring_policy, $counted->map(fn ($r) => ['attemptNo' => $r['attemptNo'], 'score' => $r['raw']])->all());
        $percent = $final === null ? null : Scoring::percent($final, $counted[0]['total'] ?? 0);

        return response()->json([
            'assessmentId' => $id, 'assessmentTitle' => $a->title, 'scoringPolicy' => $a->scoring_policy,
            'attempts' => $rows->map(fn ($r) => array_diff_key($r, ['raw' => 1, 'total' => 1]))->all(),
            'finalScore' => Scoring::toMarks($final), 'finalPercent' => $percent,
            'passed' => $percent === null || $a->pass_percent === null ? null : $percent >= (int) $a->pass_percent,
        ]);
    }

    // ---- helpers ------------------------------------------------------------------------

    private function assessment(Request $request, string $id): object
    {
        return $this->findOr404($request, 'assessments', $id, 'Assessment not found');
    }

    private function attempt(Request $request, string $id): object
    {
        return AttemptController::loadAttempt($request, $id) ?? throw ApiProblem::notFound('Attempt not found');
    }

    /** @return list<object> submitted attempts, oldest submission first */
    private function submitted(Request $request, string $assessmentId): array
    {
        return $this->scoped($request, 'attempts', false)->where('assessment_id', $assessmentId)->where('status', 'SUBMITTED')
            ->orderBy('submitted_at')->pluck('id')->map(fn ($id) => AttemptController::loadAttempt($request, $id))->all();
    }

    private static function evaluation(object $t): string
    {
        return collect($t->questions)->every(fn ($q) => $q->awarded !== null) ? 'EVALUATED' : 'PENDING_REVIEW';
    }

    public static function detail(object $t, bool $forLearner): array
    {
        $total = array_sum(array_map(fn ($q) => (int) $q->marks, $t->questions));
        $raw = Scoring::attemptScore(array_map(fn ($q) => $q->awarded === null ? null : (int) $q->awarded, $t->questions));
        $percent = $raw === null ? null : Scoring::percent($raw, $total);
        $pass = $t->pass_percent === null ? null : (int) $t->pass_percent;

        return [
            'attemptId' => $t->id, 'assessmentId' => $t->assessment_id, 'assessmentTitle' => $t->assessment_title,
            'attemptNo' => (int) $t->attempt_no, 'status' => $t->status, 'evaluation' => self::evaluation($t),
            'submittedAt' => Iso::from($t->submitted_at), 'score' => Scoring::toMarks($raw), 'totalMarks' => Scoring::toMarks($total),
            'percent' => $percent, 'passPercent' => $pass, 'passed' => $percent === null || $pass === null ? null : $percent >= $pass,
            'released' => $forLearner ? true : $t->released_at !== null,
            'questions' => array_map(fn ($q) => [
                'id' => $q->id, 'position' => (int) $q->position, 'sectionTitle' => $q->section_title, 'type' => $q->type, 'stem' => $q->stem,
                'marks' => Scoring::toMarks($q->marks), 'awarded' => Scoring::toMarks($q->awarded), 'source' => $q->mark_source,
                'feedback' => $q->feedback, 'answered' => Scoring::isAnswered($q->selected, $q->text_answer, $q->numeric_response),
            ], $t->questions),
        ];
    }
}
