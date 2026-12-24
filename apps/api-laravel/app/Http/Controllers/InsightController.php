<?php

namespace App\Http\Controllers;

use App\Services\AiService;
use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * Learning insight (port of modules/insight): the at-risk list with logged interventions (scored
 * daily by `akechi:risk-pass`), a learner's own path (next lesson, skipped lessons, weak and strong
 * topics), and AI mock-interview practice.
 */
class InsightController extends Controller
{
    private const MOCK_QUESTION_COUNT = 5;

    public function __construct(private AiService $ai) {}

    // ---- at-risk learners --------------------------------------------------------------------

    public function risks(Request $request): JsonResponse
    {
        $tenantId = $this->auth($request)->tenantId;
        $band = in_array($request->query('band'), ['LOW', 'MEDIUM', 'HIGH'], true) ? $request->query('band') : null;
        $rows = DB::table('learner_risks')->where('tenant_id', $tenantId)->when($band, fn ($q) => $q->where('band', $band))
            ->orderByDesc('score')->orderByDesc('computed_at')->limit(200)->get();

        return response()->json(['items' => $this->presentRisks($tenantId, $rows),
            'lastComputedAt' => Iso::from(DB::table('learner_risks')->where('tenant_id', $tenantId)->max('computed_at'))]);
    }

    public function intervene(Request $request, string $id): JsonResponse
    {
        if (is_string($request->input('note'))) {
            $request->merge(['note' => trim($request->input('note'))]);
        }
        $dto = $request->validate(['kind' => ['required', 'in:CALLED,MESSAGED,MET,ADJUSTED,NOTED'], 'note' => ['required', 'string', 'min:1', 'max:500']]);
        $auth = $this->auth($request);
        $row = DB::table('learner_risks')->where('tenant_id', $auth->tenantId)->where('id', $id)->first() ?? throw ApiProblem::notFound('That risk record was not found');
        DB::table('risk_interventions')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'risk_id' => $id, 'kind' => $dto['kind'],
            'note' => $dto['note'], 'score_at_time' => $row->score, 'acted_by' => $auth->userId, 'created_at' => CarbonImmutable::now()]);

        return response()->json($this->presentRisks($auth->tenantId, collect([$row]))[0], 201);
    }

    private function presentRisks(string $tenantId, Collection $rows): array
    {
        $interventions = DB::table('risk_interventions')->whereIn('risk_id', $rows->pluck('id'))->orderByDesc('created_at')->get()->groupBy('risk_id');
        $people = DB::table('users')->whereIn('id', $rows->pluck('user_id')->merge($interventions->flatten()->pluck('acted_by'))->unique())->pluck('name', 'id');
        $courses = DB::table('courses')->where('tenant_id', $tenantId)->whereIn('id', $rows->pluck('course_id')->unique())->pluck('title', 'id');

        return $rows->map(function ($r) use ($interventions, $people, $courses) {
            $factors = json_decode($r->factors ?? '[]', true) ?: [];

            return ['id' => $r->id, 'enrollmentId' => $r->enrollment_id, 'userId' => $r->user_id, 'learnerName' => $people[$r->user_id] ?? 'A learner',
                'courseId' => $r->course_id, 'courseTitle' => $courses[$r->course_id] ?? 'A course', 'score' => (int) $r->score, 'band' => $r->band,
                'confidence' => $r->confidence, 'factors' => $factors, 'signals' => (object) (json_decode($r->signals ?? '{}', true) ?: []),
                'recommendation' => self::recommendation($r->band, $factors), 'computedAt' => Iso::from($r->computed_at),
                'interventions' => ($interventions[$r->id] ?? collect())->map(fn ($i) => ['id' => $i->id, 'kind' => $i->kind, 'note' => $i->note,
                    'scoreAtTime' => (int) $i->score_at_time, 'actedBy' => $i->acted_by, 'actedByName' => $people[$i->acted_by] ?? 'A colleague',
                    'createdAt' => Iso::from($i->created_at)])->values()->all()];
        })->values()->all();
    }

    /** Score every active enrolment of one institute (the daily risk pass). */
    public static function computeRisks(string $tenantId, ?CarbonImmutable $now = null): array
    {
        $now ??= CarbonImmutable::now();
        $enrollments = DB::table('enrollments')->where('tenant_id', $tenantId)->where('status', 'ACTIVE')->whereNull('deleted_at')->limit(5000)->get();
        if ($enrollments->isEmpty()) {
            return ['scored' => 0, 'high' => 0];
        }
        $userIds = $enrollments->pluck('user_id')->unique();
        $progress = DB::table('lesson_progress')->whereIn('enrollment_id', $enrollments->pluck('id'))->get()->groupBy('enrollment_id');
        $attendance = DB::table('attendance_records')->where('tenant_id', $tenantId)->whereIn('user_id', $userIds)
            ->groupBy('user_id', 'status')->selectRaw('user_id, status, count(*) as n')->get()->groupBy('user_id');
        $attempts = DB::table('attempts as a')->join('assessments as s', 's.id', '=', 'a.assessment_id')->where('a.tenant_id', $tenantId)
            ->whereIn('a.user_id', $userIds)->where('a.status', 'SUBMITTED')->orderByDesc('a.submitted_at')->limit(2000)->get(['a.id', 'a.user_id', 's.course_id']);
        $marks = DB::table('attempt_questions')->whereIn('attempt_id', $attempts->pluck('id'))->groupBy('attempt_id')
            ->selectRaw('attempt_id, sum(marks) as total, sum(greatest(coalesce(awarded,0),0)) as awarded')->get()->keyBy('attempt_id');
        $scores = [];
        foreach ($attempts as $a) {
            $m = $marks[$a->id] ?? null;
            if (! $m || $m->total <= 0) {
                continue;
            }
            $key = "{$a->user_id}:{$a->course_id}";
            if (count($scores[$key] ?? []) < 5) {
                $scores[$key][] = (int) round($m->awarded / $m->total * 100);
            }
        }
        $lessonTotals = [];
        $high = 0;
        foreach ($enrollments as $e) {
            $lessonTotals[$e->course_id] ??= DB::table('lessons as l')->join('units as u', 'u.id', '=', 'l.unit_id')->join('course_modules as m', 'm.id', '=', 'u.module_id')
                ->where('m.course_id', $e->course_id)->whereNull('l.deleted_at')->count();
            $rows = $progress[$e->id] ?? collect();
            $last = $rows->max('updated_at');
            $att = $attendance[$e->user_id] ?? collect();
            $attTotal = (int) $att->sum('n');
            $attPresent = (int) $att->whereIn('status', ['PRESENT', 'LATE'])->sum('n');
            $list = $scores["{$e->user_id}:{$e->course_id}"] ?? [];
            $enrolledAt = CarbonImmutable::parse($e->enrolled_at ?? $e->created_at);
            $signals = [
                'daysSinceActive' => $last ? max(0, (int) floor(($now->getTimestamp() - CarbonImmutable::parse($last)->getTimestamp()) / 86400)) : null,
                'daysEnrolled' => max(0, (int) floor(($now->getTimestamp() - $enrolledAt->getTimestamp()) / 86400)),
                'progressPercent' => $lessonTotals[$e->course_id] > 0 ? (int) round($rows->where('status', 'COMPLETED')->count() / $lessonTotals[$e->course_id] * 100) : null,
                'attendancePercent' => $attTotal > 0 ? (int) round($attPresent / $attTotal * 100) : null,
                'recentScorePercent' => $list ? (int) round(array_sum($list) / count($list)) : null,
                'scoreTrend' => count($list) >= 2 ? $list[0] - $list[1] : null,
            ];
            $a = self::assessRisk($signals);
            if ($a['band'] === 'HIGH') {
                $high++;
            }
            $values = ['user_id' => $e->user_id, 'course_id' => $e->course_id, 'score' => $a['score'], 'band' => $a['band'], 'confidence' => $a['confidence'],
                'factors' => json_encode($a['factors']), 'signals' => json_encode($signals), 'computed_at' => $now, 'updated_at' => $now];
            $existing = DB::table('learner_risks')->where('tenant_id', $tenantId)->where('enrollment_id', $e->id)->value('id');
            $existing
                ? DB::table('learner_risks')->where('id', $existing)->update($values)
                : DB::table('learner_risks')->insert($values + ['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'enrollment_id' => $e->id, 'created_at' => $now]);
        }

        return ['scored' => $enrollments->count(), 'high' => $high];
    }

    /** Port of assessRisk (packages/contracts insight.schema). */
    public static function assessRisk(array $s): array
    {
        $f = [];
        $inactive = $s['daysSinceActive'];
        if ($inactive !== null) {
            if ($inactive >= 21) {
                $f[] = ['key' => 'inactive', 'points' => 40, 'value' => $inactive];
            } elseif ($inactive >= 14) {
                $f[] = ['key' => 'inactive', 'points' => 25, 'value' => $inactive];
            } elseif ($inactive >= 7) {
                $f[] = ['key' => 'inactive', 'points' => 12, 'value' => $inactive];
            }
        } elseif ($s['daysEnrolled'] >= 7) {
            $f[] = ['key' => 'inactive', 'points' => 40, 'value' => $s['daysEnrolled']];
        }
        if ($s['progressPercent'] !== null && $s['daysEnrolled'] >= 30) {
            if ($s['progressPercent'] < 25) {
                $f[] = ['key' => 'slowProgress', 'points' => 20, 'value' => $s['progressPercent']];
            } elseif ($s['progressPercent'] < 50 && $s['daysEnrolled'] >= 60) {
                $f[] = ['key' => 'slowProgress', 'points' => 10, 'value' => $s['progressPercent']];
            }
        }
        if ($s['attendancePercent'] !== null) {
            if ($s['attendancePercent'] < 50) {
                $f[] = ['key' => 'lowAttendance', 'points' => 20, 'value' => $s['attendancePercent']];
            } elseif ($s['attendancePercent'] < 75) {
                $f[] = ['key' => 'lowAttendance', 'points' => 10, 'value' => $s['attendancePercent']];
            }
        }
        if ($s['recentScorePercent'] !== null) {
            if ($s['recentScorePercent'] < 40) {
                $f[] = ['key' => 'lowScores', 'points' => 20, 'value' => $s['recentScorePercent']];
            } elseif ($s['recentScorePercent'] < 55) {
                $f[] = ['key' => 'lowScores', 'points' => 10, 'value' => $s['recentScorePercent']];
            }
        }
        if ($s['scoreTrend'] !== null && $s['scoreTrend'] <= -15) {
            $f[] = ['key' => 'fallingScores', 'points' => 10, 'value' => $s['scoreTrend']];
        }
        $score = min(100, array_sum(array_column($f, 'points')));
        $known = count(array_filter([$s['daysSinceActive'], $s['progressPercent'], $s['attendancePercent'], $s['recentScorePercent']], fn ($v) => $v !== null));
        $confidence = $s['daysEnrolled'] < 7 ? 'LOW' : ($known >= 4 ? 'HIGH' : ($known >= 2 ? 'MEDIUM' : 'LOW'));

        return ['score' => $score, 'band' => $score >= 40 ? 'HIGH' : ($score >= 20 ? 'MEDIUM' : 'LOW'), 'confidence' => $confidence, 'factors' => $f];
    }

    public static function recommendation(string $band, array $factors): ?string
    {
        if ($band === 'LOW' || ! $factors) {
            return null;
        }
        usort($factors, fn ($a, $b) => $b['points'] <=> $a['points']);

        return $factors[0]['key'];
    }

    // ---- the learner's own path --------------------------------------------------------------

    public function path(Request $request): JsonResponse
    {
        $auth = $this->auth($request);
        $enrollments = DB::table('enrollments as e')->join('courses as c', 'c.id', '=', 'e.course_id')->where('e.tenant_id', $auth->tenantId)
            ->where('e.user_id', $auth->userId)->where('e.status', 'ACTIVE')->whereNull('e.deleted_at')->get(['e.id', 'e.course_id', 'c.title as course_title']);
        if ($enrollments->isEmpty()) {
            return response()->json(['next' => null, 'skipped' => [], 'weakTopics' => [], 'strongTopics' => []]);
        }
        $progress = DB::table('lesson_progress')->whereIn('enrollment_id', $enrollments->pluck('id'))->get();
        $completed = $progress->where('status', 'COMPLETED')->pluck('lesson_id')->flip();
        $skipped = [];
        $candidates = [];
        foreach ($enrollments as $e) {
            $ordered = DB::table('lessons as l')->join('units as u', 'u.id', '=', 'l.unit_id')->join('course_modules as m', 'm.id', '=', 'u.module_id')
                ->where('m.course_id', $e->course_id)->whereNull('l.deleted_at')->orderBy('m.position')->orderBy('u.position')->orderBy('l.position')
                ->get(['l.id', 'l.title', 'u.title as unit_title'])
                ->map(fn ($l) => ['lessonId' => $l->id, 'title' => $l->title, 'courseId' => $e->course_id, 'courseTitle' => $e->course_title, 'unitTitle' => $l->unit_title])->all();
            $furthest = -1;
            foreach ($ordered as $i => $l) {
                if (isset($completed[$l['lessonId']])) {
                    $furthest = $i;
                }
            }
            foreach ($ordered as $i => $l) {
                if ($i < $furthest && ! isset($completed[$l['lessonId']])) {
                    $skipped[] = $l;
                }
            }
            $next = collect($ordered)->first(fn ($l) => ! isset($completed[$l['lessonId']]));
            if ($next) {
                $at = $progress->where('enrollment_id', $e->id)->max('updated_at');
                $candidates[] = ['at' => $at ? CarbonImmutable::parse($at)->getTimestampMs() : 0, 'lesson' => $next];
            }
        }
        usort($candidates, fn ($a, $b) => $b['at'] <=> $a['at']);
        [$weak, $strong] = self::splitMastery(self::topicMastery($this->answered($auth->tenantId, $auth->userId)));

        return response()->json(['next' => $candidates[0]['lesson'] ?? null, 'skipped' => array_slice($skipped, 0, 10), 'weakTopics' => $weak, 'strongTopics' => $strong]);
    }

    private function answered(string $tenantId, string $userId): array
    {
        $rows = DB::table('attempt_questions as q')->join('attempts as a', 'a.id', '=', 'q.attempt_id')->where('a.tenant_id', $tenantId)
            ->where('a.user_id', $userId)->where('a.status', 'SUBMITTED')->whereNotNull('q.awarded')->limit(2000)->get(['q.marks', 'q.awarded', 'q.question_id']);
        $tags = DB::table('questions')->whereIn('id', $rows->pluck('question_id')->unique())->pluck('tags', 'id');

        return $rows->map(fn ($r) => ['tags' => json_decode($tags[$r->question_id] ?? '[]', true) ?: [], 'awarded' => (float) $r->awarded, 'marks' => (float) $r->marks])
            ->filter(fn ($r) => $r['tags'])->values()->all();
    }

    public static function topicMastery(array $rows): array
    {
        $by = [];
        foreach ($rows as $r) {
            if ($r['marks'] <= 0) {
                continue;
            }
            foreach ($r['tags'] as $tag) {
                $by[$tag] ??= ['awarded' => 0, 'marks' => 0, 'answered' => 0];
                $by[$tag]['awarded'] += max(0, $r['awarded']);
                $by[$tag]['marks'] += $r['marks'];
                $by[$tag]['answered']++;
            }
        }
        $out = [];
        foreach ($by as $topic => $e) {
            if ($e['answered'] >= 3) {
                $out[] = ['topic' => (string) $topic, 'accuracy' => (int) round($e['awarded'] / $e['marks'] * 100), 'answered' => $e['answered']];
            }
        }
        usort($out, fn ($a, $b) => $a['accuracy'] <=> $b['accuracy']);

        return $out;
    }

    public static function splitMastery(array $all): array
    {
        $weak = array_slice(array_values(array_filter($all, fn ($t) => $t['accuracy'] < 60)), 0, 5);
        $strong = array_reverse(array_slice(array_values(array_filter($all, fn ($t) => $t['accuracy'] >= 80)), -5));

        return [$weak, $strong];
    }

    // ---- mock interviews ---------------------------------------------------------------------

    public function interviews(Request $request): JsonResponse
    {
        $auth = $this->auth($request);
        $rows = DB::table('mock_interviews')->where('tenant_id', $auth->tenantId)->where('user_id', $auth->userId)->orderByDesc('created_at')->limit(20)->get();

        return response()->json(['items' => $rows->map(fn ($r) => self::presentInterview($r))->all()]);
    }

    public function interview(Request $request, string $id): JsonResponse
    {
        return response()->json(self::presentInterview($this->ownInterview($request, $id)));
    }

    public function startInterview(Request $request): JsonResponse
    {
        foreach (['role', 'focus'] as $k) {
            if (is_string($request->input($k))) {
                $request->merge([$k => trim($request->input($k))]);
            }
        }
        $dto = $request->validate(['role' => ['required', 'string', 'min:2', 'max:120'], 'focus' => ['sometimes', 'nullable', 'string', 'max:200']]);
        $auth = $this->auth($request);
        $content = implode("\n", ['<role>', $dto['role'], '</role>', ...(! empty($dto['focus']) ? ['<focus>', $dto['focus'], '</focus>'] : [])]);
        $out = $this->ai->run('mock-interview-questions', 'mock-questions@1', self::questionsSystem(), $content, 'fast', 1200,
            fn ($text) => ['questions' => self::parseMockQuestions(AiService::extractJson($text))],
            fn ($cached) => ['questions' => self::parseMockQuestions((array) $cached)], $auth->tenantId, $auth->userId);
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('mock_interviews')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'user_id' => $auth->userId, 'role' => $dto['role'],
            'focus' => ($dto['focus'] ?? null) ?: null, 'status' => 'DRAFTED', 'questions' => json_encode($out['value']['questions']), 'answers' => '[]',
            'provider' => $out['provenance']['provider'], 'model' => $out['provenance']['model'], 'created_at' => $now, 'updated_at' => $now]);

        return response()->json(self::presentInterview(DB::table('mock_interviews')->where('id', $id)->first()), 201);
    }

    public function answerInterview(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['answers' => ['required', 'array', 'min:1', 'max:20'], 'answers.*.index' => ['required', 'integer', 'min:0', 'max:20'],
            'answers.*.answer' => ['present', 'nullable', 'string', 'max:3000']]);
        $auth = $this->auth($request);
        $row = $this->ownInterview($request, $id);
        if ($row->status === 'REVIEWED') {
            throw ApiProblem::badRequest('That practice has already been reviewed');
        }
        $questions = json_decode($row->questions ?? '[]', true) ?: [];
        $answers = array_values(array_map(fn ($a) => ['index' => (int) $a['index'], 'answer' => trim((string) ($a['answer'] ?? ''))],
            array_filter($dto['answers'], fn ($a) => $a['index'] < count($questions))));
        if (! $answers) {
            throw ApiProblem::badRequest('None of those answers match a question');
        }
        $byIndex = array_column($answers, 'answer', 'index');
        $lines = ['<role>', $row->role, '</role>', '<transcript>'];
        foreach ($questions as $i => $q) {
            $lines[] = "Q{$i}: {$q['question']}";
            $lines[] = "A{$i}: ".(trim($byIndex[$i] ?? '') ?: '(no answer given)');
        }
        $lines[] = '</transcript>';
        $out = $this->ai->run('mock-interview-feedback', 'mock-feedback@1', self::FEEDBACK_SYSTEM, implode("\n", $lines), 'smart', 1500,
            fn ($text) => ['feedback' => self::parseFeedback(AiService::extractJson($text))],
            fn ($cached) => ['feedback' => self::parseFeedback((array) $cached)], $auth->tenantId, $auth->userId);
        DB::table('mock_interviews')->where('id', $id)->update(['answers' => json_encode($answers), 'feedback' => json_encode($out['value']['feedback']),
            'status' => 'REVIEWED', 'updated_at' => CarbonImmutable::now()]);

        return response()->json(self::presentInterview(DB::table('mock_interviews')->where('id', $id)->first()), 201);
    }

    private function ownInterview(Request $request, string $id): object
    {
        $auth = $this->auth($request);
        $row = DB::table('mock_interviews')->where('tenant_id', $auth->tenantId)->where('id', $id)->first();
        if (! $row || $row->user_id !== $auth->userId) {
            throw ApiProblem::notFound('That practice was not found');
        }

        return $row;
    }

    public static function parseMockQuestions(array $raw): array
    {
        $v = Validator::make($raw, ['questions' => ['required', 'array', 'min:1'], 'questions.*.question' => ['required', 'string'], 'questions.*.guidance' => ['required', 'string']]);
        if ($v->fails()) {
            throw AiService::unusable();
        }

        return array_slice(array_map(fn ($q) => ['question' => $q['question'], 'guidance' => $q['guidance']], $raw['questions']), 0, self::MOCK_QUESTION_COUNT);
    }

    public static function parseFeedback(array $raw): array
    {
        $v = Validator::make($raw, ['overall' => ['required', 'string'], 'strengths' => ['present', 'array'], 'strengths.*' => ['string'],
            'improvements' => ['present', 'array'], 'improvements.*' => ['string'], 'perQuestion' => ['present', 'array'],
            'perQuestion.*.index' => ['required', 'integer', 'min:0'], 'perQuestion.*.comment' => ['required', 'string'], 'perQuestion.*.rating' => ['required', 'integer', 'min:1', 'max:5']]);
        if ($v->fails()) {
            throw AiService::unusable();
        }

        return ['overall' => $raw['overall'], 'strengths' => array_values($raw['strengths']), 'improvements' => array_values($raw['improvements']),
            'perQuestion' => array_map(fn ($p) => ['index' => (int) $p['index'], 'comment' => $p['comment'], 'rating' => (int) $p['rating']], $raw['perQuestion'])];
    }

    private static function presentInterview(object $r): array
    {
        return ['id' => $r->id, 'role' => $r->role, 'focus' => $r->focus, 'status' => $r->status, 'questions' => json_decode($r->questions ?? '[]', true) ?: [],
            'answers' => json_decode($r->answers ?? '[]', true) ?: [], 'feedback' => $r->feedback ? json_decode($r->feedback, true) : null,
            'provider' => $r->provider, 'model' => $r->model, 'createdAt' => Iso::from($r->created_at)];
    }

    private static function questionsSystem(): string
    {
        return implode("\n", [
            'You set questions for a practice job interview. The candidate is a student or recent graduate.',
            '',
            'Return ONLY JSON: {"questions":[{"question":"…","guidance":"…"}]} with exactly '.self::MOCK_QUESTION_COUNT.' entries.',
            'No preamble, no code fence, no explanation.',
            '',
            'Each question must be one a real interviewer for this role would ask, in plain language.',
            '"guidance" says what a strong answer covers, in one or two sentences, addressed to the',
            'candidate — this is practice, so they see it before they answer.',
            '',
            'Cover a spread: at least one about their own experience, one technical or subject question,',
            'and one about how they work with other people. Do not ask anything about age, marital status,',
            'religion, caste, or family — those are not lawful interview questions and practising them',
            'teaches the wrong lesson.',
        ]);
    }

    private const FEEDBACK_SYSTEM = <<<'TXT'
You review a candidate’s answers to a practice interview and give them coaching feedback.

Return ONLY JSON:
{"overall":"…","strengths":["…"],"improvements":["…"],
 "perQuestion":[{"index":0,"comment":"…","rating":3}]}
No preamble, no code fence.

"rating" is 1–5 for that answer alone. Be honest — a practice run where everything is a 5
teaches nothing — but write to somebody who is learning, not to a hiring committee.
Every "improvements" entry must be an action they can take on the next attempt, not a verdict.
If an answer is empty, say so plainly and rate it 1 rather than inventing content for it.
TXT;
}
