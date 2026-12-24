<?php

namespace Tests\Unit;

use App\Support\Scoring;
use PHPUnit\Framework\TestCase;

/** Mirrors packages/contracts/src/assess/evaluation.spec.ts and question.spec.ts. */
class ScoringTest extends TestCase
{
    private function q(array $over): array
    {
        return $over + [
            'type' => 'MCQ', 'marks' => 200, 'negativeMarks' => 50, 'numericAnswer' => null, 'numericTolerance' => null,
            'acceptedAnswers' => [], 'selectedOptionIds' => [], 'textAnswer' => null, 'numericResponse' => null, 'blankResponses' => [],
            'options' => [['id' => 'a', 'isCorrect' => false, 'position' => 0, 'text' => '4'], ['id' => 'b', 'isCorrect' => true, 'position' => 1, 'text' => '7']],
        ];
    }

    public function test_mcq_right_wrong_blank_and_negative_marking(): void
    {
        $this->assertSame(200, Scoring::scoreQuestion($this->q(['selectedOptionIds' => ['b']]), true));
        $this->assertSame(-50, Scoring::scoreQuestion($this->q(['selectedOptionIds' => ['a']]), true));
        $this->assertSame(0, Scoring::scoreQuestion($this->q(['selectedOptionIds' => ['a']]), false));
        $this->assertSame(0, Scoring::scoreQuestion($this->q([]), true), 'an unanswered question costs nothing');
    }

    public function test_numeric_tolerance_short_answer_and_gaps_ignore_case_and_spacing(): void
    {
        $this->assertSame(200, Scoring::scoreQuestion($this->q(['type' => 'NUMERIC', 'numericAnswer' => 14400, 'numericTolerance' => 50, 'numericResponse' => 14450]), false));
        $this->assertSame(0, Scoring::scoreQuestion($this->q(['type' => 'NUMERIC', 'numericAnswer' => 14400, 'numericTolerance' => 50, 'numericResponse' => 14451]), false));
        $this->assertSame(200, Scoring::scoreQuestion($this->q(['type' => 'SHORT_ANSWER', 'acceptedAnswers' => ['Delhi'], 'textAnswer' => ' delhi ']), false));
        $gap = ['type' => 'FILL_BLANK', 'options' => [['id' => 'x', 'isCorrect' => false, 'position' => 1, 'text' => '2'], ['id' => 'y', 'isCorrect' => false, 'position' => 1, 'text' => 'two']]];
        $this->assertSame(200, Scoring::scoreQuestion($this->q($gap + ['blankResponses' => [' Two ']]), false));
        $this->assertSame(0, Scoring::scoreQuestion($this->q($gap + ['blankResponses' => ['three']]), false));
    }

    public function test_ordering_needs_the_exact_sequence_and_essay_is_left_to_a_person(): void
    {
        $ord = ['type' => 'ORDERING', 'options' => [['id' => 'one', 'isCorrect' => false, 'position' => 0, 'text' => '1'], ['id' => 'ten', 'isCorrect' => false, 'position' => 1, 'text' => '10']]];
        $this->assertSame(200, Scoring::scoreQuestion($this->q($ord + ['selectedOptionIds' => ['one', 'ten']]), false));
        $this->assertSame(0, Scoring::scoreQuestion($this->q($ord + ['selectedOptionIds' => ['ten', 'one']]), false));
        $this->assertNull(Scoring::scoreQuestion($this->q(['type' => 'ESSAY', 'textAnswer' => 'words']), false));
    }

    public function test_totals_never_go_below_zero_and_wait_for_every_mark(): void
    {
        $this->assertSame(0, Scoring::attemptScore([-50, -50]));
        $this->assertNull(Scoring::attemptScore([200, null]));
        $this->assertSame(80, Scoring::percent(800, 1000));
        $this->assertSame(33.3, Scoring::percent(1, 3));
    }

    public function test_final_score_policies(): void
    {
        $attempts = [['attemptNo' => 1, 'score' => 600], ['attemptNo' => 2, 'score' => 300]];
        $this->assertSame(600, Scoring::finalScore('BEST', $attempts));
        $this->assertSame(300, Scoring::finalScore('LAST', $attempts));
        $this->assertSame(450, Scoring::finalScore('AVERAGE', $attempts));
    }

    public function test_question_shape_rules(): void
    {
        $this->assertSame(['options' => 'Mark the correct answer'], Scoring::questionShapeErrors(['type' => 'MCQ', 'options' => [['text' => 'a'], ['text' => 'b']]]));
        $this->assertSame(['stem' => 'Mark each gap in the question with {{1}}, {{2}} and so on'], Scoring::questionShapeErrors(['type' => 'FILL_BLANK', 'stem' => 'No gaps', 'options' => []]));
        $this->assertSame(['options' => 'Give an accepted answer for gap 2'], Scoring::questionShapeErrors(['type' => 'FILL_BLANK', 'stem' => '{{1}} and {{2}}', 'options' => [['text' => 'a', 'blankIndex' => 1]]]));
        $this->assertSame([], Scoring::questionShapeErrors(['type' => 'ESSAY', 'options' => []]));
        $this->assertFalse(Scoring::isHundredths(1.005));
    }

    public function test_fnv_matches_the_javascript_hash(): void
    {
        // Math.imul-based FNV-1a from attempt.service.ts, computed in Node: hash('abc') === 440920331
        $this->assertSame(440920331, Scoring::fnv('abc'));
    }
}
