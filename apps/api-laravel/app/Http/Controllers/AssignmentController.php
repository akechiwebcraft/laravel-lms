<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Validator;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Assignments: authoring, rubrics, learner submissions (text, link or files) and grading.
 * Port of the NestJS AssignmentController/AssignmentService.
 *
 * Marks are stored as integer hundredths (CLAUDE.md rule 8 in spirit: no floats at rest);
 * the API speaks decimal marks. With a rubric the total is the sum of the criteria — a marker
 * never types it.
 */
class AssignmentController extends Controller
{
    private const FILE_TYPES = [
        'application/pdf' => 'DOCUMENT', 'application/msword' => 'DOCUMENT',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document' => 'DOCUMENT',
        'application/vnd.ms-excel' => 'DOCUMENT',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' => 'DOCUMENT',
        'text/plain' => 'DOCUMENT', 'text/csv' => 'DOCUMENT', 'application/zip' => 'DOCUMENT',
        'image/png' => 'IMAGE', 'image/jpeg' => 'IMAGE', 'image/webp' => 'IMAGE', 'image/gif' => 'IMAGE',
    ];

    private const MAX_FILE_BYTES = 20 * 1024 * 1024;

    // ---- authoring ----------------------------------------------------------------------

    public function index(Request $request): JsonResponse
    {
        $q = $request->validate([
            'courseId' => ['nullable', 'uuid'],
            'status' => ['nullable', 'in:DRAFT,PUBLISHED,CLOSED'],
            'q' => ['nullable', 'string', 'max:160'],
            'page' => ['nullable', 'integer', 'min:1'],
            'pageSize' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);
        $page = (int) ($q['page'] ?? 1);
        $pageSize = (int) ($q['pageSize'] ?? 20);
        $query = $this->scoped($request, 'assignments')
            ->when($q['courseId'] ?? null, fn ($w, $v) => $w->where('course_id', $v))
            ->when($q['status'] ?? null, fn ($w, $v) => $w->where('status', $v))
            ->when($q['q'] ?? null, fn ($w, $v) => $w->where('title', 'like', '%'.addcslashes($v, '%_\\').'%'));
        $total = (clone $query)->count();
        $rows = $query->orderByDesc('updated_at')->offset(($page - 1) * $pageSize)->limit($pageSize)->get();

        return response()->json([
            'items' => $rows->map(fn ($a) => $this->present($request, $a))->all(),
            'page' => $page, 'pageSize' => $pageSize, 'total' => $total,
        ]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        return response()->json($this->present($request, $this->load($request, $id)));
    }

    public function store(Request $request): JsonResponse
    {
        $dto = $this->validated($request, creating: true);
        $this->findOr404($request, 'courses', $dto['courseId'], 'Course not found');
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('assignments')->insert([
            'id' => $id,
            'tenant_id' => $this->auth($request)->tenantId,
            'course_id' => $dto['courseId'],
            'title' => $dto['title'],
            'description' => $dto['description'] ?? null,
            'type' => $dto['type'] ?? 'ASSIGNMENT',
            'status' => 'DRAFT',
            'submission_kind' => $dto['submissionKind'] ?? 'TEXT',
            'max_marks' => self::toHundredths($dto['maxMarks'] ?? 10),
            'due_at' => isset($dto['dueAt']) ? CarbonImmutable::parse($dto['dueAt'])->utc() : null,
            'late_policy' => $dto['latePolicy'] ?? 'BLOCKED',
            'late_penalty_percent_per_day' => $dto['latePenaltyPercentPerDay'] ?? 10,
            'allow_resubmission' => $dto['allowResubmission'] ?? true,
            'created_by' => $this->auth($request)->userId,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        return response()->json($this->present($request, $this->load($request, $id)), 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $this->load($request, $id);
        $dto = $this->validated($request, creating: false);
        if (array_key_exists('maxMarks', $dto) && $this->hasMarkedWork($request, $id)) {
            throw ApiProblem::badRequest('This assignment has graded work, so what it is out of can no longer change — it would rewrite marks already given');
        }
        $map = [
            'title' => 'title', 'description' => 'description', 'type' => 'type', 'submissionKind' => 'submission_kind',
            'latePolicy' => 'late_policy', 'latePenaltyPercentPerDay' => 'late_penalty_percent_per_day', 'allowResubmission' => 'allow_resubmission',
        ];
        $values = [];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $dto)) {
                $values[$column] = $dto[$key];
            }
        }
        if (array_key_exists('maxMarks', $dto)) {
            $values['max_marks'] = self::toHundredths($dto['maxMarks']);
        }
        if (array_key_exists('dueAt', $dto)) {
            $values['due_at'] = $dto['dueAt'] ? CarbonImmutable::parse($dto['dueAt'])->utc() : null;
        }
        $this->scoped($request, 'assignments')->where('id', $id)->update($values + ['updated_at' => CarbonImmutable::now()]);

        return response()->json($this->present($request, $this->load($request, $id)));
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $this->load($request, $id);
        $this->scoped($request, 'assignments')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->json(null);
    }

    public function publish(Request $request, string $id): JsonResponse
    {
        if ($this->load($request, $id)->status !== 'DRAFT') {
            throw ApiProblem::badRequest('Only a draft assignment can be published');
        }
        $now = CarbonImmutable::now();
        $this->scoped($request, 'assignments')->where('id', $id)->update(['status' => 'PUBLISHED', 'published_at' => $now, 'updated_at' => $now]);

        return response()->json($this->present($request, $this->load($request, $id)));
    }

    public function close(Request $request, string $id): JsonResponse
    {
        if ($this->load($request, $id)->status !== 'PUBLISHED') {
            throw ApiProblem::badRequest('Only a published assignment can be closed');
        }
        $this->scoped($request, 'assignments')->where('id', $id)->update(['status' => 'CLOSED', 'updated_at' => CarbonImmutable::now()]);

        return response()->json($this->present($request, $this->load($request, $id)));
    }

    public function setRubric(Request $request, string $id): JsonResponse
    {
        $this->load($request, $id);
        $dto = $request->validate([
            'criteria' => ['present', 'array', 'max:30'],
            'criteria.*.title' => ['required', 'string', 'min:1', 'max:200'],
            'criteria.*.description' => ['nullable', 'string', 'max:2000'],
            'criteria.*.maxMarks' => ['required', 'numeric', 'min:0.01', 'max:1000'],
            'criteria.*.levels' => ['sometimes', 'array', 'max:10'],
            'criteria.*.levels.*.label' => ['required', 'string', 'min:1', 'max:80'],
            'criteria.*.levels.*.description' => ['nullable', 'string', 'max:1000'],
            'criteria.*.levels.*.marks' => ['required', 'numeric', 'min:0', 'max:1000'],
        ]);
        if ($this->hasMarkedWork($request, $id)) {
            throw ApiProblem::badRequest('This assignment has graded work, so its rubric can no longer change — it would delete the marks given against it');
        }
        foreach ($dto['criteria'] as $criterion) {
            foreach ($criterion['levels'] ?? [] as $level) {
                if (self::toHundredths($level['marks']) > self::toHundredths($criterion['maxMarks'])) {
                    throw ApiProblem::badRequest("“{$level['label']}” awards more than “{$criterion['title']}” is worth");
                }
            }
        }

        DB::transaction(function () use ($request, $id, $dto) {
            $tenantId = $this->auth($request)->tenantId;
            $old = $this->scoped($request, 'rubric_criteria', false)->where('assignment_id', $id)->pluck('id');
            DB::table('submission_criterion_marks')->where('tenant_id', $tenantId)->whereIn('criterion_id', $old)->delete();
            DB::table('rubric_levels')->where('tenant_id', $tenantId)->whereIn('criterion_id', $old)->delete();
            DB::table('rubric_criteria')->where('tenant_id', $tenantId)->whereIn('id', $old)->delete();
            $total = 0;
            foreach ($dto['criteria'] as $position => $criterion) {
                $criterionId = (string) Str::uuid();
                $max = self::toHundredths($criterion['maxMarks']);
                $total += $max;
                DB::table('rubric_criteria')->insert([
                    'id' => $criterionId, 'tenant_id' => $tenantId, 'assignment_id' => $id, 'title' => $criterion['title'],
                    'description' => $criterion['description'] ?? null, 'max_marks' => $max, 'position' => $position,
                    'created_at' => CarbonImmutable::now(),
                ]);
                foreach ($criterion['levels'] ?? [] as $levelPosition => $level) {
                    DB::table('rubric_levels')->insert([
                        'id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'criterion_id' => $criterionId, 'label' => $level['label'],
                        'description' => $level['description'] ?? null, 'marks' => self::toHundredths($level['marks']), 'position' => $levelPosition,
                    ]);
                }
            }
            // Only when there is a rubric: an assignment with none keeps the total it was given.
            if ($dto['criteria']) {
                $this->scoped($request, 'assignments')->where('id', $id)->update(['max_marks' => $total, 'updated_at' => CarbonImmutable::now()]);
            }
        });

        return response()->json($this->present($request, $this->load($request, $id)));
    }

    // ---- marking ------------------------------------------------------------------------

    public function submissions(Request $request, string $id): JsonResponse
    {
        $assignment = $this->load($request, $id);
        $rows = $this->scoped($request, 'submissions', false)->where('assignment_id', $id)->orderByDesc('submitted_at')->get();

        return response()->json([
            'assignmentId' => $id,
            'assignmentTitle' => $assignment->title,
            'maxMarks' => self::toMarks($assignment->max_marks),
            'items' => $rows->map(fn ($s) => $this->presentSubmission($request, $s, $assignment))->all(),
        ]);
    }

    public function grade(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate([
            'awarded' => ['sometimes', 'numeric', 'min:0', 'max:1000'],
            'criteria' => ['sometimes', 'array', 'max:30'],
            'criteria.*.criterionId' => ['required', 'uuid'],
            'criteria.*.awarded' => ['required', 'numeric', 'min:0', 'max:1000'],
            'criteria.*.comment' => ['nullable', 'string', 'max:2000'],
            'feedback' => ['nullable', 'string', 'max:10000'],
            'returnForRevision' => ['sometimes', 'boolean'],
        ]);
        $submission = $this->scoped($request, 'submissions', false)->where('id', $id)->first();
        if (! $submission) {
            throw ApiProblem::notFound('Submission not found');
        }
        $assignment = $this->load($request, $submission->assignment_id);
        $criteria = $this->scoped($request, 'rubric_criteria', false)->where('assignment_id', $assignment->id)->orderBy('position')->get();

        DB::transaction(function () use ($request, $dto, $submission, $assignment, $criteria) {
            if ($criteria->isEmpty()) {
                if (! array_key_exists('awarded', $dto)) {
                    throw ApiProblem::badRequest('A mark is required');
                }
                $awarded = self::toHundredths($dto['awarded']);
                if ($awarded > (int) $assignment->max_marks) {
                    throw ApiProblem::badRequest('A mark cannot exceed the '.self::toMarks($assignment->max_marks).' this assignment is out of');
                }
            } else {
                $awarded = $this->markAgainstRubric($request, $submission->id, $criteria, $dto);
            }
            $now = CarbonImmutable::now();
            $this->scoped($request, 'submissions', false)->where('id', $submission->id)->update([
                'awarded' => $awarded,
                'feedback' => $dto['feedback'] ?? null,
                'status' => ($dto['returnForRevision'] ?? false) ? 'RETURNED' : 'GRADED',
                'graded_at' => $now,
                'graded_by' => $this->auth($request)->userId,
                'updated_at' => $now,
            ]);
        });

        $fresh = $this->scoped($request, 'submissions', false)->where('id', $id)->first();

        return response()->json($this->presentSubmission($request, $fresh, $assignment));
    }

    private function markAgainstRubric(Request $request, string $submissionId, $criteria, array $dto): int
    {
        if (array_key_exists('awarded', $dto)) {
            throw ApiProblem::badRequest('This assignment is marked against a rubric, so the total comes from the criteria rather than being typed');
        }
        $given = collect($dto['criteria'] ?? [])->keyBy('criterionId');
        $missing = $criteria->reject(fn ($c) => $given->has($c->id))->pluck('title');
        if ($missing->isNotEmpty()) {
            throw ApiProblem::badRequest('Every criterion must be marked. Missing: '.$missing->join(', '));
        }
        if ($given->keys()->diff($criteria->pluck('id'))->isNotEmpty()) {
            throw ApiProblem::badRequest('That criterion is not on this assignment’s rubric');
        }
        $tenantId = $this->auth($request)->tenantId;
        $total = 0;
        $rows = [];
        foreach ($criteria as $criterion) {
            $mark = $given[$criterion->id];
            $awarded = self::toHundredths($mark['awarded']);
            if ($awarded > (int) $criterion->max_marks) {
                throw ApiProblem::badRequest("“{$criterion->title}” is out of ".self::toMarks($criterion->max_marks));
            }
            $total += $awarded;
            $rows[] = ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'submission_id' => $submissionId, 'criterion_id' => $criterion->id, 'awarded' => $awarded, 'comment' => $mark['comment'] ?? null];
        }
        DB::table('submission_criterion_marks')->where('tenant_id', $tenantId)->where('submission_id', $submissionId)->delete();
        DB::table('submission_criterion_marks')->insert($rows);

        return $total;
    }

    public function submissionFile(Request $request, string $id, string $fileId): BinaryFileResponse
    {
        $file = $this->attachment($request, $fileId);
        if ($file->entity_id !== $id) {
            throw ApiProblem::notFound('File not found');
        }

        return $this->streamFile($file);
    }

    // ---- learner ------------------------------------------------------------------------

    public function learnerIndex(Request $request): JsonResponse
    {
        $userId = $this->auth($request)->userId;
        $courseIds = $this->scoped($request, 'enrollments')->where('user_id', $userId)->whereIn('status', ['ACTIVE', 'COMPLETED'])->pluck('course_id');
        $rows = $this->scoped($request, 'assignments')->whereIn('course_id', $courseIds)->whereIn('status', ['PUBLISHED', 'CLOSED'])
            ->orderByRaw('due_at IS NULL, due_at')->orderBy('title')->get();

        return response()->json(['items' => $rows->map(function ($a) use ($request, $userId) {
            $mine = $this->scoped($request, 'submissions', false)->where('assignment_id', $a->id)->where('user_id', $userId)->first();
            $blocked = self::blocker($a, $mine, CarbonImmutable::now());

            return $this->present($request, $a, $mine ? [$mine] : []) + [
                'mySubmission' => $mine ? $this->presentSubmission($request, $mine, $a) : null,
                'canSubmit' => $blocked === null,
                'blockedReason' => $blocked,
            ];
        })->all()]);
    }

    public function submit(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['text' => ['nullable', 'string', 'max:50000'], 'url' => ['nullable', 'url', 'max:2000']]);
        $assignment = $this->openForLearner($request, $id);
        $now = CarbonImmutable::now();
        $existing = $this->mine($request, $id);
        if ($blocked = self::blocker($assignment, $existing, $now)) {
            throw ApiProblem::forbidden($blocked);
        }
        match ($assignment->submission_kind) {
            'TEXT' => trim((string) ($dto['text'] ?? '')) === '' ? throw ApiProblem::badRequest('This assignment expects written work') : null,
            'URL' => empty($dto['url']) ? throw ApiProblem::badRequest('This assignment expects a link') : null,
            default => throw ApiProblem::badRequest('This assignment expects a file — upload your work instead'),
        };
        $submission = $this->saveSubmission($request, $assignment, $existing, $now, [
            'text' => $assignment->submission_kind === 'TEXT' ? $dto['text'] : null,
            'url' => $assignment->submission_kind === 'URL' ? $dto['url'] : null,
        ]);

        return response()->json($this->presentSubmission($request, $submission, $assignment), 201);
    }

    public function uploadFile(Request $request, string $id): JsonResponse
    {
        $assignment = $this->openForLearner($request, $id);
        if ($assignment->submission_kind !== 'FILE') {
            throw ApiProblem::badRequest('This assignment does not accept files');
        }
        $now = CarbonImmutable::now();
        $existing = $this->mine($request, $id);
        $addingToOpenWork = $existing && $existing->status === 'SUBMITTED' && $existing->awarded === null;
        if ($blocked = self::blocker($assignment, $addingToOpenWork ? null : $existing, $now)) {
            throw ApiProblem::forbidden($blocked);
        }
        $file = $request->file('file');
        if (! $file || ! $file->isValid()) {
            throw ApiProblem::badRequest('Attach a file to upload');
        }
        $type = $file->getMimeType() ?: $file->getClientMimeType();
        if (! isset(self::FILE_TYPES[$type])) {
            throw ApiProblem::badRequest("Files of type {$type} cannot be attached");
        }
        if ($file->getSize() > self::MAX_FILE_BYTES) {
            throw ApiProblem::badRequest('That file is larger than 20 MB');
        }
        // New work on a marked submission reopens it: the old mark no longer describes it.
        $submission = $addingToOpenWork ? $existing : $this->saveSubmission($request, $assignment, $existing, $now, ['text' => null, 'url' => null]);

        $tenantId = $this->auth($request)->tenantId;
        $name = preg_replace('/[^A-Za-z0-9._-]+/', '_', $file->getClientOriginalName()) ?: 'file';
        $key = $tenantId.'/attachments/'.Str::uuid().'-'.$name;
        Storage::disk('media')->putFileAs(dirname($key), $file, basename($key));
        DB::table('attachments')->insert([
            'id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'entity_type' => 'SUBMISSION', 'entity_id' => $submission->id,
            'filename' => $file->getClientOriginalName(), 'content_type' => $type, 'size_bytes' => $file->getSize(),
            'storage_key' => $key, 'uploaded_by' => $this->auth($request)->userId, 'created_at' => $now,
        ]);

        return response()->json($this->presentSubmission($request, $submission, $assignment), 201);
    }

    public function myFile(Request $request, string $fileId): BinaryFileResponse
    {
        $file = $this->attachment($request, $fileId);
        $this->ownSubmission($request, $file);

        return $this->streamFile($file);
    }

    public function removeMyFile(Request $request, string $fileId): JsonResponse
    {
        $file = $this->attachment($request, $fileId);
        if ($this->ownSubmission($request, $file)->status !== 'SUBMITTED') {
            throw ApiProblem::forbidden('This work has been marked, so its files can no longer be removed');
        }
        DB::table('attachments')->where('id', $fileId)->update(['deleted_at' => CarbonImmutable::now(), 'storage_key' => null]);
        if ($file->storage_key) {
            Storage::disk('media')->delete($file->storage_key);
        }

        return response()->json(null);
    }

    // ---- helpers ------------------------------------------------------------------------

    private function validated(Request $request, bool $creating): array
    {
        $req = $creating ? 'required' : 'sometimes';
        $validator = validator($request->all(), [
            'courseId' => $creating ? ['required', 'uuid'] : ['prohibited'],
            'title' => [$req, 'string', 'min:3', 'max:160'],
            'description' => ['sometimes', 'nullable', 'string', 'max:20000'],
            'type' => ['sometimes', 'in:ASSIGNMENT,PROJECT,LAB,CASE_STUDY,HOMEWORK'],
            'submissionKind' => ['sometimes', 'in:TEXT,URL,FILE'],
            'maxMarks' => ['sometimes', 'numeric', 'min:0.01', 'max:1000'],
            'dueAt' => ['sometimes', 'nullable', 'date'],
            'latePolicy' => ['sometimes', 'in:BLOCKED,PENALISED,ALLOWED'],
            'latePenaltyPercentPerDay' => ['sometimes', 'integer', 'min:0', 'max:100'],
            'allowResubmission' => ['sometimes', 'boolean'],
        ], ['title.min' => 'Give the assignment a title of at least 3 characters', 'title.required' => 'Give the assignment a title of at least 3 characters']);
        if ($creating) {
            $validator->after(function (Validator $v) use ($request) {
                if (($request->input('latePolicy') ?? 'BLOCKED') !== 'ALLOWED' && ! $request->input('dueAt')) {
                    $v->errors()->add('dueAt', 'A due date is needed before late submissions can be blocked or penalised');
                }
            });
        }

        return $validator->validate();
    }

    private function load(Request $request, string $id): object
    {
        $row = $this->scoped($request, 'assignments')->leftJoin('courses as c', 'c.id', '=', 'assignments.course_id')
            ->where('assignments.id', $id)->first(['assignments.*', 'c.title as course_title']);
        if (! $row) {
            throw ApiProblem::notFound('Assignment not found');
        }

        return $row;
    }

    private function hasMarkedWork(Request $request, string $id): bool
    {
        return $this->scoped($request, 'submissions', false)->where('assignment_id', $id)->where('status', '!=', 'SUBMITTED')->exists();
    }

    private function openForLearner(Request $request, string $id): object
    {
        $assignment = $this->scoped($request, 'assignments')->where('id', $id)->first();
        if (! $assignment || $assignment->status === 'DRAFT') {
            throw ApiProblem::notFound('Assignment not found');
        }
        $enrolled = $this->scoped($request, 'enrollments')->where('course_id', $assignment->course_id)
            ->where('user_id', $this->auth($request)->userId)->whereIn('status', ['ACTIVE', 'COMPLETED'])->exists();
        if (! $enrolled) {
            throw ApiProblem::forbidden('You are not enrolled in the course this assignment belongs to');
        }

        return $assignment;
    }

    private function mine(Request $request, string $assignmentId): ?object
    {
        return $this->scoped($request, 'submissions', false)->where('assignment_id', $assignmentId)->where('user_id', $this->auth($request)->userId)->first();
    }

    /** One submission per learner per assignment: a resubmission replaces it and clears any mark. */
    private function saveSubmission(Request $request, object $assignment, ?object $existing, CarbonImmutable $now, array $content): object
    {
        $values = $content + [
            'status' => 'SUBMITTED', 'submitted_at' => $now, 'days_late' => self::daysLate($assignment->due_at, $now),
            'awarded' => null, 'feedback' => null, 'graded_at' => null, 'graded_by' => null, 'updated_at' => $now,
        ];
        if ($existing) {
            $this->scoped($request, 'submissions', false)->where('id', $existing->id)->update($values);
            DB::table('submission_criterion_marks')->where('submission_id', $existing->id)->delete();
            $id = $existing->id;
        } else {
            $id = (string) Str::uuid();
            DB::table('submissions')->insert($values + [
                'id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'assignment_id' => $assignment->id,
                'user_id' => $this->auth($request)->userId, 'created_at' => $now,
            ]);
        }

        return $this->scoped($request, 'submissions', false)->where('id', $id)->first();
    }

    private function attachment(Request $request, string $fileId): object
    {
        $file = $this->scoped($request, 'attachments')->where('id', $fileId)->where('entity_type', 'SUBMISSION')->first();
        if (! $file) {
            throw ApiProblem::notFound('File not found');
        }

        return $file;
    }

    private function ownSubmission(Request $request, object $file): object
    {
        $owner = $this->scoped($request, 'submissions', false)->where('id', $file->entity_id)->first();
        if (! $owner || $owner->user_id !== $this->auth($request)->userId) {
            throw ApiProblem::notFound('File not found');
        }

        return $owner;
    }

    private function streamFile(object $file): BinaryFileResponse
    {
        if (! $file->storage_key || ! Storage::disk('media')->exists($file->storage_key)) {
            throw ApiProblem::notFound('File not found');
        }

        return response()->file(Storage::disk('media')->path($file->storage_key), [
            'Content-Type' => $file->content_type,
            'Content-Disposition' => 'attachment; filename="'.addcslashes($file->filename, '"\\').'"',
        ]);
    }

    /** packages/contracts submissionBlocker */
    private static function blocker(object $assignment, ?object $existing, CarbonImmutable $now): ?string
    {
        if ($assignment->status !== 'PUBLISHED') {
            return 'This assignment is not open';
        }
        if ($existing) {
            if ($existing->status === 'GRADED') {
                return 'Your submission has been graded';
            }
            if ($existing->status === 'SUBMITTED' && ! $assignment->allow_resubmission) {
                return 'You have already submitted, and this assignment does not allow another attempt';
            }
        }
        if ($assignment->due_at && $now->greaterThan(CarbonImmutable::parse($assignment->due_at, 'UTC')) && $assignment->late_policy === 'BLOCKED') {
            return 'The deadline has passed';
        }

        return null;
    }

    private static function daysLate(?string $dueAt, CarbonImmutable $at): int
    {
        if (! $dueAt) {
            return 0;
        }
        $seconds = $at->getTimestamp() - CarbonImmutable::parse($dueAt, 'UTC')->getTimestamp();

        return $seconds <= 0 ? 0 : (int) ceil($seconds / 86400);
    }

    private static function toHundredths(float|int|string $marks): int
    {
        return (int) round(((float) $marks) * 100);
    }

    private static function toMarks(int|string|null $hundredths): ?float
    {
        return $hundredths === null ? null : ((int) $hundredths) / 100;
    }

    /** @param list<object>|null $submissions restrict the counts to these (the learner's own) */
    private function present(Request $request, object $a, ?array $submissions = null): array
    {
        $subs = $submissions ?? $this->scoped($request, 'submissions', false)->where('assignment_id', $a->id)->get(['status'])->all();
        $criteria = $this->scoped($request, 'rubric_criteria', false)->where('assignment_id', $a->id)->orderBy('position')->get();
        $levels = DB::table('rubric_levels')->whereIn('criterion_id', $criteria->pluck('id'))->orderBy('position')->get()->groupBy('criterion_id');
        $courseTitle = property_exists($a, 'course_title') ? $a->course_title : DB::table('courses')->where('id', $a->course_id)->value('title');

        return [
            'id' => $a->id,
            'courseId' => $a->course_id,
            'courseTitle' => $courseTitle,
            'title' => $a->title,
            'description' => $a->description,
            'type' => $a->type,
            'status' => $a->status,
            'submissionKind' => $a->submission_kind,
            'maxMarks' => self::toMarks($a->max_marks),
            'dueAt' => Iso::from($a->due_at),
            'latePolicy' => $a->late_policy,
            'latePenaltyPercentPerDay' => (int) $a->late_penalty_percent_per_day,
            'allowResubmission' => (bool) $a->allow_resubmission,
            'publishedAt' => Iso::from($a->published_at),
            'submissionCount' => count($subs),
            'gradedCount' => count(array_filter($subs, fn ($s) => $s->status !== 'SUBMITTED')),
            'rubric' => $criteria->map(fn ($c) => [
                'id' => $c->id,
                'title' => $c->title,
                'description' => $c->description,
                'maxMarks' => self::toMarks($c->max_marks),
                'position' => (int) $c->position,
                'levels' => ($levels[$c->id] ?? collect())->map(fn ($l) => [
                    'id' => $l->id, 'label' => $l->label, 'description' => $l->description, 'marks' => self::toMarks($l->marks), 'position' => (int) $l->position,
                ])->values()->all(),
            ])->all(),
            'createdAt' => Iso::from($a->created_at),
            'updatedAt' => Iso::from($a->updated_at),
        ];
    }

    private function presentSubmission(Request $request, object $s, object $assignment): array
    {
        $late = (int) $s->days_late;
        $penalty = $assignment->late_policy === 'PENALISED' && $late > 0 ? min(100, (int) $assignment->late_penalty_percent_per_day * $late) : 0;
        $awarded = $s->awarded === null ? null : (int) $s->awarded;

        return [
            'id' => $s->id,
            'assignmentId' => $s->assignment_id,
            'learnerRef' => '#'.substr($s->user_id, 0, 8),
            'status' => $s->status,
            'text' => $s->text,
            'url' => $s->url,
            'submittedAt' => Iso::from($s->submitted_at),
            'late' => $late > 0,
            'daysLate' => $late,
            'awarded' => self::toMarks($awarded),
            'finalMarks' => $awarded === null ? null : self::toMarks($penalty > 0 ? max(0, (int) round($awarded * (1 - $penalty / 100))) : $awarded),
            'penaltyPercent' => $penalty,
            'feedback' => $s->feedback,
            'gradedAt' => Iso::from($s->graded_at),
            'criterionMarks' => DB::table('submission_criterion_marks')->where('submission_id', $s->id)->get()->map(fn ($m) => [
                'criterionId' => $m->criterion_id, 'awarded' => self::toMarks($m->awarded), 'comment' => $m->comment,
            ])->all(),
            'files' => $this->scoped($request, 'attachments')->where('entity_type', 'SUBMISSION')->where('entity_id', $s->id)->orderBy('created_at')->get()
                ->map(fn ($f) => [
                    'id' => $f->id, 'entityType' => $f->entity_type, 'entityId' => $f->entity_id, 'filename' => $f->filename,
                    'contentType' => $f->content_type, 'kind' => self::FILE_TYPES[$f->content_type] ?? 'DOCUMENT',
                    'sizeBytes' => (int) $f->size_bytes, 'caption' => $f->caption, 'uploadedAt' => Iso::from($f->created_at),
                ])->all(),
        ];
    }
}
