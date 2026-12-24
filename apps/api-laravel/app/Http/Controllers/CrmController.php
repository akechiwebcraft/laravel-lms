<?php

namespace App\Http\Controllers;

use App\Http\Controllers\Concerns\HandlesAttachments;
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
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Admissions CRM (port of modules/crm): pipelines and stages, enquiries (leads) with duplicate
 * detection, round-robin assignment rules, activities, follow-ups, merge, CSV import/export,
 * applications with documents and conversion to an enrolment, and the public enquiry form.
 *
 * Not ported: notifications and webhooks (no notification module yet), custom-field
 * validation (values are kept as given), and inviting an applicant who has no account —
 * that needs the invitations module, so it answers 501 rather than pretending.
 */
class CrmController extends Controller
{
    use HandlesAttachments;

    private const SOURCES = 'WEB,PHONE,WALK_IN,REFERRAL,IMPORT,API,SOCIAL,EVENT,OTHER';

    private const STAGE_KINDS = 'OPEN,WON,LOST';

    private const DEFAULT_STAGES = [
        ['New enquiry', 'OPEN', 10], ['Contacted', 'OPEN', 30], ['Counselled', 'OPEN', 60],
        ['Admitted', 'WON', 100], ['Not proceeding', 'LOST', 0],
    ];

    private const APP_STATUSES = 'SUBMITTED,UNDER_REVIEW,ACCEPTED,REJECTED,WITHDRAWN,INVITED,ENROLLED';

    // ---- pipelines ------------------------------------------------------------------------

    public function pipelines(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'pipelines')->orderByDesc('is_default')->orderBy('name')->get();

        return response()->json(['items' => $rows->map(fn ($p) => $this->presentPipeline($request, $p))->values()->all()]);
    }

    public function summary(Request $request, string $id): JsonResponse
    {
        $p = $this->findOr404($request, 'pipelines', $id, 'Pipeline not found');
        $stages = $this->stagesOf($request, $p->id);
        $counts = $this->leadCounts($request, $stages->pluck('id')->all());
        $list = $stages->map(fn ($s) => ['id' => $s->id, 'name' => $s->name, 'kind' => $s->kind, 'count' => $counts[$s->id] ?? 0])->values();
        $total = fn ($kind) => $list->where('kind', $kind)->sum('count');
        $won = $total('WON');
        $lost = $total('LOST');

        return response()->json(['pipelineId' => $id, 'stages' => $list->all(), 'open' => $total('OPEN'), 'won' => $won, 'lost' => $lost,
            'conversionPercent' => $won + $lost === 0 ? null : (int) floor($won / ($won + $lost) * 100 + 0.5)]);
    }

    public function storePipeline(Request $request): JsonResponse
    {
        $dto = $this->pipelineDto($request);
        $auth = $this->auth($request);
        $id = (string) Str::uuid();
        DB::transaction(function () use ($request, $dto, $auth, $id) {
            if ($dto['isDefault']) {
                $this->scoped($request, 'pipelines')->update(['is_default' => 0]);
            }
            DB::table('pipelines')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'name' => $dto['name'],
                'is_default' => $dto['isDefault'] ? 1 : 0, 'created_by' => $auth->userId, 'updated_at' => now()]);
            foreach ($dto['stages'] as $i => $s) {
                $this->insertStage($auth->tenantId, $id, $s, $i);
            }
        });

        return response()->json($this->presentPipeline($request, $this->findOr404($request, 'pipelines', $id, 'Pipeline not found')), 201);
    }

    public function updatePipeline(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'pipelines', $id, 'Pipeline not found');
        $dto = $this->pipelineDto($request);
        $existing = $this->stagesOf($request, $id);
        $kept = collect($dto['stages'])->pluck('id')->filter()->all();
        foreach ($kept as $stageId) {
            if (! $existing->contains('id', $stageId)) {
                throw ApiProblem::badRequest('One of those stages does not belong to this pipeline');
            }
        }
        $removed = $existing->reject(fn ($s) => in_array($s->id, $kept, true));
        if ($removed->isNotEmpty()) {
            $counts = $this->leadCounts($request, $removed->pluck('id')->all());
            $occupied = $removed->filter(fn ($s) => ($counts[$s->id] ?? 0) > 0);
            if ($occupied->isNotEmpty()) {
                $names = $occupied->map(fn ($s) => "“{$s->name}” (".$counts[$s->id].')')->implode(', ');
                throw ApiProblem::conflict("Move the leads out of {$names} before removing ".($occupied->count() === 1 ? 'that stage' : 'those stages'));
            }
        }
        $tenantId = $this->auth($request)->tenantId;
        DB::transaction(function () use ($request, $dto, $id, $removed, $tenantId) {
            if ($dto['isDefault']) {
                $this->scoped($request, 'pipelines')->where('id', '!=', $id)->update(['is_default' => 0]);
            }
            foreach ($dto['stages'] as $i => $s) {
                if (! empty($s['id'])) {
                    DB::table('pipeline_stages')->where('id', $s['id'])->update(['name' => $s['name'], 'kind' => $s['kind'],
                        'position' => $i, 'probability' => $s['probability'], 'updated_at' => now()]);
                } else {
                    $this->insertStage($tenantId, $id, $s, $i);
                }
            }
            DB::table('pipeline_stages')->whereIn('id', $removed->pluck('id'))->delete();
            DB::table('pipelines')->where('id', $id)->update(['name' => $dto['name'], 'is_default' => $dto['isDefault'] ? 1 : 0, 'updated_at' => now()]);
        });

        return response()->json($this->presentPipeline($request, $this->findOr404($request, 'pipelines', $id, 'Pipeline not found')));
    }

    private function pipelineDto(Request $request): array
    {
        $dto = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'isDefault' => ['sometimes', 'boolean'],
            'stages' => ['required', 'array', 'min:1', 'max:20'],
            'stages.*.id' => ['sometimes', 'uuid'],
            'stages.*.name' => ['required', 'string', 'max:60'],
            'stages.*.kind' => ['sometimes', 'in:'.self::STAGE_KINDS],
            'stages.*.probability' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100'],
        ]);
        $stages = array_map(fn ($s) => ['id' => $s['id'] ?? null, 'name' => trim($s['name']), 'kind' => $s['kind'] ?? 'OPEN',
            'probability' => $s['probability'] ?? null], $dto['stages']);
        $errors = [];
        if (trim($dto['name']) === '') {
            $errors['name'] = 'Give the pipeline a name';
        }
        foreach ($stages as $i => $s) {
            if ($s['name'] === '') {
                $errors["stages.{$i}.name"] = 'Give the stage a name';
            }
        }
        $names = array_map(fn ($s) => mb_strtolower($s['name']), $stages);
        if (count(array_unique($names)) !== count($names)) {
            $errors['stages'] = 'Two stages have the same name';
        } elseif (! in_array('OPEN', array_column($stages, 'kind'), true)) {
            $errors['stages'] = 'A pipeline needs at least one open stage for new leads to land in';
        }
        if ($errors) {
            throw ValidationException::withMessages($errors);
        }

        return ['name' => trim($dto['name']), 'isDefault' => (bool) ($dto['isDefault'] ?? false), 'stages' => $stages];
    }

    private function insertStage(string $tenantId, string $pipelineId, array $s, int $position): void
    {
        DB::table('pipeline_stages')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'pipeline_id' => $pipelineId,
            'name' => $s['name'], 'kind' => $s['kind'], 'position' => $position, 'probability' => $s['probability'], 'updated_at' => now()]);
    }

    private function stagesOf(Request $request, string $pipelineId): Collection
    {
        return $this->scoped($request, 'pipeline_stages', false)->where('pipeline_id', $pipelineId)->orderBy('position')->get();
    }

    /** Live, unmerged leads per stage. */
    private function leadCounts(Request $request, array $stageIds): array
    {
        return $this->liveLeads($request)->whereIn('stage_id', $stageIds)->groupBy('stage_id')
            ->selectRaw('stage_id, COUNT(*) as n')->pluck('n', 'stage_id')->map(fn ($n) => (int) $n)->all();
    }

    private function presentPipeline(Request $request, object $p): array
    {
        $stages = $this->stagesOf($request, $p->id);
        $counts = $this->leadCounts($request, $stages->pluck('id')->all());

        return ['id' => $p->id, 'name' => $p->name, 'isDefault' => (bool) $p->is_default,
            'stages' => $stages->map(fn ($s) => ['id' => $s->id, 'name' => $s->name, 'kind' => $s->kind, 'position' => (int) $s->position,
                'probability' => $s->probability === null ? null : (int) $s->probability, 'leadCount' => $counts[$s->id] ?? 0])->values()->all()];
    }

    /** The default pipeline, any pipeline, or a new "Admissions" one with the standard stages. */
    private function ensureDefault(string $tenantId, ?string $actorId): object
    {
        $q = fn () => DB::table('pipelines')->where('tenant_id', $tenantId)->whereNull('deleted_at');
        $found = $q()->where('is_default', 1)->first() ?? $q()->orderByDesc('is_default')->orderBy('name')->first();
        if ($found) {
            return $found;
        }
        $id = (string) Str::uuid();
        DB::table('pipelines')->insert(['id' => $id, 'tenant_id' => $tenantId, 'name' => 'Admissions', 'is_default' => 1,
            'created_by' => $actorId, 'updated_at' => now()]);
        foreach (self::DEFAULT_STAGES as $i => [$name, $kind, $probability]) {
            $this->insertStage($tenantId, $id, ['name' => $name, 'kind' => $kind, 'probability' => $probability], $i);
        }

        return $q()->where('id', $id)->first();
    }

    /** @return array{id: string, pipelineId: string} */
    private function resolveStage(string $tenantId, ?string $pipelineId, ?string $stageId, ?string $actorId): array
    {
        if ($stageId) {
            $stage = DB::table('pipeline_stages')->where('tenant_id', $tenantId)->where('id', $stageId)->first()
                ?? throw ApiProblem::notFound('Stage not found');
            if ($pipelineId && $stage->pipeline_id !== $pipelineId) {
                throw ApiProblem::badRequest('That stage belongs to a different pipeline');
            }

            return ['id' => $stage->id, 'pipelineId' => $stage->pipeline_id];
        }
        $pipeline = $pipelineId
            ? (DB::table('pipelines')->where('tenant_id', $tenantId)->where('id', $pipelineId)->whereNull('deleted_at')->first() ?? throw ApiProblem::notFound('Pipeline not found'))
            : $this->ensureDefault($tenantId, $actorId);
        $first = DB::table('pipeline_stages')->where('tenant_id', $tenantId)->where('pipeline_id', $pipeline->id)->where('kind', 'OPEN')->orderBy('position')->first();
        if (! $first) {
            throw ApiProblem::badRequest('That pipeline has no open stage for a new enquiry to land in');
        }

        return ['id' => $first->id, 'pipelineId' => $pipeline->id];
    }

    // ---- leads ----------------------------------------------------------------------------

    public function leads(Request $request): JsonResponse
    {
        $f = $this->leadFilter($request, 25);
        $q = $this->filteredLeads($request, $f);
        $total = (clone $q)->count();
        $rows = $q->orderByDesc('leads.updated_at')->offset(($f['page'] - 1) * $f['pageSize'])->limit($f['pageSize'])->get();

        return response()->json(['items' => $this->presentLeads($request, $rows), 'total' => $total, 'page' => $f['page'], 'pageSize' => $f['pageSize']]);
    }

    public function export(Request $request)
    {
        $rows = $this->filteredLeads($request, $this->leadFilter($request, 25))->orderByDesc('leads.created_at')->limit(5000)->get();
        $owners = $this->memberNames($request, $rows->pluck('owner_id')->filter()->unique()->all());
        $courses = DB::table('courses')->whereIn('id', $rows->pluck('course_id')->filter()->unique())->pluck('title', 'id');
        $stages = DB::table('pipeline_stages')->whereIn('id', $rows->pluck('stage_id')->unique())->pluck('name', 'id');
        $csv = self::toCsv(['Name', 'Email', 'Phone', 'Source', 'Stage', 'Owner', 'Course', 'Created'], $rows->map(fn ($r) => [
            $r->name, $r->email ?? '', $r->phone ?? '', $r->source, $stages[$r->stage_id] ?? '', $r->owner_id ? ($owners[$r->owner_id] ?? '') : '',
            $r->course_id ? ($courses[$r->course_id] ?? '') : '', Iso::from($r->created_at),
        ])->all());

        return response($csv, 200, ['Content-Type' => 'text/csv; charset=utf-8', 'Content-Disposition' => 'attachment; filename="enquiries.csv"']);
    }

    public function showLead(Request $request, string $id): JsonResponse
    {
        return response()->json($this->leadDetail($request, $id));
    }

    public function storeLead(Request $request): JsonResponse
    {
        $dto = $request->validate($this->leadRules(true) + [
            'pipelineId' => ['sometimes', 'uuid'], 'stageId' => ['sometimes', 'uuid'], 'ownerId' => ['sometimes', 'nullable', 'uuid'],
        ]);
        $dto = self::trimmed($dto);
        if (empty($dto['email']) && empty($dto['phone'])) {
            throw ValidationException::withMessages(['email' => 'A lead needs an email address or a phone number — otherwise nobody can follow it up']);
        }
        $auth = $this->auth($request);
        $stage = $this->resolveStage($auth->tenantId, $dto['pipelineId'] ?? null, $dto['stageId'] ?? null, $auth->userId);
        $this->assertCourseAndBranch($request, $dto);
        if (! empty($dto['ownerId']) && ! $this->isMember($auth->tenantId, $dto['ownerId'])) {
            throw ApiProblem::badRequest('That person is not an active member of this institute');
        }
        $source = $dto['source'] ?? 'OTHER';
        $ownerId = $dto['ownerId'] ?? $this->autoAssign($auth->tenantId, $dto['courseId'] ?? null, $dto['branchId'] ?? null, $source);
        $id = $this->insertLead($auth->tenantId, $dto + ['source' => $source, 'ownerId' => $ownerId], $stage, $auth->userId);
        if ($ownerId) {
            $this->recordAssignment($auth->tenantId, $id, $dto['name'], $ownerId, $auth->userId);
        }

        return response()->json($this->presentLeads($request, $this->leadRows($request)->where('leads.id', $id)->get())[0], 201);
    }

    public function updateLead(Request $request, string $id): JsonResponse
    {
        $this->requireLead($request, $id);
        $dto = self::trimmed($request->validate($this->leadRules(false)));
        $this->assertCourseAndBranch($request, $dto);
        $map = ['name' => 'name', 'source' => 'source', 'sourceDetail' => 'source_detail', 'courseId' => 'course_id', 'branchId' => 'branch_id', 'notes' => 'notes'];
        $values = [];
        foreach ($map as $key => $column) {
            if (array_key_exists($key, $dto)) {
                $values[$column] = $dto[$key];
            }
        }
        if (array_key_exists('email', $dto)) {
            $values += ['email' => $dto['email'], 'email_normalized' => self::normalizeEmail($dto['email'])];
        }
        if (array_key_exists('phone', $dto)) {
            $values += ['phone' => $dto['phone'], 'phone_normalized' => self::normalizePhone($dto['phone'])];
        }
        if (array_key_exists('nextFollowUpAt', $dto)) {
            $values['next_follow_up_at'] = self::at($dto['nextFollowUpAt']);
        }
        if (array_key_exists('customFields', $dto)) {
            $values['custom_fields'] = json_encode((object) $dto['customFields']);
        }
        DB::table('leads')->where('id', $id)->update($values + ['updated_at' => now()]);

        return response()->json($this->presentLeads($request, $this->leadRows($request)->where('leads.id', $id)->get())[0]);
    }

    public function move(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['stageId' => ['required', 'uuid'], 'lostReason' => ['sometimes', 'nullable', 'string', 'max:500']]);
        $this->moveLead($request, $id, $dto['stageId'], isset($dto['lostReason']) ? trim($dto['lostReason']) : null);

        return response()->json($this->presentLeads($request, $this->leadRows($request)->where('leads.id', $id)->get())[0]);
    }

    public function assign(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['ownerId' => ['present', 'nullable', 'uuid']]);
        $this->assignLead($request, $id, $dto['ownerId']);

        return response()->json($this->presentLeads($request, $this->leadRows($request)->where('leads.id', $id)->get())[0]);
    }

    public function destroyLead(Request $request, string $id): JsonResponse
    {
        $this->requireLead($request, $id);
        DB::table('leads')->where('id', $id)->update(['deleted_at' => now(), 'updated_at' => now()]);

        return response()->json(null);
    }

    public function bulk(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:500'], 'ids.*' => ['uuid'],
            'action' => ['required', 'array'], 'action.action' => ['required', 'in:assign,move,delete'],
            'action.ownerId' => ['exclude_unless:action.action,assign', 'present', 'nullable', 'uuid'],
            'action.stageId' => ['exclude_unless:action.action,move', 'required', 'uuid'],
            'action.lostReason' => ['exclude_unless:action.action,move', 'sometimes', 'nullable', 'string', 'max:500'],
        ]);
        $action = $dto['action']['action'];
        $required = ['assign' => 'crm.lead.assign', 'move' => 'crm.lead.update', 'delete' => 'crm.lead.delete'][$action];
        $auth = $this->auth($request);
        if (! Permission::allows($required, $auth->grants, $auth->denies)) {
            throw ApiProblem::forbidden("This action needs {$required}");
        }
        $succeeded = 0;
        $failed = [];
        foreach ($dto['ids'] as $id) {
            try {
                match ($action) {
                    'assign' => $this->assignLead($request, $id, $dto['action']['ownerId']),
                    'move' => $this->moveLead($request, $id, $dto['action']['stageId'], $dto['action']['lostReason'] ?? null),
                    'delete' => $this->requireLead($request, $id) && DB::table('leads')->where('id', $id)->update(['deleted_at' => now(), 'updated_at' => now()]),
                };
                $succeeded++;
            } catch (ApiProblem $e) {
                $failed[] = ['id' => $id, 'reason' => $e->detail];
            }
        }

        return response()->json(['succeeded' => $succeeded, 'failed' => $failed]);
    }

    public function merge(Request $request): JsonResponse
    {
        $dto = $request->validate(['primaryId' => ['required', 'uuid'], 'duplicateIds' => ['required', 'array', 'min:1', 'max:10'], 'duplicateIds.*' => ['uuid']]);
        if (in_array($dto['primaryId'], $dto['duplicateIds'], true)) {
            throw ApiProblem::badRequest('A lead cannot be merged into itself');
        }
        $auth = $this->auth($request);
        DB::transaction(function () use ($request, $dto, $auth) {
            $primary = $this->requireLead($request, $dto['primaryId']);
            $email = $primary->email;
            $phone = $primary->phone;
            $courseId = $primary->course_id;
            $notes = $primary->notes;
            foreach (array_unique($dto['duplicateIds']) as $dupId) {
                $dup = $this->scoped($request, 'leads')->where('id', $dupId)->first() ?? throw ApiProblem::notFound('One of those leads no longer exists');
                if ($dup->merged_into_id) {
                    throw ApiProblem::conflict('One of those leads has already been merged');
                }
                $email ??= $dup->email;
                $phone ??= $dup->phone;
                $courseId ??= $dup->course_id;
                $notes = implode("\n\n", array_filter([$notes, $dup->notes])) ?: null;
                foreach (['lead_activities', 'follow_up_tasks', 'applications'] as $table) {
                    DB::table($table)->where('tenant_id', $auth->tenantId)->where('lead_id', $dupId)->update(['lead_id' => $dto['primaryId']]);
                }
                DB::table('leads')->where('id', $dupId)->update(['merged_into_id' => $dto['primaryId'], 'updated_at' => now()]);
                DB::table('lead_merges')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'primary_lead_id' => $dto['primaryId'],
                    'merged_lead_id' => $dupId, 'merged_by' => $auth->userId]);
            }
            DB::table('leads')->where('id', $dto['primaryId'])->update(['email' => $email, 'phone' => $phone, 'course_id' => $courseId, 'notes' => $notes,
                'email_normalized' => self::normalizeEmail($email), 'phone_normalized' => self::normalizePhone($phone), 'updated_at' => now()]);
            $this->syncNextFollowUp($dto['primaryId']);
        });

        return response()->json($this->leadDetail($request, $dto['primaryId']));
    }

    public function import(Request $request): JsonResponse
    {
        $file = $request->file('file');
        if (! $file || ! $file->isValid()) {
            throw ApiProblem::badRequest('Attach a CSV file to import');
        }
        [$rows, $errors] = self::parseImportCsv((string) file_get_contents($file->getRealPath()));
        if (count($rows) > 5000) {
            throw ApiProblem::badRequest('That file has '.count($rows).' rows — import at most 5000 at a time');
        }
        $auth = $this->auth($request);
        $stage = $this->resolveStage($auth->tenantId, null, null, $auth->userId);
        $existing = $this->candidates($request, array_filter(array_map(fn ($r) => self::normalizeEmail($r['email']), $rows)),
            array_filter(array_map(fn ($r) => self::normalizePhone($r['phone']), $rows)));
        $dupes = 0;
        DB::transaction(function () use ($rows, $existing, $auth, $stage, &$dupes) {
            foreach ($rows as $r) {
                $e = self::normalizeEmail($r['email']);
                $p = self::normalizePhone($r['phone']);
                if ($existing->contains(fn ($c) => ($e !== null && $c->email_normalized === $e) || ($p !== null && $c->phone_normalized === $p))) {
                    $dupes++;
                }
                $this->insertLead($auth->tenantId, ['name' => $r['name'], 'email' => $r['email'], 'phone' => $r['phone'], 'source' => 'IMPORT',
                    'sourceDetail' => $r['sourceDetail']], $stage, $auth->userId);
            }
        });

        return response()->json(['created' => count($rows), 'possibleDuplicates' => $dupes, 'errors' => $errors]);
    }

    public function logActivity(Request $request, string $id): JsonResponse
    {
        $this->requireLead($request, $id);
        $dto = $request->validate([
            'kind' => ['required', 'in:NOTE,CALL,EMAIL,MEETING,WHATSAPP,SMS'],
            'body' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'durationMinutes' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:1440'],
            'occurredAt' => ['sometimes', 'date'],
        ]);
        $auth = $this->auth($request);
        $at = isset($dto['occurredAt']) ? self::at($dto['occurredAt']) : CarbonImmutable::now();
        $actId = $this->activity($auth->tenantId, $id, $dto['kind'], $auth->userId, ['body' => isset($dto['body']) ? trim($dto['body']) : null,
            'duration_minutes' => $dto['durationMinutes'] ?? null, 'occurred_at' => $at]);

        return response()->json(['id' => $actId, 'kind' => $dto['kind'], 'body' => isset($dto['body']) ? trim($dto['body']) : null,
            'fromStageName' => null, 'toStageName' => null, 'durationMinutes' => $dto['durationMinutes'] ?? null, 'occurredAt' => Iso::from($at),
            'actorName' => $this->memberNames($request, [$auth->userId])[$auth->userId] ?? null], 201);
    }

    // ---- follow-ups -----------------------------------------------------------------------

    public function tasks(Request $request): JsonResponse
    {
        $q = $request->validate(['assignedTo' => ['sometimes', 'uuid'], 'leadId' => ['sometimes', 'uuid'], 'includeCompleted' => ['sometimes'],
            'page' => ['sometimes', 'integer', 'min:1'], 'pageSize' => ['sometimes', 'integer', 'min:1', 'max:100']]);
        $page = (int) ($q['page'] ?? 1);
        $size = (int) ($q['pageSize'] ?? 50);
        $query = $this->taskRows($request, $q['assignedTo'] ?? null, $q['leadId'] ?? null, self::bool($q['includeCompleted'] ?? false));
        $total = (clone $query)->count();
        $items = $this->presentTasks($request, $query->offset(($page - 1) * $size)->limit($size)->get());

        return response()->json(['items' => $items, 'total' => $total,
            'overdue' => count(array_filter($items, fn ($t) => $t['state'] === 'OVERDUE')),
            'dueToday' => count(array_filter($items, fn ($t) => $t['state'] === 'DUE_TODAY'))]);
    }

    public function storeTask(Request $request, string $id): JsonResponse
    {
        $lead = $this->requireLead($request, $id);
        $dto = $request->validate(['title' => ['required', 'string', 'max:200'], 'dueAt' => ['required', 'date'], 'assignedTo' => ['sometimes', 'nullable', 'uuid']]);
        if (trim($dto['title']) === '') {
            throw ValidationException::withMessages(['title' => 'Say what needs doing']);
        }
        $auth = $this->auth($request);
        $assignee = $dto['assignedTo'] ?? $lead->owner_id ?? $auth->userId;
        if (! $this->isMember($auth->tenantId, $assignee)) {
            throw ApiProblem::badRequest('That person is not an active member of this institute');
        }
        $taskId = (string) Str::uuid();
        DB::table('follow_up_tasks')->insert(['id' => $taskId, 'tenant_id' => $auth->tenantId, 'lead_id' => $id, 'title' => trim($dto['title']),
            'due_at' => self::at($dto['dueAt']), 'assigned_to' => $assignee, 'created_by' => $auth->userId, 'updated_at' => now()]);
        $this->syncNextFollowUp($id);
        if ($assignee !== $auth->userId) {
            app(\App\Services\Notifier::class)->notify($auth->tenantId, $assignee, 'crm.task.assigned',
                ['leadName' => $lead->name, 'title' => trim($dto['title'])], "/crm/leads/{$id}");
        }

        return response()->json($this->presentTasks($request, $this->taskRows($request, null, null, true)->where('follow_up_tasks.id', $taskId)->get())[0], 201);
    }

    public function updateTask(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['completed' => ['required', 'boolean']]);
        $task = $this->scoped($request, 'follow_up_tasks')->where('id', $id)->first() ?? throw ApiProblem::notFound('Follow-up not found');
        $auth = $this->auth($request);
        DB::table('follow_up_tasks')->where('id', $id)->update(['completed_at' => $dto['completed'] ? now() : null,
            'completed_by' => $dto['completed'] ? $auth->userId : null, 'updated_at' => now()]);
        $this->syncNextFollowUp($task->lead_id);

        return response()->json($this->presentTasks($request, $this->taskRows($request, null, null, true)->where('follow_up_tasks.id', $id)->get())[0]);
    }

    private function taskRows(Request $request, ?string $assignedTo, ?string $leadId, bool $includeCompleted)
    {
        return $this->scoped($request, 'follow_up_tasks')->join('leads', 'leads.id', '=', 'follow_up_tasks.lead_id')
            ->whereNull('leads.deleted_at')->whereNull('leads.merged_into_id')
            ->when($assignedTo, fn ($q, $v) => $q->where('follow_up_tasks.assigned_to', $v))
            ->when($leadId, fn ($q, $v) => $q->where('follow_up_tasks.lead_id', $v))
            ->when(! $includeCompleted, fn ($q) => $q->whereNull('follow_up_tasks.completed_at'))
            ->orderByRaw('follow_up_tasks.completed_at IS NOT NULL, follow_up_tasks.completed_at')->orderBy('follow_up_tasks.due_at')
            ->select('follow_up_tasks.*', 'leads.name as lead_name');
    }

    private function presentTasks(Request $request, Collection $rows): array
    {
        $names = $this->memberNames($request, $rows->pluck('assigned_to')->filter()->unique()->all());
        $now = CarbonImmutable::now('UTC');

        return $rows->map(fn ($t) => [
            'id' => $t->id, 'leadId' => $t->lead_id, 'leadName' => $t->lead_name, 'title' => $t->title, 'dueAt' => Iso::from($t->due_at),
            'assignedTo' => $t->assigned_to, 'assigneeName' => $t->assigned_to ? ($names[$t->assigned_to] ?? null) : null,
            'completedAt' => Iso::from($t->completed_at), 'state' => self::followUpState($t->due_at, $t->completed_at, $now),
        ])->values()->all();
    }

    private function syncNextFollowUp(string $leadId): void
    {
        $next = DB::table('follow_up_tasks')->where('lead_id', $leadId)->whereNull('deleted_at')->whereNull('completed_at')->min('due_at');
        DB::table('leads')->where('id', $leadId)->update(['next_follow_up_at' => $next, 'updated_at' => now()]);
    }

    // ---- assignment rules -----------------------------------------------------------------

    public function rules(Request $request): JsonResponse
    {
        return response()->json($this->ruleList($request));
    }

    public function storeRule(Request $request): JsonResponse
    {
        $values = $this->ruleDto($request);
        $auth = $this->auth($request);
        DB::table('lead_assignment_rules')->insert($values + ['id' => (string) Str::uuid(), 'tenant_id' => $auth->tenantId, 'cursor' => 0,
            'created_by' => $auth->userId, 'updated_at' => now()]);

        return response()->json($this->ruleList($request), 201);
    }

    public function updateRule(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'lead_assignment_rules', $id, 'Rule not found', false);
        DB::table('lead_assignment_rules')->where('id', $id)->update($this->ruleDto($request) + ['updated_at' => now()]);

        return response()->json($this->ruleList($request));
    }

    public function destroyRule(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'lead_assignment_rules', $id, 'Rule not found', false);
        DB::table('lead_assignment_rules')->where('id', $id)->delete();

        return response()->json($this->ruleList($request));
    }

    private function ruleDto(Request $request): array
    {
        $dto = $request->validate([
            'name' => ['required', 'string', 'max:80'], 'priority' => ['sometimes', 'integer', 'min:0', 'max:999'],
            'courseId' => ['sometimes', 'nullable', 'uuid'], 'branchId' => ['sometimes', 'nullable', 'uuid'],
            'source' => ['sometimes', 'nullable', 'in:'.self::SOURCES],
            'assigneeIds' => ['required', 'array', 'min:1', 'max:50'], 'assigneeIds.*' => ['uuid'], 'isActive' => ['sometimes', 'boolean'],
        ], ['assigneeIds.min' => 'A rule needs at least one person to assign to', 'assigneeIds.required' => 'A rule needs at least one person to assign to']);
        if (trim($dto['name']) === '') {
            throw ValidationException::withMessages(['name' => 'Give the rule a name']);
        }
        $known = $this->memberNames($request, $dto['assigneeIds']);
        $missing = array_diff($dto['assigneeIds'], array_keys($known->all()));
        if ($missing) {
            throw ApiProblem::badRequest((count($missing) === 1 ? 'One of those people is' : 'Some of those people are').' not an active member of this institute');
        }

        return ['name' => trim($dto['name']), 'priority' => $dto['priority'] ?? 0, 'course_id' => $dto['courseId'] ?? null, 'branch_id' => $dto['branchId'] ?? null,
            'source' => $dto['source'] ?? null, 'assignee_ids' => json_encode(array_values($dto['assigneeIds'])), 'is_active' => ($dto['isActive'] ?? true) ? 1 : 0];
    }

    private function ruleList(Request $request): array
    {
        $rows = $this->scoped($request, 'lead_assignment_rules', false)->orderBy('priority')->orderBy('name')->get();
        $ids = $rows->flatMap(fn ($r) => json_decode($r->assignee_ids ?? '[]', true) ?: [])->unique()->all();
        $names = $this->memberNames($request, $ids);
        $courses = $this->scoped($request, 'courses')->whereIn('id', $rows->pluck('course_id')->filter()->unique())->pluck('title', 'id');

        return ['items' => $rows->map(function ($r) use ($names, $courses) {
            $assignees = json_decode($r->assignee_ids ?? '[]', true) ?: [];

            return ['id' => $r->id, 'name' => $r->name, 'priority' => (int) $r->priority, 'courseId' => $r->course_id,
                'courseTitle' => $r->course_id ? ($courses[$r->course_id] ?? null) : null, 'branchId' => $r->branch_id, 'source' => $r->source,
                'assigneeIds' => $assignees, 'assigneeNames' => array_values(array_filter(array_map(fn ($id) => $names[$id] ?? null, $assignees))),
                'isActive' => (bool) $r->is_active];
        })->values()->all()];
    }

    /** Round-robin: the first matching active rule by priority hands the lead to its next person. */
    private function autoAssign(string $tenantId, ?string $courseId, ?string $branchId, ?string $source): ?string
    {
        $rules = DB::table('lead_assignment_rules')->where('tenant_id', $tenantId)->where('is_active', 1)->get()
            ->map(function ($r) {
                $r->assignees = json_decode($r->assignee_ids ?? '[]', true) ?: [];

                return $r;
            })->filter(fn ($r) => $r->assignees)
            ->sort(fn ($a, $b) => ((int) $a->priority <=> (int) $b->priority) ?: strcmp($a->id, $b->id));
        foreach ($rules as $rule) {
            if (($rule->course_id !== null && $rule->course_id !== $courseId) || ($rule->branch_id !== null && $rule->branch_id !== $branchId)
                || ($rule->source !== null && $rule->source !== $source)) {
                continue;
            }
            $n = count($rule->assignees);
            $choice = $rule->assignees[(((int) $rule->cursor % $n) + $n) % $n];
            if (! $this->isMember($tenantId, $choice)) {
                return null;
            }
            DB::table('lead_assignment_rules')->where('id', $rule->id)->increment('cursor');

            return $choice;
        }

        return null;
    }

    // ---- applications ---------------------------------------------------------------------

    public function applications(Request $request): JsonResponse
    {
        $q = $request->validate(['status' => ['sometimes', 'in:'.self::APP_STATUSES], 'courseId' => ['sometimes', 'uuid'], 'q' => ['sometimes', 'nullable', 'string', 'max:100'],
            'page' => ['sometimes', 'integer', 'min:1'], 'pageSize' => ['sometimes', 'integer', 'min:1', 'max:100']]);
        $page = (int) ($q['page'] ?? 1);
        $size = (int) ($q['pageSize'] ?? 25);
        $term = trim((string) ($q['q'] ?? ''));
        $query = $this->appRows($request)
            ->when($q['status'] ?? null, fn ($w, $v) => $w->where('applications.status', $v))
            ->when($q['courseId'] ?? null, fn ($w, $v) => $w->where('applications.course_id', $v))
            ->when($term !== '', fn ($w) => $w->where(fn ($o) => $o->where('applications.applicant_name', 'like', "%{$term}%")
                ->orWhere('applications.applicant_email', 'like', "%{$term}%")->orWhere('applications.reference', 'like', "%{$term}%")));
        $total = (clone $query)->count();
        $rows = $query->orderByDesc('applications.submitted_at')->offset(($page - 1) * $size)->limit($size)->get();

        return response()->json(['items' => $this->presentApps($request, $rows), 'total' => $total, 'page' => $page, 'pageSize' => $size]);
    }

    public function showApplication(Request $request, string $id): JsonResponse
    {
        return response()->json($this->presentApps($request, collect([$this->appOr404($request, $id)]))[0]);
    }

    public function storeApplication(Request $request): JsonResponse
    {
        $dto = self::trimmed($request->validate([
            'leadId' => ['sometimes', 'nullable', 'uuid'], 'courseId' => ['required', 'uuid'],
            'applicantName' => ['sometimes', 'string', 'min:2', 'max:120'], 'applicantEmail' => ['sometimes', 'string', 'email', 'max:200'],
            'applicantPhone' => ['sometimes', 'nullable', 'string', 'max:40'],
        ]));
        $course = $this->findOr404($request, 'courses', $dto['courseId'], 'Course not found');
        if ($course->status !== 'PUBLISHED') {
            throw ApiProblem::badRequest('Applications can only be taken for a published course');
        }
        $lead = null;
        if (! empty($dto['leadId'])) {
            $lead = $this->scoped($request, 'leads')->where('id', $dto['leadId'])->first() ?? throw ApiProblem::notFound('Enquiry not found');
        }
        $name = $dto['applicantName'] ?? $lead?->name;
        $email = $dto['applicantEmail'] ?? $lead?->email;
        if (! $name || ! $email) {
            throw ApiProblem::badRequest('An application needs the applicant’s name and email address — the enquiry it came from has no email on file');
        }
        if ($lead && $this->scoped($request, 'applications')->where('lead_id', $lead->id)->where('course_id', $dto['courseId'])
            ->whereNotIn('status', ['REJECTED', 'WITHDRAWN'])->exists()) {
            throw ApiProblem::conflict('There is already a live application from this enquiry for that course');
        }
        $auth = $this->auth($request);
        $year = (int) CarbonImmutable::now()->year;
        $id = (string) Str::uuid();
        DB::transaction(function () use ($auth, $year, $id, $dto, $lead, $name, $email) {
            $seq = (int) DB::table('applications')->where('tenant_id', $auth->tenantId)->where('year', $year)->lockForUpdate()->max('sequence') + 1;
            DB::table('applications')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'lead_id' => $lead?->id, 'course_id' => $dto['courseId'],
                'applicant_name' => $name, 'applicant_email' => strtolower(trim($email)), 'applicant_phone' => $dto['applicantPhone'] ?? $lead?->phone,
                'status' => 'SUBMITTED', 'reference' => sprintf('APP-%d-%04d', $year, $seq), 'year' => $year, 'sequence' => $seq,
                'created_by' => $auth->userId, 'updated_at' => now()]);
        });

        return response()->json($this->presentApps($request, collect([$this->appOr404($request, $id)]))[0], 201);
    }

    public function decideApplication(Request $request, string $id): JsonResponse
    {
        $dto = $request->validate(['status' => ['required', 'in:UNDER_REVIEW,ACCEPTED,REJECTED,WITHDRAWN'], 'note' => ['sometimes', 'nullable', 'string', 'max:2000']]);
        $app = $this->appOr404($request, $id);
        if ($app->status === 'ENROLLED') {
            throw ApiProblem::conflict('That application has already produced an enrolment');
        }
        if ($app->status === 'WITHDRAWN') {
            throw ApiProblem::conflict('That application was withdrawn');
        }
        DB::table('applications')->where('id', $id)->update(['status' => $dto['status'], 'decision_note' => isset($dto['note']) ? trim($dto['note']) : null,
            'decided_by' => $this->auth($request)->userId, 'decided_at' => now(), 'updated_at' => now()]);
        PlatformController::publishWebhook($this->auth($request)->tenantId, 'crm.application.decided',
            ['applicationId' => $app->id, 'reference' => $app->reference, 'status' => $dto['status'], 'courseId' => $app->course_id]);

        return response()->json($this->presentApps($request, collect([$this->appOr404($request, $id)]))[0]);
    }

    public function convert(Request $request, string $id): JsonResponse
    {
        $app = $this->appOr404($request, $id);
        if ($app->enrollment_id) {
            return response()->json(['application' => $this->presentApps($request, collect([$app]))[0], 'outcome' => 'ALREADY_ENROLLED',
                'enrollmentId' => $app->enrollment_id, 'message' => 'That applicant is already enrolled on this course.']);
        }
        if (! in_array($app->status, ['ACCEPTED', 'INVITED'], true)) {
            throw ApiProblem::badRequest('Accept the application before converting it');
        }
        $auth = $this->auth($request);
        $member = $this->memberByEmail($auth->tenantId, $app->applicant_email);
        if (! $member) {
            // No account yet: invite them as a student; converting again after they accept enrols them.
            $invites = app(\App\Services\InvitationService::class);
            $invite = $invites->create($auth->tenantId, $app->applicant_email, 'student', $auth->userId);
            $invites->send($auth->tenantId, $auth->userId, $app->applicant_email, $invite['token']);
            DB::table('applications')->where('id', $app->id)->update(['status' => 'INVITED', 'invitation_id' => $invite['invitationId'], 'updated_at' => now()]);

            return response()->json(['application' => $this->presentApps($request, collect([$this->appOr404($request, $id)]))[0], 'outcome' => 'INVITED',
                'enrollmentId' => null, 'message' => "We have emailed {$app->applicant_email} an invitation to join. Convert again once they have accepted it and they will be enrolled."]);
        }
        $enrollmentId = DB::transaction(function () use ($request, $app, $member, $auth) {
            $existing = $this->scoped($request, 'enrollments')->where('course_id', $app->course_id)->where('user_id', $member->id)->first();
            if ($existing) {
                if (! in_array($existing->status, ['ACTIVE', 'COMPLETED'], true)) {
                    DB::table('enrollments')->where('id', $existing->id)->update(['status' => 'ACTIVE', 'updated_at' => now()]);
                }
                $enrollmentId = $existing->id;
            } else {
                $enrollmentId = (string) Str::uuid();
                DB::table('enrollments')->insert(['id' => $enrollmentId, 'tenant_id' => $auth->tenantId, 'course_id' => $app->course_id, 'user_id' => $member->id,
                    'status' => 'ACTIVE', 'enrolled_by' => $auth->userId, 'updated_at' => now()]);
            }
            DB::table('applications')->where('id', $app->id)->update(['status' => 'ENROLLED', 'enrollment_id' => $enrollmentId, 'updated_at' => now()]);

            return $enrollmentId;
        });
        app(\App\Services\Notifier::class)->notify($auth->tenantId, $member->id, 'learn.enrollment.created', ['courseTitle' => $app->course_title], "/learn/courses/{$app->course_id}");

        return response()->json(['application' => $this->presentApps($request, collect([$this->appOr404($request, $id)]))[0], 'outcome' => 'ENROLLED',
            'enrollmentId' => $enrollmentId, 'message' => "{$app->applicant_name} is now enrolled on {$app->course_title}."]);
    }

    public function addDocument(Request $request, string $id): JsonResponse
    {
        $app = $this->appOr404($request, $id);
        $this->storeAttachment($request, 'APPLICATION', $app->id);

        return response()->json($this->presentApps($request, collect([$app]))[0], 201);
    }

    public function documentContent(Request $request, string $id, string $documentId): BinaryFileResponse
    {
        $app = $this->appOr404($request, $id);

        return $this->streamAttachment($this->attachmentOf($request, 'APPLICATION', $app->id, $documentId));
    }

    public function removeDocument(Request $request, string $id, string $documentId): JsonResponse
    {
        $app = $this->appOr404($request, $id);
        $this->removeAttachment($this->attachmentOf($request, 'APPLICATION', $app->id, $documentId));

        return response()->json($this->presentApps($request, collect([$app]))[0]);
    }

    private function appRows(Request $request)
    {
        return $this->scoped($request, 'applications')->join('courses', 'courses.id', '=', 'applications.course_id')
            ->select('applications.*', 'courses.title as course_title');
    }

    private function appOr404(Request $request, string $id): object
    {
        return $this->appRows($request)->where('applications.id', $id)->first() ?? throw ApiProblem::notFound('Application not found');
    }

    private function presentApps(Request $request, Collection $rows): array
    {
        $docs = $this->attachmentsFor($request, 'APPLICATION', $rows->pluck('id')->all());
        $tenantId = $this->auth($request)->tenantId;

        return $rows->map(fn ($a) => [
            'documents' => $docs[$a->id] ?? [], 'id' => $a->id, 'reference' => $a->reference, 'leadId' => $a->lead_id, 'courseId' => $a->course_id,
            'courseTitle' => $a->course_title, 'applicantName' => $a->applicant_name, 'applicantEmail' => $a->applicant_email,
            'applicantPhone' => $a->applicant_phone, 'status' => $a->status, 'decisionNote' => $a->decision_note, 'decidedAt' => Iso::from($a->decided_at),
            'submittedAt' => Iso::from($a->submitted_at), 'enrollmentId' => $a->enrollment_id,
            'hasAccount' => $this->memberByEmail($tenantId, $a->applicant_email) !== null,
        ])->values()->all();
    }

    // ---- the public enquiry form ----------------------------------------------------------

    public function publicEnquiry(Request $request, string $slug): JsonResponse
    {
        if (! preg_match('/^[a-z0-9][a-z0-9-]{1,62}$/i', $slug)) {
            throw ApiProblem::badRequest('Unknown institute');
        }
        $dto = self::trimmed($request->validate([
            'name' => ['required', 'string', 'min:2', 'max:120'], 'email' => ['sometimes', 'nullable', 'string', 'email', 'max:200'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:40'], 'courseId' => ['sometimes', 'nullable', 'uuid'],
            'message' => ['sometimes', 'nullable', 'string', 'max:2000'], ...$this->utmRules(),
        ], ['name.required' => 'Please give your name', 'name.min' => 'Please give your name', 'email.email' => 'That is not a valid email address']));
        if (empty($dto['email']) && empty($dto['phone'])) {
            throw ValidationException::withMessages(['email' => 'Please leave an email address or a phone number']);
        }
        $tenant = DB::table('tenants')->where('slug', strtolower(trim($slug)))->first();
        // Unknown, suspended or archived institutes get the same answer: a 404 here would
        // tell a stranger which slugs are live.
        if ($tenant && ! ($tenant->deleted_at ?? null) && ! in_array($tenant->status, ['SUSPENDED', 'ARCHIVED'], true)) {
            $course = ! empty($dto['courseId']) ? DB::table('courses')->where('tenant_id', $tenant->id)->where('id', $dto['courseId'])->whereNull('deleted_at')->first() : null;
            $stage = $this->resolveStage($tenant->id, null, null, null);
            $ownerId = $this->autoAssign($tenant->id, $course?->id, null, 'WEB');
            $id = $this->insertLead($tenant->id, ['name' => $dto['name'], 'email' => $dto['email'] ?? null, 'phone' => $dto['phone'] ?? null,
                'source' => 'WEB', 'courseId' => $course?->id, 'ownerId' => $ownerId, 'notes' => $dto['message'] ?? null] + $dto, $stage, null);
            if ($ownerId) {
                $this->recordAssignment($tenant->id, $id, $dto['name'], $ownerId, null);
            }
        }

        return response()->json(['received' => true]);
    }

    // ---- shared lead plumbing -------------------------------------------------------------

    private function leadRules(bool $create): array
    {
        return [
            'name' => [$create ? 'required' : 'sometimes', 'string', 'min:2', 'max:120'],
            'email' => ['sometimes', 'nullable', 'string', 'email', 'max:200'],
            'phone' => ['sometimes', 'nullable', 'string', 'max:40'],
            'source' => ['sometimes', 'in:'.self::SOURCES],
            'sourceDetail' => ['sometimes', 'nullable', 'string', 'max:200'],
            'courseId' => ['sometimes', 'nullable', 'uuid'],
            'branchId' => ['sometimes', 'nullable', 'uuid'],
            'nextFollowUpAt' => ['sometimes', 'nullable', 'date'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'customFields' => ['sometimes', 'array'],
        ] + ($create ? $this->utmRules() : []);
    }

    private function utmRules(): array
    {
        return array_fill_keys(['utmSource', 'utmMedium', 'utmCampaign', 'utmTerm', 'utmContent'], ['sometimes', 'nullable', 'string', 'max:120']);
    }

    private function insertLead(string $tenantId, array $d, array $stage, ?string $actorId): string
    {
        $id = (string) Str::uuid();
        DB::table('leads')->insert([
            'id' => $id, 'tenant_id' => $tenantId, 'name' => $d['name'], 'email' => $d['email'] ?? null, 'phone' => $d['phone'] ?? null,
            'email_normalized' => self::normalizeEmail($d['email'] ?? null), 'phone_normalized' => self::normalizePhone($d['phone'] ?? null),
            'source' => $d['source'], 'source_detail' => $d['sourceDetail'] ?? null,
            'utm_source' => $d['utmSource'] ?? null, 'utm_medium' => $d['utmMedium'] ?? null, 'utm_campaign' => $d['utmCampaign'] ?? null,
            'utm_term' => $d['utmTerm'] ?? null, 'utm_content' => $d['utmContent'] ?? null,
            'course_id' => $d['courseId'] ?? null, 'branch_id' => $d['branchId'] ?? null, 'owner_id' => $d['ownerId'] ?? null,
            'pipeline_id' => $stage['pipelineId'], 'stage_id' => $stage['id'], 'next_follow_up_at' => self::at($d['nextFollowUpAt'] ?? null),
            'notes' => $d['notes'] ?? null, 'custom_fields' => json_encode((object) ($d['customFields'] ?? [])), 'created_by' => $actorId,
            'updated_at' => now(),
        ]);

        return $id;
    }

    private function moveLead(Request $request, string $id, string $stageId, ?string $lostReason): void
    {
        $lead = $this->requireLead($request, $id);
        $stage = $this->scoped($request, 'pipeline_stages', false)->where('id', $stageId)->first() ?? throw ApiProblem::notFound('Stage not found');
        if ($stage->pipeline_id !== $lead->pipeline_id) {
            throw ApiProblem::badRequest('That stage belongs to a different pipeline');
        }
        if ($stage->id === $lead->stage_id) {
            return;
        }
        if ($stage->kind === 'LOST' && ! $lostReason) {
            throw ApiProblem::badRequest('Say why this enquiry is not proceeding');
        }
        if ($stage->kind !== 'LOST' && $lostReason) {
            throw ApiProblem::badRequest('A reason only belongs on a lost enquiry');
        }
        DB::table('leads')->where('id', $id)->update(['stage_id' => $stage->id, 'lost_reason' => $stage->kind === 'LOST' ? $lostReason : null,
            'closed_at' => $stage->kind !== 'OPEN' ? ($lead->closed_at ?? CarbonImmutable::now()) : null, 'updated_at' => now()]);
        $this->activity($this->auth($request)->tenantId, $id, 'STAGE_CHANGE', $this->auth($request)->userId, ['from_stage_id' => $lead->stage_id, 'to_stage_id' => $stage->id]);
    }

    private function assignLead(Request $request, string $id, ?string $ownerId): void
    {
        $lead = $this->requireLead($request, $id);
        $auth = $this->auth($request);
        if ($ownerId && ! $this->isMember($auth->tenantId, $ownerId)) {
            throw ApiProblem::badRequest('That person is not an active member of this institute');
        }
        DB::table('leads')->where('id', $id)->update(['owner_id' => $ownerId, 'updated_at' => now()]);
        if ($ownerId) {
            $this->recordAssignment($auth->tenantId, $id, $lead->name, $ownerId, $auth->userId);
            PlatformController::publishWebhook($auth->tenantId, 'crm.lead.assigned', ['leadId' => $id, 'ownerId' => $ownerId, 'name' => $lead->name]);
        }
    }

    /** The ASSIGNED activity, and a notification unless people assigned it to themselves. */
    private function recordAssignment(string $tenantId, string $leadId, string $leadName, string $ownerId, ?string $actorId): void
    {
        $this->activity($tenantId, $leadId, 'ASSIGNED', $actorId);
        if ($ownerId !== $actorId) {
            app(\App\Services\Notifier::class)->notify($tenantId, $ownerId, 'crm.lead.assigned', ['leadName' => $leadName], "/crm/leads/{$leadId}");
        }
    }

    private function activity(string $tenantId, string $leadId, string $kind, ?string $actorId, array $extra = []): string
    {
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('lead_activities')->insert($extra + ['id' => $id, 'tenant_id' => $tenantId, 'lead_id' => $leadId, 'kind' => $kind,
            'created_by' => $actorId, 'occurred_at' => $now, 'created_at' => $now]);

        return $id;
    }

    private function requireLead(Request $request, string $id): object
    {
        $row = $this->scoped($request, 'leads')->where('id', $id)->first() ?? throw ApiProblem::notFound('Enquiry not found');
        if ($row->merged_into_id) {
            throw ApiProblem::conflict('That enquiry was merged into another one');
        }

        return $row;
    }

    private function assertCourseAndBranch(Request $request, array $dto): void
    {
        if (! empty($dto['courseId'])) {
            $this->findOr404($request, 'courses', $dto['courseId'], 'Course not found');
        }
        if (! empty($dto['branchId'])) {
            $this->findOr404($request, 'branches', $dto['branchId'], 'Branch not found');
        }
    }

    private function liveLeads(Request $request)
    {
        return $this->scoped($request, 'leads')->whereNull('leads.merged_into_id');
    }

    private function leadFilter(Request $request, int $defaultSize): array
    {
        $q = $request->validate([
            'q' => ['sometimes', 'nullable', 'string', 'max:100'], 'stageId' => ['sometimes', 'uuid'], 'pipelineId' => ['sometimes', 'uuid'],
            'ownerId' => ['sometimes', 'uuid'], 'courseId' => ['sometimes', 'uuid'], 'source' => ['sometimes', 'in:'.self::SOURCES],
            'kind' => ['sometimes', 'in:'.self::STAGE_KINDS], 'overdue' => ['sometimes'], 'unassigned' => ['sometimes'],
            'page' => ['sometimes', 'integer', 'min:1'], 'pageSize' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);

        return $q + ['page' => (int) ($q['page'] ?? 1), 'pageSize' => (int) ($q['pageSize'] ?? $defaultSize)];
    }

    private function filteredLeads(Request $request, array $f)
    {
        $term = trim((string) ($f['q'] ?? ''));

        return $this->leadRows($request)
            ->when($f['stageId'] ?? null, fn ($w, $v) => $w->where('leads.stage_id', $v))
            ->when($f['pipelineId'] ?? null, fn ($w, $v) => $w->where('leads.pipeline_id', $v))
            ->when($f['courseId'] ?? null, fn ($w, $v) => $w->where('leads.course_id', $v))
            ->when($f['source'] ?? null, fn ($w, $v) => $w->where('leads.source', $v))
            ->when($f['kind'] ?? null, fn ($w, $v) => $w->where('pipeline_stages.kind', $v))
            ->when(self::bool($f['unassigned'] ?? false), fn ($w) => $w->whereNull('leads.owner_id'),
                fn ($w) => $w->when($f['ownerId'] ?? null, fn ($x, $v) => $x->where('leads.owner_id', $v)))
            ->when(self::bool($f['overdue'] ?? false), fn ($w) => $w->where('leads.next_follow_up_at', '<=', CarbonImmutable::now()))
            ->when($term !== '', fn ($w) => $w->where(fn ($o) => $o->where('leads.name', 'like', "%{$term}%")
                ->orWhere('leads.email', 'like', "%{$term}%")->orWhere('leads.phone', 'like', "%{$term}%")));
    }

    private function leadRows(Request $request)
    {
        return $this->liveLeads($request)->join('pipeline_stages', 'pipeline_stages.id', '=', 'leads.stage_id')
            ->select('leads.*', 'pipeline_stages.name as stage_name', 'pipeline_stages.kind as stage_kind');
    }

    private function candidates(Request $request, array $emails, array $phones): Collection
    {
        if (! $emails && ! $phones) {
            return collect();
        }

        return $this->liveLeads($request)->where(fn ($q) => $q->when($emails, fn ($w) => $w->orWhereIn('email_normalized', array_values(array_unique($emails))))
            ->when($phones, fn ($w) => $w->orWhereIn('phone_normalized', array_values(array_unique($phones)))))
            ->get(['id', 'name', 'email', 'phone', 'email_normalized', 'phone_normalized', 'created_at']);
    }

    private static function duplicatesOf(object $lead, Collection $candidates): Collection
    {
        return $candidates->filter(fn ($c) => $c->id !== $lead->id
            && (($lead->email_normalized !== null && $c->email_normalized === $lead->email_normalized)
                || ($lead->phone_normalized !== null && $c->phone_normalized === $lead->phone_normalized)))->values();
    }

    private function presentLeads(Request $request, Collection $rows): array
    {
        if ($rows->isEmpty()) {
            return [];
        }
        $owners = $this->memberNames($request, $rows->pluck('owner_id')->filter()->unique()->all());
        $courses = DB::table('courses')->whereIn('id', $rows->pluck('course_id')->filter()->unique())->pluck('title', 'id');
        $branches = DB::table('branches')->whereIn('id', $rows->pluck('branch_id')->filter()->unique())->pluck('name', 'id');
        $overdue = $this->scoped($request, 'follow_up_tasks')->whereIn('lead_id', $rows->pluck('id'))->whereNull('completed_at')
            ->where('due_at', '<', CarbonImmutable::now())->groupBy('lead_id')->selectRaw('lead_id, COUNT(*) n')->pluck('n', 'lead_id');
        $candidates = $this->candidates($request, $rows->pluck('email_normalized')->filter()->all(), $rows->pluck('phone_normalized')->filter()->all());

        return $rows->map(fn ($r) => [
            'id' => $r->id, 'name' => $r->name, 'email' => $r->email, 'phone' => $r->phone, 'source' => $r->source, 'sourceDetail' => $r->source_detail,
            'utmSource' => $r->utm_source, 'utmMedium' => $r->utm_medium, 'utmCampaign' => $r->utm_campaign, 'utmTerm' => $r->utm_term, 'utmContent' => $r->utm_content,
            'courseId' => $r->course_id, 'courseTitle' => $r->course_id ? ($courses[$r->course_id] ?? null) : null,
            'branchId' => $r->branch_id, 'branchName' => $r->branch_id ? ($branches[$r->branch_id] ?? null) : null,
            'ownerId' => $r->owner_id, 'ownerName' => $r->owner_id ? ($owners[$r->owner_id] ?? null) : null,
            'pipelineId' => $r->pipeline_id, 'stageId' => $r->stage_id, 'stageName' => $r->stage_name, 'stageKind' => $r->stage_kind,
            'nextFollowUpAt' => Iso::from($r->next_follow_up_at), 'closedAt' => Iso::from($r->closed_at), 'lostReason' => $r->lost_reason,
            'notes' => $r->notes, 'customFields' => (object) (json_decode($r->custom_fields ?? '{}', true) ?: []),
            'createdAt' => Iso::from($r->created_at), 'updatedAt' => Iso::from($r->updated_at),
            'overdueTasks' => (int) ($overdue[$r->id] ?? 0), 'duplicateCount' => self::duplicatesOf($r, $candidates)->count(),
        ])->values()->all();
    }

    private function leadDetail(Request $request, string $id): array
    {
        $row = $this->requireLead($request, $id);
        $lead = $this->presentLeads($request, $this->leadRows($request)->where('leads.id', $id)->get())[0];
        $acts = $this->scoped($request, 'lead_activities', false)->where('lead_id', $id)->orderByDesc('occurred_at')->limit(200)->get();
        $stageNames = DB::table('pipeline_stages')->whereIn('id', $acts->pluck('from_stage_id')->merge($acts->pluck('to_stage_id'))->filter()->unique())->pluck('name', 'id');
        $names = $this->memberNames($request, $acts->pluck('created_by')->filter()->unique()->all());
        $candidates = $this->candidates($request, array_filter([$row->email_normalized]), array_filter([$row->phone_normalized]));

        return [
            'lead' => $lead,
            'activities' => $acts->map(fn ($a) => ['id' => $a->id, 'kind' => $a->kind, 'body' => $a->body,
                'fromStageName' => $a->from_stage_id ? ($stageNames[$a->from_stage_id] ?? null) : null,
                'toStageName' => $a->to_stage_id ? ($stageNames[$a->to_stage_id] ?? null) : null,
                'durationMinutes' => $a->duration_minutes === null ? null : (int) $a->duration_minutes, 'occurredAt' => Iso::from($a->occurred_at),
                'actorName' => $a->created_by ? ($names[$a->created_by] ?? null) : null])->values()->all(),
            'tasks' => $this->presentTasks($request, $this->taskRows($request, null, $id, true)->limit(100)->get()),
            'applications' => $this->appRows($request)->where('applications.lead_id', $id)->orderByDesc('applications.submitted_at')->get()
                ->map(fn ($a) => ['id' => $a->id, 'reference' => $a->reference, 'courseTitle' => $a->course_title, 'status' => $a->status,
                    'submittedAt' => Iso::from($a->submitted_at)])->values()->all(),
            'duplicates' => self::duplicatesOf($row, $candidates)->map(fn ($d) => ['id' => $d->id, 'name' => $d->name, 'email' => $d->email,
                'phone' => $d->phone, 'createdAt' => Iso::from($d->created_at)])->all(),
        ];
    }

    // ---- people ---------------------------------------------------------------------------

    private function isMember(string $tenantId, string $userId): bool
    {
        return DB::table('user_tenant_memberships')->where('tenant_id', $tenantId)->where('user_id', $userId)
            ->where('status', 'ACTIVE')->whereNull('deleted_at')->exists();
    }

    private function memberNames(Request $request, array $ids): Collection
    {
        return DB::table('users')->join('user_tenant_memberships as m', 'm.user_id', '=', 'users.id')
            ->where('m.tenant_id', $this->auth($request)->tenantId)->where('m.status', 'ACTIVE')->whereNull('m.deleted_at')
            ->whereIn('users.id', $ids)->pluck('users.name', 'users.id');
    }

    private function memberByEmail(string $tenantId, string $email): ?object
    {
        return DB::table('users')->join('user_tenant_memberships as m', 'm.user_id', '=', 'users.id')
            ->where('m.tenant_id', $tenantId)->where('m.status', 'ACTIVE')->whereNull('m.deleted_at')
            ->where('users.email', strtolower(trim($email)))->first(['users.id', 'users.name']);
    }

    // ---- pure helpers (contracts/crm) -----------------------------------------------------

    public static function normalizeEmail(?string $email): ?string
    {
        $v = strtolower(trim((string) $email));

        return $v === '' ? null : $v;
    }

    public static function normalizePhone(?string $phone): ?string
    {
        $digits = preg_replace('/\D/', '', (string) $phone);
        if ($digits === '') {
            return null;
        }

        return strlen($digits) > 10 ? substr($digits, -10) : $digits;
    }

    public static function followUpState(string $dueAt, ?string $completedAt, CarbonImmutable $now): string
    {
        if ($completedAt) {
            return 'DONE';
        }
        $due = CarbonImmutable::parse($dueAt, 'UTC');
        $same = $due->toDateString() === $now->toDateString();
        if ($due->lt($now)) {
            return $same ? 'DUE_TODAY' : 'OVERDUE';
        }

        return $same ? 'DUE_TODAY' : 'UPCOMING';
    }

    /** @return array{0: list<array>, 1: list<array{line: int, reason: string}>} */
    public static function parseImportCsv(string $csv): array
    {
        $rows = [];
        $errors = [];
        $lines = preg_split('/\r?\n/', $csv);
        [$name, $email, $phone, $source, $start] = [0, 1, 2, -1, 0];
        $first = strtolower($lines[0] ?? '');
        $cellsOf = fn (string $line) => array_map(fn ($c) => preg_replace('/^"|"$/', '', trim($c)), explode(',', $line));
        if (str_contains($first, 'name') || str_contains($first, 'email') || str_contains($first, 'phone')) {
            $cells = $cellsOf($first);
            $at = function (string $needle, int $fallback) use ($cells) {
                foreach ($cells as $i => $c) {
                    if (str_contains($c, $needle)) {
                        return $i;
                    }
                }

                return $fallback;
            };
            [$name, $email, $phone, $source, $start] = [$at('name', 0), $at('email', 1), $at('phone', 2), $at('source', -1), 1];
        }
        for ($i = $start; $i < count($lines); $i++) {
            $raw = $lines[$i];
            $line = $i + 1;
            if (trim($raw) === '') {
                continue;
            }
            $cells = $cellsOf($raw);
            $n = $cells[$name] ?? '';
            $e = strtolower($cells[$email] ?? '');
            $p = $cells[$phone] ?? '';
            $s = $source === -1 ? '' : ($cells[$source] ?? '');
            if ($n === '') {
                $errors[] = ['line' => $line, 'reason' => 'No name in this row'];
            } elseif ($e === '' && $p === '') {
                $errors[] = ['line' => $line, 'reason' => 'No email address or phone number in this row'];
            } elseif ($e !== '' && ! preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/', $e)) {
                $errors[] = ['line' => $line, 'reason' => 'That is not a valid email address'];
            } else {
                $rows[] = ['line' => $line, 'name' => $n, 'email' => $e ?: null, 'phone' => $p ?: null, 'sourceDetail' => $s ?: null];
            }
        }

        return [$rows, $errors];
    }

    /** contracts/common/csv.ts: quote a cell holding a comma, quote or newline. */
    private static function toCsv(array $header, array $rows): string
    {
        $cell = function ($v) {
            $v = (string) $v;

            return preg_match('/[",\r\n]/', $v) ? '"'.str_replace('"', '""', $v).'"' : $v;
        };

        return implode("\r\n", array_map(fn ($r) => implode(',', array_map($cell, $r)), [$header, ...$rows]))."\r\n";
    }

    private static function trimmed(array $dto): array
    {
        return array_map(fn ($v) => is_string($v) ? trim($v) : $v, $dto);
    }

    private static function at(?string $value): ?CarbonImmutable
    {
        return $value === null || $value === '' ? null : CarbonImmutable::parse($value)->utc();
    }

    private static function bool(mixed $v): bool
    {
        // z.coerce.boolean(): any non-empty string is true, as in JavaScript.
        return is_bool($v) ? $v : ($v !== null && $v !== '' && $v !== 0);
    }
}
