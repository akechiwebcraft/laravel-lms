<?php

namespace App\Support;

/**
 * Assessment arithmetic — a port of packages/contracts/src/assess (question.schema.ts,
 * attempt.schema.ts, evaluation.schema.ts, integrity.schema.ts). Marks are integer hundredths
 * at rest; the API speaks decimal marks.
 */
final class Scoring
{
    public const AUTO_GRADED = ['MCQ', 'MSQ', 'TRUE_FALSE', 'NUMERIC', 'SHORT_ANSWER', 'ORDERING', 'MATCH', 'FILL_BLANK'];

    public const OPTION_TYPES = ['MCQ', 'MSQ', 'TRUE_FALSE'];

    public const SEQUENCE_TYPES = ['ORDERING', 'MATCH'];

    public const DISCRIMINATION_MIN_ATTEMPTS = 10;

    /** Throws if the value is finer than a hundredth. */
    public static function toHundredths(float|int|string $marks): int
    {
        $scaled = ((float) $marks) * 100;
        $rounded = (int) round($scaled);
        if (abs($scaled - $rounded) > 1e-6) {
            throw ApiProblem::badRequest('Marks cannot be finer than a hundredth of a mark');
        }

        return $rounded;
    }

    public static function isHundredths(mixed $value): bool
    {
        if (! is_numeric($value)) {
            return false;
        }
        $scaled = ((float) $value) * 100;

        return abs($scaled - round($scaled)) <= 1e-6;
    }

    public static function toMarks(int|string|float|null $hundredths): int|float|null
    {
        if ($hundredths === null) {
            return null;
        }
        $marks = round((float) $hundredths) / 100;

        return $marks == (int) $marks ? (int) $marks : $marks;
    }

    /** @return list<int> the gap numbers {{n}} used in a stem, ascending */
    public static function blanksInStem(string $stem): array
    {
        preg_match_all('/\{\{\s*(\d+)\s*\}\}/', $stem, $m);
        $found = array_values(array_unique(array_filter(array_map('intval', $m[1]), fn ($n) => $n > 0)));
        sort($found);

        return $found;
    }

    /**
     * The question-shape rules of createQuestionSchema's superRefine.
     *
     * @return array<string, string> field => message
     */
    public static function questionShapeErrors(array $q): array
    {
        $errors = [];
        $type = $q['type'];
        $options = $q['options'] ?? [];
        $correct = count(array_filter($options, fn ($o) => ! empty($o['isCorrect'])));
        $add = function (string $field, string $message) use (&$errors) {
            $errors[$field] ??= $message;
        };

        if (in_array($type, self::SEQUENCE_TYPES, true)) {
            if (count($options) < 2) {
                $add('options', $type === 'MATCH' ? 'Give at least two pairs' : 'Give at least two items to order');
            }
            if ($correct > 0) {
                $add('options', 'The order you enter these in is the answer — there is no correct option to tick');
            }
            if ($type === 'MATCH' && collect($options)->contains(fn ($o) => trim((string) ($o['matchText'] ?? '')) === '')) {
                $add('options', 'Every pair needs an item on both sides');
            }
            if ($type === 'ORDERING' && collect($options)->contains(fn ($o) => ! empty($o['matchText']))) {
                $add('options', 'An ordering question has one item per row, not a pair');
            }
        } elseif ($type === 'FILL_BLANK') {
            $blanks = self::blanksInStem($q['stem'] ?? '');
            if (! $blanks) {
                $add('stem', 'Mark each gap in the question with {{1}}, {{2}} and so on');
            } else {
                if (count($blanks) > 10) {
                    $add('stem', 'At most 10 gaps');
                }
                $answered = array_values(array_unique(array_filter(array_map(fn ($o) => (int) ($o['blankIndex'] ?? 0), $options))));
                if ($missing = array_diff($blanks, $answered)) {
                    $add('options', 'Give an accepted answer for gap '.implode(', ', $missing));
                }
                if ($unknown = array_diff($answered, $blanks)) {
                    $add('options', 'The question has no gap '.implode(', ', $unknown));
                }
            }
        } elseif (in_array($type, self::OPTION_TYPES, true)) {
            if ($type === 'TRUE_FALSE' && count($options) !== 2) {
                $add('options', 'A true/false question has exactly two options');
            } elseif ($type !== 'TRUE_FALSE' && count($options) < 2) {
                $add('options', 'Give at least two options');
            }
            if ($correct === 0) {
                $add('options', 'Mark the correct answer');
            }
            if ($type !== 'MSQ' && $correct > 1) {
                $add('options', 'Only one option can be correct — use a multiple-select question for more');
            }
        } elseif (count($options) > 0) {
            $add('options', 'This question type has no options');
        }

        $numeric = $q['numericAnswer'] ?? null;
        if ($type === 'NUMERIC' && $numeric === null) {
            $add('numericAnswer', 'Give the expected value');
        }
        if ($type !== 'NUMERIC' && $numeric !== null) {
            $add('numericAnswer', 'Only a numeric question has an expected value');
        }
        $accepted = $q['acceptedAnswers'] ?? [];
        if ($type === 'SHORT_ANSWER' && ! $accepted) {
            $add('acceptedAnswers', 'Give at least one accepted answer');
        }
        if ($type !== 'SHORT_ANSWER' && $accepted) {
            $add('acceptedAnswers', 'Only a short-answer question has accepted answers');
        }

        return $errors;
    }

    public static function isAnswered(array $selected, ?string $text, int|string|null $numeric, array $blanks = []): bool
    {
        return count($selected) > 0
            || ($text !== null && trim($text) !== '')
            || $numeric !== null
            || collect($blanks)->contains(fn ($b) => trim((string) $b) !== '');
    }

    /**
     * Port of scoreQuestion. All marks in hundredths. Returns null for a type a person must mark.
     *
     * @param  array{type: string, marks: int, negativeMarks: int, numericAnswer: ?int, numericTolerance: ?int, acceptedAnswers: list<string>, selectedOptionIds: list<string>, textAnswer: ?string, numericResponse: ?int, blankResponses: list<string>, options: list<array{id: string, isCorrect: bool, position: int, text: string}>}  $q
     */
    public static function scoreQuestion(array $q, bool $negativeMarking): ?int
    {
        if (! in_array($q['type'], self::AUTO_GRADED, true)) {
            return null;
        }
        if (! self::isAnswered($q['selectedOptionIds'], $q['textAnswer'], $q['numericResponse'], $q['blankResponses'])) {
            return 0;
        }
        $wrong = $negativeMarking ? -$q['negativeMarks'] : 0;
        $options = $q['options'];

        if (in_array($q['type'], self::SEQUENCE_TYPES, true)) {
            usort($options, fn ($a, $b) => $a['position'] <=> $b['position']);

            return array_column($options, 'id') === array_values($q['selectedOptionIds']) ? $q['marks'] : $wrong;
        }
        if ($q['type'] === 'FILL_BLANK') {
            $gaps = array_values(array_unique(array_column($options, 'position')));
            sort($gaps);
            foreach ($gaps as $i => $gap) {
                $given = mb_strtolower(trim((string) ($q['blankResponses'][$i] ?? '')));
                $ok = $given !== '' && collect($options)->contains(fn ($o) => $o['position'] === $gap && mb_strtolower(trim($o['text'])) === $given);
                if (! $ok) {
                    return $wrong;
                }
            }

            return $q['marks'];
        }
        if (in_array($q['type'], self::OPTION_TYPES, true)) {
            $correct = array_column(array_filter($options, fn ($o) => $o['isCorrect']), 'id');
            $chosen = array_values(array_unique($q['selectedOptionIds']));
            sort($correct);
            sort($chosen);

            return $correct === $chosen ? $q['marks'] : $wrong;
        }
        if ($q['type'] === 'NUMERIC') {
            if ($q['numericAnswer'] === null || $q['numericResponse'] === null) {
                return $wrong;
            }

            return abs($q['numericResponse'] - $q['numericAnswer']) <= ($q['numericTolerance'] ?? 0) ? $q['marks'] : $wrong;
        }
        $given = mb_strtolower(trim((string) $q['textAnswer']));
        foreach ($q['acceptedAnswers'] as $accepted) {
            if (mb_strtolower(trim($accepted)) === $given) {
                return $q['marks'];
            }
        }

        return $wrong;
    }

    /** @param list<?int> $awarded */
    public static function attemptScore(array $awarded): ?int
    {
        if (in_array(null, $awarded, true)) {
            return null;
        }

        return max(0, array_sum($awarded));
    }

    public static function percent(int $score, int $total): int|float|null
    {
        if ($total <= 0) {
            return null;
        }
        $p = round($score / $total * 1000) / 10;

        return $p == (int) $p ? (int) $p : $p;
    }

    /** @param list<array{attemptNo: int, score: ?int}> $attempts */
    public static function finalScore(string $policy, array $attempts): ?int
    {
        if (! $attempts || in_array(null, array_column($attempts, 'score'), true)) {
            return null;
        }
        $scores = array_column($attempts, 'score');

        return match ($policy) {
            'BEST' => max($scores),
            'LAST' => collect($attempts)->sortByDesc('attemptNo')->first()['score'],
            default => (int) round(array_sum($scores) / count($scores)),
        };
    }

    /** @param list<?int> $awarded */
    public static function itemDifficulty(array $awarded, int $marks): ?float
    {
        $scored = array_values(array_filter($awarded, fn ($v) => $v !== null));
        if (! $scored || $marks <= 0) {
            return null;
        }

        return round(max(0, min(1, (array_sum($scored) / count($scored)) / $marks)) * 1000) / 1000;
    }

    /** @param list<array{total: int, awarded: ?int}> $rows */
    public static function itemDiscrimination(array $rows, int $marks): ?float
    {
        $usable = array_values(array_filter($rows, fn ($r) => $r['awarded'] !== null));
        if (count($usable) < self::DISCRIMINATION_MIN_ATTEMPTS || $marks <= 0) {
            return null;
        }
        usort($usable, fn ($a, $b) => $b['total'] <=> $a['total']);
        $size = max(1, (int) floor(count($usable) * 0.27));
        $mean = fn (array $group) => array_sum(array_map(fn ($r) => max(0, min($marks, $r['awarded'])), $group)) / (count($group) * $marks);

        return round(($mean(array_slice($usable, 0, $size)) - $mean(array_slice($usable, -$size))) * 1000) / 1000;
    }

    /** @return list<string> */
    public static function itemFlags(?float $difficulty, ?float $discrimination, int $attempted, array $options): array
    {
        $flags = [];
        if ($discrimination !== null && $discrimination < 0) {
            $flags[] = 'NEGATIVE_DISCRIMINATION';
        }
        if ($difficulty !== null && $difficulty < 0.2) {
            $flags[] = 'TOO_HARD';
        }
        if ($difficulty !== null && $difficulty > 0.95) {
            $flags[] = 'TOO_EASY';
        }
        if ($options && $attempted > 0) {
            $keyChosen = array_sum(array_map(fn ($o) => $o['chosen'], array_filter($options, fn ($o) => $o['isCorrect'])));
            $distractors = array_filter($options, fn ($o) => ! $o['isCorrect']);
            if (collect($distractors)->contains(fn ($o) => $o['chosen'] === 0)) {
                $flags[] = 'DEAD_DISTRACTOR';
            }
            if (collect($distractors)->contains(fn ($o) => $o['chosen'] > $keyChosen)) {
                $flags[] = 'POPULAR_DISTRACTOR';
            }
        }

        return $flags;
    }

    /** FNV-1a, as attempt.service.ts hashes a seed for the stable shuffle of ordering/match items. */
    public static function fnv(string $value): int
    {
        $h = 0x811C9DC5;
        $len = strlen($value);
        // JS iterates UTF-16 code units; the ids hashed here are ASCII, so bytes match.
        for ($i = 0; $i < $len; $i++) {
            $h ^= ord($value[$i]);
            $h = ($h * 0x01000193) & 0xFFFFFFFF;
        }

        return $h;
    }

    /** Laravel validation rule for a marks value: 0–1000 with at most two decimals. */
    public static function marksRule(): \Closure
    {
        return function (string $attribute, mixed $value, \Closure $fail) {
            if ($value !== null && ! self::isHundredths($value)) {
                $fail('Use at most two decimal places');
            }
        };
    }
}
