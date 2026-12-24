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

/** Question banks and their questions. Port of the NestJS QuestionController/QuestionService. */
class QuestionBankController extends Controller
{
    private const TYPES = 'MCQ,MSQ,TRUE_FALSE,NUMERIC,SHORT_ANSWER,ORDERING,MATCH,FILL_BLANK,ESSAY';

    // ---- banks --------------------------------------------------------------------------

    public function index(Request $request): JsonResponse
    {
        $banks = $this->scoped($request, 'question_banks')->orderBy('name')->get();
        $counts = $this->scoped($request, 'questions')->whereIn('bank_id', $banks->pluck('id'))
            ->groupBy('bank_id')->select('bank_id', DB::raw('count(*) as n'))->pluck('n', 'bank_id');

        return response()->json($banks->map(fn ($b) => $this->presentBank($b, (int) ($counts[$b->id] ?? 0)))->all());
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $bank = $this->bank($request, $id);

        return response()->json($this->presentBank($bank, $this->scoped($request, 'questions')->where('bank_id', $id)->count()));
    }

    public function store(Request $request): JsonResponse
    {
        $dto = $request->validate($this->bankRules(true), ['name.min' => 'Give the bank a name of at least 2 characters', 'name.required' => 'Give the bank a name of at least 2 characters']);
        $this->assertNameFree($request, $dto['name']);
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('question_banks')->insert([
            'id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'name' => $dto['name'],
            'description' => $dto['description'] ?? null, 'created_by' => $this->auth($request)->userId,
            'created_at' => $now, 'updated_at' => $now,
        ]);

        return response()->json($this->presentBank($this->bank($request, $id), 0), 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $this->bank($request, $id);
        $dto = $request->validate($this->bankRules(false));
        if (array_key_exists('name', $dto)) {
            $this->assertNameFree($request, $dto['name'], $id);
        }
        $this->scoped($request, 'question_banks')->where('id', $id)->update($dto + ['updated_at' => CarbonImmutable::now()]);

        return $this->show($request, $id);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $this->bank($request, $id);
        $this->scoped($request, 'question_banks')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->json(null);
    }

    // ---- questions ----------------------------------------------------------------------

    public function questions(Request $request, string $bankId): JsonResponse
    {
        $this->bank($request, $bankId);
        $q = $request->validate([
            'type' => ['nullable', 'in:'.self::TYPES],
            'difficulty' => ['nullable', 'in:EASY,MEDIUM,HARD'],
            'tag' => ['nullable', 'string', 'max:40'],
            'q' => ['nullable', 'string', 'max:160'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);
        $page = (int) ($q['page'] ?? 1);
        $pageSize = (int) ($q['pageSize'] ?? 20);
        $query = $this->scoped($request, 'questions')->where('bank_id', $bankId)
            ->when($q['type'] ?? null, fn ($w, $v) => $w->where('type', $v))
            ->when($q['difficulty'] ?? null, fn ($w, $v) => $w->where('difficulty', $v))
            ->when($q['tag'] ?? null, fn ($w, $v) => $w->whereJsonContains('tags', $v))
            ->when($q['q'] ?? null, fn ($w, $v) => $w->where('stem', 'like', '%'.addcslashes($v, '%_\\').'%'));
        $total = (clone $query)->count();
        $rows = $query->orderByDesc('created_at')->offset(($page - 1) * $pageSize)->limit($pageSize)->get();

        return response()->json(['items' => self::presentQuestions($rows), 'page' => $page, 'pageSize' => $pageSize, 'total' => $total]);
    }

    public function showQuestion(Request $request, string $id): JsonResponse
    {
        return response()->json(self::presentQuestions(collect([$this->question($request, $id)]))[0]);
    }

    public function storeQuestion(Request $request, string $bankId): JsonResponse
    {
        $this->bank($request, $bankId);
        $dto = $this->validatedQuestion($request);
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::transaction(function () use ($request, $bankId, $dto, $id, $now) {
            DB::table('questions')->insert($this->scalars($dto) + [
                'id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'bank_id' => $bankId, 'version' => 1,
                'created_by' => $this->auth($request)->userId, 'created_at' => $now, 'updated_at' => $now,
            ]);
            $this->writeOptions($request, $id, $dto['options']);
        });

        return response()->json(self::presentQuestions(collect([$this->question($request, $id)]))[0], 201);
    }

    public function updateQuestion(Request $request, string $id): JsonResponse
    {
        $this->question($request, $id);
        $dto = $this->validatedQuestion($request);
        DB::transaction(function () use ($request, $id, $dto) {
            $this->scoped($request, 'questions')->where('id', $id)->update($this->scalars($dto) + [
                'version' => DB::raw('version + 1'), 'updated_at' => CarbonImmutable::now(),
            ]);
            DB::table('question_options')->where('tenant_id', $this->auth($request)->tenantId)->where('question_id', $id)->delete();
            $this->writeOptions($request, $id, $dto['options']);
        });

        return $this->showQuestion($request, $id);
    }

    public function destroyQuestion(Request $request, string $id): JsonResponse
    {
        $this->question($request, $id);
        DB::transaction(function () use ($request, $id) {
            AssessmentController::detachQuestionFromDrafts($request, $id);
            $this->scoped($request, 'questions')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);
        });

        return response()->json(null);
    }

    // ---- helpers ------------------------------------------------------------------------

    private function bankRules(bool $creating): array
    {
        return [
            'name' => [$creating ? 'required' : 'sometimes', 'string', 'min:2', 'max:120'],
            'description' => ['sometimes', 'nullable', 'string', 'max:500'],
        ];
    }

    private function assertNameFree(Request $request, string $name, ?string $exceptId = null): void
    {
        $taken = $this->scoped($request, 'question_banks')->whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
            ->when($exceptId, fn ($q, $id) => $q->where('id', '!=', $id))->exists();
        if ($taken) {
            throw ApiProblem::conflict('A question bank with that name already exists');
        }
    }

    private function bank(Request $request, string $id): object
    {
        return $this->findOr404($request, 'question_banks', $id, 'Question bank not found');
    }

    private function question(Request $request, string $id): object
    {
        return $this->findOr404($request, 'questions', $id, 'Question not found');
    }

    private function validatedQuestion(Request $request): array
    {
        $marks = Scoring::marksRule();
        $dto = $request->validate([
            'type' => ['required', 'in:'.self::TYPES],
            'stem' => ['required', 'string', 'min:3', 'max:10000'],
            'marks' => ['sometimes', 'numeric', 'min:0', 'max:1000', $marks],
            'negativeMarks' => ['sometimes', 'numeric', 'min:0', 'max:1000', $marks],
            'difficulty' => ['sometimes', 'in:EASY,MEDIUM,HARD'],
            'tags' => ['sometimes', 'array', 'max:20'],
            'tags.*' => ['string', 'min:1', 'max:40'],
            'solution' => ['sometimes', 'nullable', 'string', 'max:10000'],
            'hint' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'options' => ['sometimes', 'array', 'max:10'],
            'options.*.text' => ['required', 'string', 'min:1', 'max:2000'],
            'options.*.isCorrect' => ['sometimes', 'boolean'],
            'options.*.feedback' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'options.*.matchText' => ['sometimes', 'nullable', 'string', 'min:1', 'max:2000'],
            'options.*.blankIndex' => ['sometimes', 'nullable', 'integer', 'min:1', 'max:10'],
            'numericAnswer' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:1000', $marks],
            'numericTolerance' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:1000', $marks],
            'acceptedAnswers' => ['sometimes', 'array', 'max:20'],
            'acceptedAnswers.*' => ['string', 'min:1', 'max:500'],
        ], ['stem.min' => 'Write the question', 'stem.required' => 'Write the question', 'options.*.text.required' => 'An option cannot be empty']);
        $dto += ['marks' => 1, 'negativeMarks' => 0, 'difficulty' => 'MEDIUM', 'tags' => [], 'options' => [], 'acceptedAnswers' => []];
        $dto['options'] = array_map(fn ($o) => $o + ['isCorrect' => false], $dto['options']);
        if ($errors = Scoring::questionShapeErrors($dto)) {
            throw ValidationException::withMessages($errors);
        }

        return $dto;
    }

    private function scalars(array $dto): array
    {
        return [
            'type' => $dto['type'],
            'stem' => $dto['stem'],
            'marks' => Scoring::toHundredths($dto['marks']),
            'negative_marks' => Scoring::toHundredths($dto['negativeMarks']),
            'difficulty' => $dto['difficulty'],
            'tags' => json_encode(array_values($dto['tags'])),
            'solution' => $dto['solution'] ?? null,
            'hint' => $dto['hint'] ?? null,
            'numeric_answer' => isset($dto['numericAnswer']) ? Scoring::toHundredths($dto['numericAnswer']) : null,
            'numeric_tolerance' => isset($dto['numericTolerance']) ? Scoring::toHundredths($dto['numericTolerance']) : null,
            'accepted_answers' => json_encode(array_values($dto['acceptedAnswers'])),
        ];
    }

    /** A gap's accepted answers carry the gap number as their position; others their index. */
    private function writeOptions(Request $request, string $questionId, array $options): void
    {
        $rows = [];
        foreach ($options as $index => $o) {
            $rows[] = [
                'id' => (string) Str::uuid(), 'tenant_id' => $this->auth($request)->tenantId, 'question_id' => $questionId,
                'text' => $o['text'], 'is_correct' => (bool) $o['isCorrect'], 'feedback' => $o['feedback'] ?? null,
                'position' => $o['blankIndex'] ?? $index, 'match_text' => $o['matchText'] ?? null,
            ];
        }
        if ($rows) {
            DB::table('question_options')->insert($rows);
        }
    }

    private function presentBank(object $b, int $count): array
    {
        return [
            'id' => $b->id, 'name' => $b->name, 'description' => $b->description, 'questionCount' => $count,
            'createdAt' => Iso::from($b->created_at), 'updatedAt' => Iso::from($b->updated_at),
        ];
    }

    /** @return list<array<string, mixed>> */
    public static function presentQuestions($rows): array
    {
        $options = DB::table('question_options')->whereIn('question_id', $rows->pluck('id'))->orderBy('position')->get()->groupBy('question_id');

        return $rows->map(fn ($q) => [
            'id' => $q->id,
            'bankId' => $q->bank_id,
            'type' => $q->type,
            'stem' => $q->stem,
            'marks' => Scoring::toMarks($q->marks),
            'negativeMarks' => Scoring::toMarks($q->negative_marks),
            'difficulty' => $q->difficulty,
            'tags' => json_decode($q->tags ?? '[]', true) ?: [],
            'solution' => $q->solution,
            'hint' => $q->hint,
            'options' => ($options[$q->id] ?? collect())->map(fn ($o) => [
                'id' => $o->id, 'text' => $o->text, 'isCorrect' => (bool) $o->is_correct, 'feedback' => $o->feedback,
                'position' => (int) $o->position, 'matchText' => $o->match_text,
            ])->values()->all(),
            'numericAnswer' => Scoring::toMarks($q->numeric_answer),
            'numericTolerance' => Scoring::toMarks($q->numeric_tolerance),
            'acceptedAnswers' => json_decode($q->accepted_answers ?? '[]', true) ?: [],
            'createdAt' => Iso::from($q->created_at),
            'updatedAt' => Iso::from($q->updated_at),
        ])->values()->all();
    }
}
