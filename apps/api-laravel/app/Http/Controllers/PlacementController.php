<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Permission;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Placements and interviews (port of modules/placement): drives, job posts with eligibility,
 * the application funnel, interview scheduling and panel scorecards.
 *
 * Not ported: the webhook fired when an application moves (no webhook module yet).
 */
class PlacementController extends Controller
{
    public const FUNNEL = ['APPLIED', 'SHORTLISTED', 'INTERVIEWED', 'OFFERED', 'JOINED'];

    private const STAGES = 'APPLIED,SHORTLISTED,INTERVIEWED,OFFERED,JOINED,REJECTED,WITHDRAWN';

    private const RECOMMENDATION = ['STRONG_NO' => 1, 'NO' => 2, 'YES' => 3, 'STRONG_YES' => 4];

    // ---- drives ---------------------------------------------------------------------------

    public function drives(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'placement_drives')->orderByDesc('starts_at')->get();
        $jobs = $this->scoped($request, 'job_posts')->whereIn('drive_id', $rows->pluck('id'))->groupBy('drive_id')
            ->selectRaw('drive_id, COUNT(*) n')->pluck('n', 'drive_id');

        return response()->json(['items' => $rows->map(fn ($d) => ['id' => $d->id, 'name' => $d->name, 'description' => $d->description,
            'startsAt' => Iso::from($d->starts_at), 'endsAt' => Iso::from($d->ends_at), 'jobCount' => (int) ($jobs[$d->id] ?? 0)])->values()->all()]);
    }

    public function storeDrive(Request $request): JsonResponse
    {
        $values = $this->driveDto($request);
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::table('placement_drives')->insert($values + ['id' => $id, 'tenant_id' => $auth->tenantId, 'created_by' => $auth->userId, 'updated_at' => now()]);

        return response()->json(['id' => $id, 'name' => $values['name']], 201);
    }

    public function updateDrive(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'placement_drives', $id, 'Drive not found');
        $values = $this->driveDto($request);
        DB::table('placement_drives')->where('id', $id)->update($values + ['updated_at' => now()]);

        return response()->json(['id' => $id, 'name' => $values['name']]);
    }

    public function destroyDrive(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'placement_drives', $id, 'Drive not found');
        DB::table('placement_drives')->where('id', $id)->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    private function driveDto(Request $request): array
    {
        $dto = $request->validate(['name' => ['required', 'string', 'max:160'], 'description' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'startsAt' => ['required', 'date'], 'endsAt' => ['sometimes', 'nullable', 'date']]);
        if (trim($dto['name']) === '') {
            throw ValidationException::withMessages(['name' => 'The name field is required.']);
        }
        $starts = CarbonImmutable::parse($dto['startsAt'])->utc();
        $ends = ! empty($dto['endsAt']) ? CarbonImmutable::parse($dto['endsAt'])->utc() : null;
        if ($ends && $ends->lte($starts)) {
            throw ValidationException::withMessages(['endsAt' => 'A drive cannot end before it starts']);
        }

        return ['name' => trim($dto['name']), 'description' => isset($dto['description']) ? trim($dto['description']) : null, 'starts_at' => $starts, 'ends_at' => $ends];
    }

    // ---- job posts ------------------------------------------------------------------------

    public function jobs(Request $request): JsonResponse
    {
        $staff = $this->isStaff($request);
        $rows = $this->jobRows($request)->when(! $staff, fn ($q) => $q->where('job_posts.status', 'OPEN'))
            ->orderByRaw("FIELD(job_posts.status,'DRAFT','OPEN','CLOSED')")->orderByDesc('job_posts.created_at')->get();
        $mine = $staff ? collect() : $this->scoped($request, 'job_applications')->where('user_id', $this->auth($request)->userId)->pluck('stage', 'job_post_id');
        $titles = $this->courseTitles($request, $rows->flatMap(fn ($r) => self::ids($r->eligible_course_ids))->unique()->all());

        return response()->json(['items' => $rows->map(fn ($r) => $this->presentJob($r, $titles, $mine[$r->id] ?? null))->values()->all()]);
    }

    public function job(Request $request, string $id): JsonResponse
    {
        $row = $this->jobOr404($request, $id);
        $staff = $this->isStaff($request);
        if (! $staff && $row->status !== 'OPEN') {
            throw ApiProblem::notFound('Job not found');
        }
        $mine = $staff ? null : $this->scoped($request, 'job_applications')->where('job_post_id', $id)->where('user_id', $this->auth($request)->userId)->value('stage');

        return response()->json($this->presentJob($row, $this->courseTitles($request, self::ids($row->eligible_course_ids)), $mine));
    }

    public function storeJob(Request $request): JsonResponse
    {
        $values = $this->jobDto($request);
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::table('job_posts')->insert($values + ['id' => $id, 'tenant_id' => $auth->tenantId, 'status' => 'DRAFT', 'created_by' => $auth->userId, 'updated_at' => now()]);

        return response()->json($this->presentJob($this->jobOr404($request, $id), collect(), null), 201);
    }

    public function updateJob(Request $request, string $id): JsonResponse
    {
        $this->jobOr404($request, $id);
        DB::table('job_posts')->where('id', $id)->update($this->jobDto($request) + ['updated_at' => now()]);

        return response()->json($this->presentJob($this->jobOr404($request, $id), collect(), null));
    }

    public function setJobStatus(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['status' => ['required', 'in:DRAFT,OPEN,CLOSED']]);
        $this->jobOr404($request, $id);
        DB::table('job_posts')->where('id', $id)->update(['status' => $dto['status'], 'updated_at' => now()]);

        return response()->json($this->presentJob($this->jobOr404($request, $id), collect(), null));
    }

    public function destroyJob(Request $request, string $id): JsonResponse
    {
        $this->jobOr404($request, $id);
        DB::table('job_posts')->where('id', $id)->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    private function jobDto(Request $request): array
    {
        $dto = $request->validate([
            'driveId' => ['sometimes', 'nullable', 'uuid'], 'company' => ['required', 'string', 'max:160'], 'title' => ['required', 'string', 'max:160'],
            'description' => ['sometimes', 'nullable', 'string', 'max:20000'], 'location' => ['sometimes', 'nullable', 'string', 'max:160'],
            'ctcMinor' => ['sometimes', 'nullable', 'integer', 'min:0'], 'currency' => ['sometimes', 'string', 'regex:/^[A-Z]{3}$/'],
            'minPercent' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100'],
            'eligibleCourseIds' => ['sometimes', 'array', 'max:50'], 'eligibleCourseIds.*' => ['uuid'], 'closesAt' => ['sometimes', 'nullable', 'date'],
        ]);
        foreach (['company', 'title'] as $key) {
            if (trim($dto[$key]) === '') {
                throw ValidationException::withMessages([$key => "The {$key} field is required."]);
            }
        }
        $text = fn ($k) => isset($dto[$k]) ? trim($dto[$k]) : null;

        return ['drive_id' => $dto['driveId'] ?? null, 'company' => trim($dto['company']), 'title' => trim($dto['title']),
            'description' => $text('description'), 'location' => $text('location'), 'ctc_minor' => $dto['ctcMinor'] ?? null,
            'currency' => $dto['currency'] ?? 'INR', 'min_percent' => $dto['minPercent'] ?? null,
            'eligible_course_ids' => json_encode(array_values($dto['eligibleCourseIds'] ?? [])),
            'closes_at' => ! empty($dto['closesAt']) ? CarbonImmutable::parse($dto['closesAt'])->utc() : null];
    }

    private function jobRows(Request $request)
    {
        $apps = DB::table('job_applications')->whereNull('deleted_at')->groupBy('job_post_id')->selectRaw('job_post_id, COUNT(*) n');

        return $this->scoped($request, 'job_posts')
            ->leftJoin('placement_drives', 'placement_drives.id', '=', 'job_posts.drive_id')
            ->leftJoinSub($apps, 'ac', 'ac.job_post_id', '=', 'job_posts.id')
            ->select('job_posts.*', 'placement_drives.name as drive_name', DB::raw('COALESCE(ac.n, 0) as application_count'));
    }

    private function jobOr404(Request $request, string $id): object
    {
        return $this->jobRows($request)->where('job_posts.id', $id)->first() ?? throw ApiProblem::notFound('Job not found');
    }

    private function presentJob(object $r, Collection $titles, ?string $myStage): array
    {
        $ids = self::ids($r->eligible_course_ids);

        return ['id' => $r->id, 'driveId' => $r->drive_id, 'driveName' => $r->drive_name, 'company' => $r->company, 'title' => $r->title,
            'description' => $r->description, 'location' => $r->location, 'ctcMinor' => $r->ctc_minor === null ? null : (int) $r->ctc_minor,
            'currency' => $r->currency, 'minPercent' => $r->min_percent === null ? null : (int) $r->min_percent, 'eligibleCourseIds' => $ids,
            'eligibleCourses' => array_values(array_filter(array_map(fn ($id) => isset($titles[$id]) ? ['id' => $id, 'title' => $titles[$id]] : null, $ids))),
            'status' => $r->status, 'closesAt' => Iso::from($r->closes_at), 'applicationCount' => (int) $r->application_count,
            'myStage' => $myStage, 'createdAt' => Iso::from($r->created_at)];
    }

    // ---- applications ---------------------------------------------------------------------

    public function apply(Request $request, string $id): JsonResponse
    {
        $job = $this->jobOr404($request, $id);
        $auth = $this->auth($request);
        if ($this->scoped($request, 'job_applications')->where('job_post_id', $id)->where('user_id', $auth->userId)->exists()) {
            throw ApiProblem::badRequest('You have already applied for this role');
        }
        $courseIds = $this->scoped($request, 'enrollments')->where('user_id', $auth->userId)->whereNull('deleted_at')->pluck('course_id')->all();
        $percent = $job->min_percent === null ? null : self::candidatePercent(app(GradebookController::class)->myGrades($request)['courses']);
        $reason = self::eligibility($job, $courseIds, $percent, CarbonImmutable::now());
        if ($reason !== 'OK') {
            throw ApiProblem::forbidden(match ($reason) {
                'CLOSED' => 'This role is not open for applications',
                'COURSE' => 'This role is open to other courses',
                'MARKS' => 'This role has a higher academic requirement',
                'UNMARKED' => 'This role has an academic requirement and you have no marks recorded yet',
            });
        }
        $appId = (string) Str::uuid();
        DB::table('job_applications')->insert(['id' => $appId, 'tenant_id' => $auth->tenantId, 'job_post_id' => $id, 'user_id' => $auth->userId,
            'stage' => 'APPLIED', 'furthest' => 'APPLIED', 'updated_at' => now()]);

        return response()->json($this->presentApps($request, $this->appRows($request)->where('job_applications.id', $appId)->get(), false)[0], 201);
    }

    public function applications(Request $request): JsonResponse
    {
        $q = $request->validate(['jobPostId' => ['sometimes', 'uuid']]);
        $auth = $this->auth($request);
        $staff = Permission::allows('placement.application.view', $auth->grants, $auth->denies);
        $rows = $this->appRows($request)->when($q['jobPostId'] ?? null, fn ($w, $v) => $w->where('job_applications.job_post_id', $v))
            ->when(! $staff, fn ($w) => $w->where('job_applications.user_id', $auth->userId))->orderByDesc('job_applications.applied_at')->get();

        return response()->json(['items' => $this->presentApps($request, $rows, $staff)]);
    }

    public function moveApplication(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['stage' => ['required', 'in:'.self::STAGES], 'note' => ['sometimes', 'nullable', 'string', 'max:1000']]);
        $row = $this->appRows($request)->where('job_applications.id', $id)->first() ?? throw ApiProblem::notFound('Application not found');
        $note = isset($dto['note']) ? trim($dto['note']) : null;
        DB::table('job_applications')->where('id', $id)->update(['stage' => $dto['stage'], 'furthest' => self::furthestStage($row->furthest, $dto['stage']),
            'note' => $note ?? $row->note, 'decided_at' => now(), 'decided_by' => $this->auth($request)->userId, 'updated_at' => now()]);
        PlatformController::publishWebhook($this->auth($request)->tenantId, 'placement.application.moved',
            ['applicationId' => $id, 'jobPostId' => $row->job_post_id, 'stage' => $dto['stage'], 'furthest' => self::furthestStage($row->furthest, $dto['stage'])]);

        return response()->json($this->presentApps($request, $this->appRows($request)->where('job_applications.id', $id)->get(), true)[0]);
    }

    public function funnel(Request $request): JsonResponse
    {
        $q = $request->validate(['jobPostId' => ['sometimes', 'uuid']]);
        $rows = $this->scoped($request, 'job_applications')->when($q['jobPostId'] ?? null, fn ($w, $v) => $w->where('job_post_id', $v))->get(['stage', 'furthest']);

        return response()->json(self::placementFunnel($rows->map(fn ($r) => ['stage' => $r->stage, 'furthest' => $r->furthest])->all()));
    }

    private function appRows(Request $request)
    {
        return $this->scoped($request, 'job_applications')->join('job_posts', 'job_posts.id', '=', 'job_applications.job_post_id')
            ->select('job_applications.*', 'job_posts.title as job_title', 'job_posts.company');
    }

    private function presentApps(Request $request, Collection $rows, bool $withNames): array
    {
        $people = $withNames ? $this->members($request, $rows->pluck('user_id')->unique()->all()) : collect();

        return $rows->map(fn ($r) => ['id' => $r->id, 'jobPostId' => $r->job_post_id, 'jobTitle' => $r->job_title, 'company' => $r->company,
            'userId' => $r->user_id, 'candidateName' => $people[$r->user_id]->name ?? null, 'candidateEmail' => $people[$r->user_id]->email ?? null,
            'stage' => $r->stage, 'note' => $r->note, 'appliedAt' => Iso::from($r->applied_at), 'decidedAt' => Iso::from($r->decided_at)])->values()->all();
    }

    // ---- interviews -----------------------------------------------------------------------

    public function interviews(Request $request): JsonResponse
    {
        $q = $request->validate(['mine' => ['sometimes', 'string']]);
        $userId = $this->auth($request)->userId;
        $rows = $this->interviewRows($request)->orderBy('interviews.scheduled_at')->get();
        if (($q['mine'] ?? null) === 'true') {
            $rows = $rows->filter(fn ($r) => in_array($userId, self::ids($r->panelist_ids), true))->values();
        }

        return response()->json(['items' => $this->presentInterviews($request, $rows)]);
    }

    public function interview(Request $request, string $id): JsonResponse
    {
        return response()->json($this->interviewDetail($request, $id));
    }

    public function schedule(Request $request): JsonResponse
    {
        $dto = $this->interviewDto($request);
        if (in_array($dto['candidateId'], $dto['panelistIds'], true)) {
            throw ApiProblem::badRequest('Somebody cannot sit on the panel for their own interview');
        }
        $auth = $this->auth($request);
        $jobPostId = ! empty($dto['applicationId'])
            ? $this->scoped($request, 'job_applications')->where('id', $dto['applicationId'])->value('job_post_id') : null;
        $id = (string) Str::uuid();
        DB::table('interviews')->insert($this->interviewColumns($dto) + ['id' => $id, 'tenant_id' => $auth->tenantId,
            'application_id' => $dto['applicationId'] ?? null, 'job_post_id' => $jobPostId, 'status' => 'SCHEDULED', 'created_by' => $auth->userId, 'updated_at' => now()]);

        return response()->json($this->interviewDetail($request, $id), 201);
    }

    public function updateInterview(Request $request, string $id): JsonResponse
    {
        $this->interviewOr404($request, $id);
        $dto = $this->interviewDto($request);
        DB::table('interviews')->where('id', $id)->update($this->interviewColumns($dto) + ['updated_at' => now()]);

        return response()->json($this->interviewDetail($request, $id));
    }

    public function setInterviewStatus(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['status' => ['required', 'in:SCHEDULED,COMPLETED,CANCELLED,NO_SHOW']]);
        $this->interviewOr404($request, $id);
        DB::table('interviews')->where('id', $id)->update(['status' => $dto['status'], 'updated_at' => now()]);

        return response()->json($this->interviewDetail($request, $id));
    }

    public function cancelInterview(Request $request, string $id): JsonResponse
    {
        $this->interviewOr404($request, $id);
        DB::table('interviews')->where('id', $id)->update(['deleted_at' => now(), 'status' => 'CANCELLED', 'updated_at' => now()]);

        return response()->json(['deleted' => true]);
    }

    public function submitScorecard(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate([
            'recommendation' => ['required', 'in:'.implode(',', array_keys(self::RECOMMENDATION))], 'notes' => ['sometimes', 'nullable', 'string', 'max:4000'],
            'ratings' => ['required', 'array', 'min:1', 'max:15'], 'ratings.*.competency' => ['required', 'string', 'max:80'],
            'ratings.*.weight' => ['sometimes', 'integer', 'min:1', 'max:10'], 'ratings.*.score' => ['required', 'integer', 'min:1', 'max:5'],
            'ratings.*.note' => ['sometimes', 'nullable', 'string', 'max:500'],
        ]);
        $row = $this->interviewOr404($request, $id);
        $auth = $this->auth($request);
        if (! in_array($auth->userId, self::ids($row->panelist_ids), true)) {
            throw ApiProblem::forbidden('You are not on this panel');
        }
        if ($row->status === 'CANCELLED') {
            throw ApiProblem::badRequest('This interview was cancelled');
        }
        DB::transaction(function () use ($dto, $auth, $id) {
            $existing = DB::table('interview_scorecards')->where('interview_id', $id)->where('panelist_id', $auth->userId)->first();
            $values = ['recommendation' => $dto['recommendation'], 'notes' => isset($dto['notes']) ? trim($dto['notes']) : null,
                'submitted_at' => now(), 'updated_at' => now()];
            if ($existing) {
                $cardId = $existing->id;
                DB::table('scorecard_ratings')->where('scorecard_id', $cardId)->delete();
                DB::table('interview_scorecards')->where('id', $cardId)->update($values);
            } else {
                $cardId = (string) Str::uuid();
                DB::table('interview_scorecards')->insert($values + ['id' => $cardId, 'tenant_id' => $auth->tenantId, 'interview_id' => $id, 'panelist_id' => $auth->userId]);
            }
            DB::table('scorecard_ratings')->insert(array_map(fn ($r) => ['id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId,
                'scorecard_id' => $cardId, 'competency' => trim($r['competency']), 'weight' => $r['weight'] ?? 1, 'score' => $r['score'],
                'note' => isset($r['note']) ? trim($r['note']) : null], $dto['ratings']));
        });

        return response()->json($this->interviewDetail($request, $id));
    }

    private function interviewDto(Request $request): array
    {
        $dto = $request->validate([
            'applicationId' => ['sometimes', 'nullable', 'uuid'], 'candidateId' => ['required', 'uuid'],
            'round' => ['sometimes', 'integer', 'min:1', 'max:20'], 'kind' => ['sometimes', 'string', 'max:60'],
            'mode' => ['sometimes', 'in:ONLINE,IN_PERSON,PHONE'], 'scheduledAt' => ['required', 'date'],
            'durationMinutes' => ['sometimes', 'integer', 'min:5', 'max:480'], 'meetingUrl' => ['sometimes', 'nullable', 'url', 'max:500'],
            'panelistIds' => ['required', 'array', 'min:1', 'max:10'], 'panelistIds.*' => ['uuid'],
        ]);
        $everyone = array_values(array_unique([$dto['candidateId'], ...$dto['panelistIds']]));
        if (count($this->members($request, $everyone)) !== count($everyone)) {
            throw ApiProblem::badRequest('Everyone on an interview must belong to this institute');
        }

        return $dto;
    }

    private function interviewColumns(array $dto): array
    {
        $kind = trim((string) ($dto['kind'] ?? ''));

        return ['candidate_id' => $dto['candidateId'], 'round' => $dto['round'] ?? 1, 'kind' => $kind === '' ? 'technical' : $kind,
            'mode' => $dto['mode'] ?? 'ONLINE', 'scheduled_at' => CarbonImmutable::parse($dto['scheduledAt'])->utc(),
            'duration_minutes' => $dto['durationMinutes'] ?? 45, 'meeting_url' => isset($dto['meetingUrl']) ? trim($dto['meetingUrl']) : null,
            'panelist_ids' => json_encode(array_values($dto['panelistIds']))];
    }

    private function interviewRows(Request $request)
    {
        return $this->scoped($request, 'interviews')->leftJoin('job_posts', 'job_posts.id', '=', 'interviews.job_post_id')
            ->select('interviews.*', 'job_posts.title as job_title', 'job_posts.company');
    }

    private function interviewOr404(Request $request, string $id): object
    {
        return $this->interviewRows($request)->where('interviews.id', $id)->first() ?? throw ApiProblem::notFound('Interview not found');
    }

    private function interviewDetail(Request $request, string $id): array
    {
        return $this->presentInterviews($request, collect([$this->interviewOr404($request, $id)]))[0];
    }

    private function presentInterviews(Request $request, Collection $rows): array
    {
        $auth = $this->auth($request);
        $mayReadPanel = Permission::allows('interview.scorecard.view', $auth->grants, $auth->denies);
        $cards = DB::table('interview_scorecards')->whereIn('interview_id', $rows->pluck('id'))->orderBy('submitted_at')->get();
        $ratings = DB::table('scorecard_ratings')->whereIn('scorecard_id', $cards->pluck('id'))->get()->groupBy('scorecard_id');
        $cards = $cards->map(function ($c) use ($ratings) {
            $c->ratings = ($ratings[$c->id] ?? collect())->map(fn ($r) => ['competency' => $r->competency, 'weight' => (int) $r->weight,
                'score' => (int) $r->score, 'note' => $r->note])->values()->all();

            return $c;
        })->groupBy('interview_id');
        $people = $this->members($request, $rows->flatMap(fn ($r) => [$r->candidate_id, ...self::ids($r->panelist_ids)])
            ->merge($cards->flatten(1)->pluck('panelist_id'))->unique()->values()->all());

        return $rows->map(function ($r) use ($cards, $people, $auth, $mayReadPanel) {
            $all = $cards[$r->id] ?? collect();
            $mine = $all->where('panelist_id', $auth->userId);
            $panel = self::ids($r->panelist_ids);

            return ['id' => $r->id, 'applicationId' => $r->application_id, 'jobPostId' => $r->job_post_id, 'jobTitle' => $r->job_title,
                'company' => $r->company, 'candidateId' => $r->candidate_id, 'candidateName' => $people[$r->candidate_id]->name ?? null,
                'round' => (int) $r->round, 'kind' => $r->kind, 'mode' => $r->mode, 'scheduledAt' => Iso::from($r->scheduled_at),
                'durationMinutes' => (int) $r->duration_minutes, 'meetingUrl' => $r->meeting_url, 'panelistIds' => $panel,
                'panelistNames' => array_map(fn ($id) => $people[$id]->name ?? '—', $panel), 'status' => $r->status,
                'scorecards' => ($mayReadPanel ? $all : $mine)->map(fn ($c) => ['id' => $c->id, 'panelistId' => $c->panelist_id,
                    'panelistName' => $people[$c->panelist_id]->name ?? null, 'recommendation' => $c->recommendation, 'notes' => $c->notes,
                    'score' => self::scorecardScore($c->ratings), 'ratings' => $c->ratings, 'submittedAt' => Iso::from($c->submitted_at)])->values()->all(),
                'awaitingMine' => in_array($auth->userId, $panel, true) && $mine->isEmpty(),
                'aggregate' => $mayReadPanel ? self::panelAggregate($all->map(fn ($c) => ['recommendation' => $c->recommendation, 'ratings' => $c->ratings])->all(), count($panel)) : null];
        })->values()->all();
    }

    // ---- shared ---------------------------------------------------------------------------

    private function isStaff(Request $request): bool
    {
        $auth = $this->auth($request);

        return Permission::allows('placement.job.update', $auth->grants, $auth->denies);
    }

    /** Active members of this institute, by id: {name, email}. */
    private function members(Request $request, array $ids): Collection
    {
        return DB::table('users')->join('user_tenant_memberships as m', 'm.user_id', '=', 'users.id')
            ->where('m.tenant_id', $this->auth($request)->tenantId)->where('m.status', 'ACTIVE')->whereNull('m.deleted_at')
            ->whereIn('users.id', $ids)->get(['users.id', 'users.name', 'users.email'])->keyBy('id');
    }

    private function courseTitles(Request $request, array $ids): Collection
    {
        return $ids ? $this->scoped($request, 'courses')->whereIn('id', $ids)->pluck('title', 'id') : collect();
    }

    private static function ids(?string $json): array
    {
        return array_values(json_decode($json ?? '[]', true) ?: []);
    }

    // ---- pure rules (contracts/placement) -------------------------------------------------

    public static function scorecardScore(array $ratings): float|int|null
    {
        $weight = array_sum(array_column($ratings, 'weight'));
        if ($weight === 0) {
            return null;
        }
        $total = array_sum(array_map(fn ($r) => $r['weight'] * $r['score'], $ratings));

        return self::num(floor($total / $weight * 10 + 0.5) / 10);
    }

    public static function panelAggregate(array $cards, int $expected): array
    {
        if (! $cards) {
            return ['score' => null, 'recommendation' => null, 'submitted' => 0, 'expected' => $expected];
        }
        $scores = array_values(array_filter(array_map(fn ($c) => self::scorecardScore($c['ratings']), $cards), fn ($s) => $s !== null));
        $score = $scores ? self::num(floor(array_sum($scores) / count($scores) * 10 + 0.5) / 10) : null;
        $mean = array_sum(array_map(fn ($c) => self::RECOMMENDATION[$c['recommendation']], $cards)) / count($cards);
        $rounded = (int) ceil($mean - 0.5);

        return ['score' => $score, 'recommendation' => array_search($rounded, self::RECOMMENDATION, true) ?: null, 'submitted' => count($cards), 'expected' => $expected];
    }

    public static function eligibility(object $job, array $courseIds, float|int|null $percent, CarbonImmutable $now): string
    {
        if ($job->status !== 'OPEN' || ($job->closes_at && CarbonImmutable::parse($job->closes_at, 'UTC')->lt($now))) {
            return 'CLOSED';
        }
        $eligible = self::ids($job->eligible_course_ids);
        if ($eligible && ! array_intersect($eligible, $courseIds)) {
            return 'COURSE';
        }
        if ($job->min_percent !== null) {
            if ($percent === null) {
                return 'UNMARKED';
            }
            if ($percent < (int) $job->min_percent) {
                return 'MARKS';
            }
        }

        return 'OK';
    }

    public static function candidatePercent(array $courses): float|int|null
    {
        $marked = array_filter($courses, fn ($c) => $c['percent'] !== null && $c['outOf'] > 0);
        $outOf = array_sum(array_column($marked, 'outOf'));
        if (! $marked || $outOf <= 0) {
            return null;
        }

        return self::num(floor(array_sum(array_column($marked, 'total')) / $outOf * 1000 + 0.5) / 10);
    }

    public static function placementFunnel(array $apps): array
    {
        $reached = array_fill_keys(self::FUNNEL, 0);
        $rejected = 0;
        $withdrawn = 0;
        foreach ($apps as $a) {
            $rejected += $a['stage'] === 'REJECTED' ? 1 : 0;
            $withdrawn += $a['stage'] === 'WITHDRAWN' ? 1 : 0;
            $furthest = array_search($a['furthest'], self::FUNNEL, true);
            if ($furthest === false) {
                continue;
            }
            foreach (array_slice(self::FUNNEL, 0, $furthest + 1) as $stage) {
                $reached[$stage]++;
            }
        }
        $applied = $reached['APPLIED'];

        return ['stages' => array_map(fn ($s) => ['stage' => $s, 'reached' => $reached[$s]], self::FUNNEL), 'rejected' => $rejected,
            'withdrawn' => $withdrawn, 'placementRate' => $applied === 0 ? null : (int) floor($reached['JOINED'] / $applied * 100 + 0.5)];
    }

    public static function furthestStage(string $previous, string $next): string
    {
        $p = array_search($previous, self::FUNNEL, true);
        $n = array_search($next, self::FUNNEL, true);
        if ($n === false) {
            return $previous;
        }
        if ($p === false) {
            return $next;
        }

        return $n > $p ? $next : $previous;
    }

    private static function num(float $v): float|int
    {
        return floor($v) == $v ? (int) $v : $v;
    }
}
