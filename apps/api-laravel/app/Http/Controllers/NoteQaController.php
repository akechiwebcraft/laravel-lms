<?php

namespace App\Http\Controllers;

use App\Services\Notifier;
use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Permission;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/** A learner's private lesson notes, and the lesson Q&A threads (port of learn/note + learn/qa). */
class NoteQaController extends Controller
{
    private const STAFF_INBOX_LIMIT = 200;

    // ---- notes --------------------------------------------------------------------------------

    public function notes(Request $request, string $lessonId): JsonResponse
    {
        [, $enrollment] = app(LearnController::class)->lessonWithEnrollment($request, $lessonId);

        return response()->json($this->scoped($request, 'lesson_notes')->where('enrollment_id', $enrollment->id)->where('lesson_id', $lessonId)
            ->orderByRaw('timestamp_seconds IS NULL')->orderBy('timestamp_seconds')->orderBy('created_at')->get()->map(fn ($n) => self::note($n))->all());
    }

    public function storeNote(Request $request, string $lessonId): JsonResponse
    {
        $dto = $this->noteBody($request, true);
        [, $enrollment] = app(LearnController::class)->lessonWithEnrollment($request, $lessonId);
        $id = (string) Str::uuid();
        DB::table('lesson_notes')->insert(['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'enrollment_id' => $enrollment->id,
            'lesson_id' => $lessonId, 'body' => $dto['body'], 'timestamp_seconds' => $dto['timestampSeconds'] ?? null, 'created_at' => now(), 'updated_at' => now()]);

        return response()->json(self::note(DB::table('lesson_notes')->where('id', $id)->first()), 201);
    }

    public function updateNote(Request $request, string $id): JsonResponse
    {
        $dto = $this->noteBody($request, false);
        if (! $dto) {
            throw ApiProblem::badRequest('Provide at least one field to change');
        }
        $this->ownNote($request, $id);
        $fields = [];
        if (array_key_exists('body', $dto)) {
            $fields['body'] = $dto['body'];
        }
        if (array_key_exists('timestampSeconds', $dto)) {
            $fields['timestamp_seconds'] = $dto['timestampSeconds'];
        }
        DB::table('lesson_notes')->where('id', $id)->update($fields + ['updated_at' => now()]);

        return response()->json(self::note(DB::table('lesson_notes')->where('id', $id)->first()));
    }

    public function destroyNote(Request $request, string $id): JsonResponse
    {
        $this->ownNote($request, $id);
        DB::table('lesson_notes')->where('id', $id)->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    public function exportNotes(Request $request, string $courseId)
    {
        $format = $request->query('format', 'csv');
        if (! in_array($format, ['csv', 'md'], true)) {
            throw ValidationException::withMessages(['format' => 'Choose csv or md']);
        }
        $course = $this->findOr404($request, 'courses', $courseId, 'Course not found');
        $enrollment = app(LearnController::class)->liveEnrollment($request, $courseId) ?? throw ApiProblem::forbidden('You are not enrolled in this course');
        $rows = DB::table('lesson_notes as n')->join('lessons as l', 'l.id', '=', 'n.lesson_id')->join('units as u', 'u.id', '=', 'l.unit_id')
            ->join('course_modules as m', 'm.id', '=', 'u.module_id')->where('n.tenant_id', $this->auth($request)->tenantId)
            ->where('n.enrollment_id', $enrollment->id)->whereNull('n.deleted_at')->where('m.course_id', $courseId)
            ->orderBy('m.position')->orderBy('u.position')->orderBy('l.position')->orderByRaw('n.timestamp_seconds IS NULL')
            ->orderBy('n.timestamp_seconds')->orderBy('n.created_at')->get(['n.*', 'l.title as lesson_title']);
        $body = $format === 'md' ? self::notesToMarkdown($rows, $course->title) : self::notesToCsv($rows);
        $slug = substr(trim(preg_replace('/[^a-z0-9]+/', '-', strtolower($course->title)), '-'), 0, 60) ?: 'course';

        return response($body, 200, ['Content-Type' => $format === 'md' ? 'text/markdown; charset=utf-8' : 'text/csv; charset=utf-8',
            'Content-Disposition' => "attachment; filename=\"{$slug}-notes.{$format}\""]);
    }

    // ---- Q&A ----------------------------------------------------------------------------------

    public function thread(Request $request, string $lessonId): JsonResponse
    {
        $access = $this->access($request, $lessonId);
        $userId = $this->auth($request)->userId;
        $questions = $this->scoped($request, 'lesson_questions')->where('lesson_id', $lessonId)->orderBy('created_at')->get();

        return response()->json(['viewerIsStaff' => $access['staff'], 'questions' => $this->questions($questions, $userId, $access['staff'])]);
    }

    public function inbox(Request $request): JsonResponse
    {
        $status = $request->query('status', 'open');
        if (! in_array($status, ['open', 'all'], true)) {
            throw ValidationException::withMessages(['status' => 'Choose open or all']);
        }
        $rows = DB::table('lesson_questions as q')->join('lessons as l', 'l.id', '=', 'q.lesson_id')->join('units as u', 'u.id', '=', 'l.unit_id')
            ->join('course_modules as m', 'm.id', '=', 'u.module_id')->join('courses as c', 'c.id', '=', 'm.course_id')
            ->where('q.tenant_id', $this->auth($request)->tenantId)->whereNull('q.deleted_at')
            ->when($status === 'open', fn ($w) => $w->whereNull('q.resolved_at'))
            // Prisma `resolvedAt asc nulls first`: open questions on top, newest first within each group.
            ->orderByRaw('q.resolved_at IS NOT NULL')->orderBy('q.resolved_at')->orderByDesc('q.created_at')->limit(self::STAFF_INBOX_LIMIT)
            ->get(['q.*', 'm.course_id', 'c.title as course_title', 'l.title as lesson_title']);
        $dtos = $this->questions($rows, $this->auth($request)->userId, true);

        return response()->json($rows->values()->map(fn ($r, $i) => $dtos[$i] + ['courseId' => $r->course_id, 'courseTitle' => $r->course_title, 'lessonTitle' => $r->lesson_title])->all());
    }

    public function ask(Request $request, string $lessonId): JsonResponse
    {
        $body = $this->body($request, 2000);
        $access = $this->access($request, $lessonId);
        if (! $access['enrollmentId']) {
            throw ApiProblem::forbidden('Only enrolled learners can ask a question');
        }
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::table('lesson_questions')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'lesson_id' => $lessonId, 'enrollment_id' => $access['enrollmentId'],
            'author_id' => $auth->userId, 'body' => $body, 'created_at' => now(), 'updated_at' => now()]);

        return response()->json($this->questions(DB::table('lesson_questions')->where('id', $id)->get(), $auth->userId, $access['staff'])[0], 201);
    }

    public function answer(Request $request, string $id): JsonResponse
    {
        $body = $this->body($request, 5000);
        $question = $this->findOr404($request, 'lesson_questions', $id, 'Question not found');
        $access = $this->access($request, $question->lesson_id);
        $auth = $this->auth($request);
        $answerId = (string) Str::uuid();
        DB::table('lesson_answers')->insert(['id' => $answerId, 'tenant_id' => $auth->tenantId, 'question_id' => $id, 'author_id' => $auth->userId,
            'by_staff' => $access['staff'], 'body' => $body, 'created_at' => now(), 'updated_at' => now()]);
        if ($question->author_id !== $auth->userId) {
            $excerpt = mb_strlen($body) > 140 ? mb_substr($body, 0, 139).'…' : $body;
            app(Notifier::class)->notify($auth->tenantId, $question->author_id, 'learn.qa.answered', ['excerpt' => $excerpt], "/learn/courses/{$access['courseId']}");
        }

        return response()->json(self::answerDto(DB::table('lesson_answers')->where('id', $answerId)->first(), $auth->userId), 201);
    }

    public function resolve(Request $request, string $id): JsonResponse
    {
        $resolved = $request->validate(['resolved' => ['required', 'boolean']])['resolved'];
        $question = $this->findOr404($request, 'lesson_questions', $id, 'Question not found');
        $this->assertOwnerOrStaff($request, $question->author_id);
        DB::table('lesson_questions')->where('id', $id)->update(['resolved_at' => $resolved ? now() : null, 'updated_at' => now()]);

        return response()->json($this->questions(DB::table('lesson_questions')->where('id', $id)->get(), $this->auth($request)->userId, $this->isStaff($request))[0], 201);
    }

    public function destroyQuestion(Request $request, string $id): JsonResponse
    {
        $question = $this->findOr404($request, 'lesson_questions', $id, 'Question not found');
        $this->assertOwnerOrStaff($request, $question->author_id);
        DB::transaction(function () use ($id) {
            DB::table('lesson_answers')->where('question_id', $id)->whereNull('deleted_at')->update(['deleted_at' => now()]);
            DB::table('lesson_questions')->where('id', $id)->update(['deleted_at' => now()]);
        });

        return response()->json(['deleted' => true]);
    }

    public function destroyAnswer(Request $request, string $id): JsonResponse
    {
        $answer = $this->findOr404($request, 'lesson_answers', $id, 'Answer not found');
        if ($answer->author_id !== $this->auth($request)->userId && ! $this->isStaff($request)) {
            throw ApiProblem::forbidden('You can only remove your own answer');
        }
        DB::table('lesson_answers')->where('id', $id)->update(['deleted_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    // ---- helpers ------------------------------------------------------------------------------

    /** Enrolled learners see a lesson's Q&A as learners; moderators see it as staff. */
    private function access(Request $request, string $lessonId): array
    {
        $courseId = $this->scoped($request, 'lessons')->join('units as u', 'u.id', '=', 'lessons.unit_id')->join('course_modules as m', 'm.id', '=', 'u.module_id')
            ->whereNull('u.deleted_at')->whereNull('m.deleted_at')->where('lessons.id', $lessonId)->value('m.course_id');
        if (! $courseId) {
            throw ApiProblem::notFound('Lesson not found');
        }
        $enrollment = app(LearnController::class)->liveEnrollment($request, $courseId);
        if ($enrollment) {
            return ['enrollmentId' => $enrollment->id, 'staff' => false, 'courseId' => $courseId];
        }
        if ($this->isStaff($request)) {
            return ['enrollmentId' => null, 'staff' => true, 'courseId' => $courseId];
        }
        throw ApiProblem::forbidden('You do not have access to this lesson’s Q&A');
    }

    private function isStaff(Request $request): bool
    {
        $auth = $this->auth($request);

        return Permission::allows('learn.qa.moderate', $auth->grants, $auth->denies);
    }

    private function assertOwnerOrStaff(Request $request, string $authorId): void
    {
        if ($authorId !== $this->auth($request)->userId && ! $this->isStaff($request)) {
            throw ApiProblem::forbidden('You can only resolve or remove your own question');
        }
    }

    private function questions($rows, string $userId, bool $staff): array
    {
        $answers = DB::table('lesson_answers')->whereIn('question_id', $rows->pluck('id'))->whereNull('deleted_at')->orderBy('created_at')->get()->groupBy('question_id');

        return $rows->values()->map(function ($q) use ($answers, $userId, $staff) {
            $mine = $q->author_id === $userId;

            return ['id' => $q->id, 'lessonId' => $q->lesson_id, 'body' => $q->body, 'resolved' => $q->resolved_at !== null, 'isMine' => $mine,
                'canModerate' => $staff || $mine, 'createdAt' => Iso::from($q->created_at), 'updatedAt' => Iso::from($q->updated_at),
                'answers' => ($answers[$q->id] ?? collect())->map(fn ($a) => self::answerDto($a, $userId))->values()->all()];
        })->all();
    }

    private static function answerDto(object $a, string $userId): array
    {
        return ['id' => $a->id, 'questionId' => $a->question_id, 'body' => $a->body, 'byStaff' => (bool) $a->by_staff, 'isMine' => $a->author_id === $userId,
            'createdAt' => Iso::from($a->created_at), 'updatedAt' => Iso::from($a->updated_at)];
    }

    private function body(Request $request, int $max): string
    {
        $body = trim((string) $request->validate(['body' => ['required', 'string']], ['body.required' => 'Write something first'])['body']);
        if ($body === '') {
            throw ValidationException::withMessages(['body' => 'Write something first']);
        }
        if (mb_strlen($body) > $max) {
            throw ValidationException::withMessages(['body' => "Keep it under {$max} characters"]);
        }

        return $body;
    }

    private function noteBody(Request $request, bool $create): array
    {
        $dto = $request->validate(['body' => [$create ? 'required' : 'sometimes', 'string'],
            'timestampSeconds' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:86400']], ['body.required' => 'Write something first']);
        if (array_key_exists('body', $dto)) {
            $dto['body'] = trim($dto['body']);
            if ($dto['body'] === '' || mb_strlen($dto['body']) > 5000) {
                throw ValidationException::withMessages(['body' => $dto['body'] === '' ? 'Write something first' : 'Keep a note under 5000 characters']);
            }
        }

        return $dto;
    }

    private function ownNote(Request $request, string $id): object
    {
        return DB::table('lesson_notes as n')->join('enrollments as e', 'e.id', '=', 'n.enrollment_id')->where('n.tenant_id', $this->auth($request)->tenantId)
            ->where('n.id', $id)->whereNull('n.deleted_at')->whereNull('e.deleted_at')->where('e.user_id', $this->auth($request)->userId)
            ->first(['n.*']) ?? throw ApiProblem::notFound('Note not found');
    }

    private static function note(object $n): array
    {
        return ['id' => $n->id, 'lessonId' => $n->lesson_id, 'body' => $n->body, 'timestampSeconds' => $n->timestamp_seconds === null ? null : (int) $n->timestamp_seconds,
            'createdAt' => Iso::from($n->created_at), 'updatedAt' => Iso::from($n->updated_at)];
    }

    /** contracts/learn formatTimestamp. */
    public static function stamp(int $total): string
    {
        $s = max(0, $total);
        [$h, $m, $sec] = [intdiv($s, 3600), intdiv($s % 3600, 60), $s % 60];

        return $h > 0 ? sprintf('%d:%02d:%02d', $h, $m, $sec) : sprintf('%d:%02d', $m, $sec);
    }

    public static function notesToCsv($rows): string
    {
        $field = fn (string $v) => preg_match('/[",\r\n]/', $v) ? '"'.str_replace('"', '""', $v).'"' : $v;
        $lines = ['Lesson,Timestamp,Note,Created'];
        foreach ($rows as $r) {
            $lines[] = implode(',', [$field($r->lesson_title), $r->timestamp_seconds === null ? '' : self::stamp((int) $r->timestamp_seconds),
                $field($r->body), substr(Iso::from($r->created_at), 0, 10)]);
        }

        return implode("\r\n", $lines)."\r\n";
    }

    public static function notesToMarkdown($rows, string $courseTitle): string
    {
        $out = ["# {$courseTitle}", '', '_My notes_', ''];
        $current = null;
        foreach ($rows as $r) {
            if ($r->lesson_title !== $current) {
                $current = $r->lesson_title;
                array_push($out, "## {$r->lesson_title}", '');
            }
            $stamp = $r->timestamp_seconds === null ? '' : '**['.self::stamp((int) $r->timestamp_seconds).']** ';
            $out[] = "- {$stamp}{$r->body}";
        }
        $out[] = '';

        return implode("\n", $out);
    }
}
