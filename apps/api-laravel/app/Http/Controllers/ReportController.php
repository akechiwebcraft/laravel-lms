<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Permission;
use App\Support\Reports;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Phase 4c-1: the analytics dashboard, saved reports (`/reports`), saved list views (`/views`) and
 * background CSV exports (`/exports`). Port of modules/analytics and modules/data. The scheduled
 * e-mails and the export files are produced by `akechi:run-reports` / `akechi:run-exports`.
 */
class ReportController extends Controller
{
    // ---- dashboard ---------------------------------------------------------------------

    public function dashboard(Request $request): JsonResponse
    {
        $auth = $this->auth($request);
        $t = $auth->tenantId;
        $since = CarbonImmutable::now()->subDays(30);
        $enrol = fn () => DB::table('enrollments')->where('tenant_id', $t)->whereNull('deleted_at');
        $leads = fn () => DB::table('leads as l')->join('pipeline_stages as s', 's.id', '=', 'l.stage_id')->where('l.tenant_id', $t)
            ->whereNull('l.deleted_at')->whereNull('l.merged_into_id');
        $widgets = [
            ['activeLearners', 'learn.enrollment.view', 'metric', '/admin/courses', null, fn () => ['value' => $enrol()->where('status', 'ACTIVE')->count()]],
            ['completions', 'learn.enrollment.view', 'metric', null, 'reports.widgets.completions.caption', fn () => ['value' => $enrol()->where('status', 'COMPLETED')->count()]],
            ['publishedCourses', 'course.course.view', 'metric', '/admin/courses', null,
                fn () => ['value' => DB::table('courses')->where('tenant_id', $t)->whereNull('deleted_at')->where('status', 'PUBLISHED')->count()]],
            ['openEnquiries', 'crm.lead.view', 'metric', '/crm', null, fn () => ['value' => $leads()->where('s.kind', 'OPEN')->count()]],
            ['conversionRate', 'crm.lead.view', 'percent', '/crm', 'reports.widgets.conversionRate.caption', function () use ($leads) {
                [$won, $lost] = [$leads()->where('s.kind', 'WON')->count(), $leads()->where('s.kind', 'LOST')->count()];

                return ['value' => $won + $lost === 0 ? null : (int) round($won / ($won + $lost) * 100)];
            }],
            ['pendingApplications', 'crm.application.view', 'metric', '/crm/applications', null,
                fn () => ['value' => DB::table('applications')->where('tenant_id', $t)->whereNull('deleted_at')->whereIn('status', ['SUBMITTED', 'UNDER_REVIEW'])->count()]],
            ['collected30d', 'finance.invoice.view', 'money', '/finance/reports', 'reports.widgets.collected30d.caption', fn () => [
                'value' => (int) DB::table('payments')->where('tenant_id', $t)->where('paid_at', '>=', $since)->sum('amount_minor'),
                'currency' => ($c = DB::table('invoices')->where('tenant_id', $t)->value('currency')) === null ? null : trim($c),
            ]],
            ['awaitingRelease', 'assess.attempt.evaluate', 'metric', '/assessments', 'reports.widgets.awaitingRelease.caption',
                fn () => ['value' => DB::table('attempts')->where('tenant_id', $t)->where('status', 'SUBMITTED')->whereNull('released_at')->count()]],
            ['attendanceRate', 'live.attendance.view', 'percent', '/attendance', 'reports.widgets.attendanceRate.caption', function () use ($t, $since) {
                $marked = DB::table('attendance_records')->where('tenant_id', $t)->where('marked_at', '>=', $since)->whereNotNull('status');
                $all = (clone $marked)->count();

                return ['value' => $all === 0 ? null : (int) round((clone $marked)->whereIn('status', ['PRESENT', 'LATE'])->count() / $all * 100)];
            }],
        ];
        $out = [];
        foreach ($widgets as [$key, $permission, $kind, $href, $caption, $load]) {
            if (! Permission::allows($permission, $auth->grants, $auth->denies)) {
                continue;
            }
            $v = $load();
            $out[] = ['key' => $key, 'labelKey' => "reports.widgets.{$key}.label", 'kind' => $kind, 'value' => $v['value'],
                'currency' => $v['currency'] ?? null, 'href' => $href, 'captionKey' => $caption];
        }

        return response()->json(['widgets' => $out]);
    }

    // ---- reports -----------------------------------------------------------------------

    public function entities(Request $request): JsonResponse
    {
        $auth = $this->auth($request);
        $items = [];
        foreach (Reports::entities() as $e) {
            if (! Permission::allows($e['permission'], $auth->grants, $auth->denies)) {
                continue;
            }
            $items[] = ['key' => $e['key'], 'labelKey' => $e['labelKey'], 'defaultColumns' => $e['defaultColumns'],
                'columns' => array_map(fn ($c) => ['key' => $c['key'], 'labelKey' => $c['labelKey'], 'type' => $c['type'], 'filterable' => $c['filterable'],
                    'groupable' => $c['groupable'], 'aggregatable' => $c['aggregatable'] ?? false, 'sensitive' => $c['sensitive'] ?? false,
                    'enumValues' => $c['enumValues'] ?? []], $e['columns'])];
        }

        return response()->json(['items' => $items]);
    }

    public function index(Request $request): JsonResponse
    {
        $me = $this->auth($request)->userId;
        $rows = $this->scoped($request, 'report_definitions')->where(fn ($w) => $w->where('owner_id', $me)->orWhere('is_shared', true))
            ->orderByDesc('updated_at')->get();
        $names = DB::table('users')->whereIn('id', $rows->pluck('owner_id')->unique())->pluck('name', 'id');

        return response()->json(['items' => $rows->map(fn ($r) => $this->presentReport($request, $r, $names))->all()]);
    }

    public function show(Request $request, string $id): JsonResponse
    {
        $row = $this->report($request, $id);

        return response()->json($this->presentReport($request, $row, DB::table('users')->where('id', $row->owner_id)->pluck('name', 'id')));
    }

    public function store(Request $request): JsonResponse
    {
        $dto = Reports::validateDefinition($request->all());
        $this->assertMayReport($request, $dto['entity']);
        $this->assertMaySchedule($request, $dto);
        if ($this->scoped($request, 'report_definitions')->where('name', $dto['name'])->exists()) {
            throw ApiProblem::badRequest('A report with that name already exists');
        }
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('report_definitions')->insert($this->columns($dto) + ['id' => $id, 'tenant_id' => $this->auth($request)->tenantId,
            'owner_id' => $this->auth($request)->userId, 'created_at' => $now, 'updated_at' => $now]);

        return response()->json($this->presentReport($request, $this->report($request, $id), collect()), 201);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $row = $this->report($request, $id);
        $this->assertOwner($request, $row->owner_id, 'This report belongs to someone else');
        $dto = Reports::validateDefinition($request->all());
        $this->assertMayReport($request, $dto['entity']);
        $this->assertMaySchedule($request, $dto);
        if ($this->scoped($request, 'report_definitions')->where('name', $dto['name'])->where('id', '<>', $id)->exists()) {
            throw ApiProblem::badRequest('A report with that name already exists');
        }
        $now = CarbonImmutable::now();
        // Changing the cadence restarts the clock, so a new schedule does not fire at once.
        $set = $this->columns($dto) + ['updated_at' => $now] + ($dto['scheduleFrequency'] !== $row->schedule_frequency ? ['last_run_at' => $now] : []);
        $this->scoped($request, 'report_definitions')->where('id', $id)->update($set);

        return response()->json($this->presentReport($request, $this->report($request, $id), collect()));
    }

    public function destroy(Request $request, string $id): JsonResponse
    {
        $row = $this->report($request, $id);
        $this->assertOwner($request, $row->owner_id, 'This report belongs to someone else');
        $this->scoped($request, 'report_definitions')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->json(['deleted' => true]);
    }

    public function run(Request $request, string $id): JsonResponse
    {
        [, $result] = $this->execute($request, $id, 'table');

        return response()->json($result, 201);
    }

    public function export(Request $request, string $id): Response
    {
        [$row, $result] = $this->execute($request, $id, 'csv');
        $safe = strtolower(trim(preg_replace('/[^a-zA-Z0-9\-_]+/', '-', $row->name), '-'));
        $filename = ($safe ?: 'report').'-'.CarbonImmutable::now()->format('Y-m-d').'.csv';

        return response(Reports::toCsv($result), 200, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Content-Disposition' => "attachment; filename=\"{$filename}\"",
        ]);
    }

    /** @return array{0: object, 1: array} */
    private function execute(Request $request, string $id, string $format): array
    {
        $row = $this->report($request, $id);
        $this->assertMayReport($request, $row->entity);
        $started = microtime(true);
        $result = Reports::run(self::spec($row), $this->auth($request)->tenantId);
        DB::table('report_runs')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->auth($request)->tenantId, 'definition_id' => $row->id,
            'run_by' => $this->auth($request)->userId, 'row_count' => $result['rowCount'], 'truncated' => $result['truncated'],
            'duration_ms' => (int) round((microtime(true) - $started) * 1000), 'format' => $format, 'created_at' => CarbonImmutable::now()]);

        return [$row, $result];
    }

    public static function spec(object $row): array
    {
        return [
            'entity' => $row->entity, 'columns' => json_decode($row->columns ?? '[]', true) ?: [], 'filters' => json_decode($row->filters ?? '[]', true) ?: [],
            'groupBy' => $row->group_by, 'aggregations' => json_decode($row->aggregations ?? '[]', true) ?: [], 'sortColumn' => $row->sort_column,
            'sortDir' => $row->sort_dir === 'asc' ? 'asc' : 'desc', 'rowLimit' => (int) $row->row_limit,
        ];
    }

    private function columns(array $dto): array
    {
        $json = fn ($v) => json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        return [
            'name' => $dto['name'], 'description' => $dto['description'] ?: null, 'entity' => $dto['entity'], 'columns' => $json($dto['columns']),
            'filters' => $json($dto['filters']), 'group_by' => $dto['groupBy'] ?: null, 'aggregations' => $json($dto['aggregations']),
            'sort_column' => $dto['sortColumn'] ?: null, 'sort_dir' => $dto['sortDir'], 'row_limit' => $dto['rowLimit'], 'is_shared' => $dto['isShared'],
            'schedule_frequency' => $dto['scheduleFrequency'], 'schedule_recipients' => $json($dto['scheduleRecipients']),
        ];
    }

    private function report(Request $request, string $id): object
    {
        $row = $this->scoped($request, 'report_definitions')->where('id', $id)->first();
        if (! $row || ($row->owner_id !== $this->auth($request)->userId && ! $row->is_shared)) {
            throw ApiProblem::notFound('Report not found');
        }

        return $row;
    }

    private function assertMayReport(Request $request, string $entityKey): void
    {
        $entity = Reports::entity($entityKey);
        if (! $entity) {
            throw ApiProblem::badRequest('Unknown report subject');
        }
        $auth = $this->auth($request);
        if (! Permission::allows($entity['permission'], $auth->grants, $auth->denies)) {
            throw ApiProblem::forbidden('You do not have access to these records');
        }
    }

    private function assertMaySchedule(Request $request, array $dto): void
    {
        $auth = $this->auth($request);
        if ($dto['scheduleFrequency'] !== 'NONE' && ! Permission::allows('analytics.report.schedule', $auth->grants, $auth->denies)) {
            throw ApiProblem::forbidden('You cannot schedule reports');
        }
    }

    private function assertOwner(Request $request, string $ownerId, string $message): void
    {
        if ($ownerId !== $this->auth($request)->userId) {
            throw ApiProblem::forbidden($message);
        }
    }

    private function presentReport(Request $request, object $r, $names): array
    {
        $auth = $this->auth($request);
        $entity = Reports::entity($r->entity);

        return [
            'id' => $r->id, 'name' => $r->name, 'description' => $r->description, 'entity' => $r->entity,
            'columns' => json_decode($r->columns ?? '[]', true) ?: [], 'filters' => json_decode($r->filters ?? '[]', true) ?: [],
            'groupBy' => $r->group_by, 'aggregations' => json_decode($r->aggregations ?? '[]', true) ?: [], 'sortColumn' => $r->sort_column,
            'sortDir' => $r->sort_dir === 'asc' ? 'asc' : 'desc', 'rowLimit' => (int) $r->row_limit, 'isShared' => (bool) $r->is_shared,
            'ownerId' => $r->owner_id, 'ownerName' => $names[$r->owner_id] ?? null, 'isOwn' => $r->owner_id === $auth->userId,
            'canRun' => $entity ? Permission::allows($entity['permission'], $auth->grants, $auth->denies) : false,
            'scheduleFrequency' => $r->schedule_frequency, 'scheduleRecipients' => json_decode($r->schedule_recipients ?? '[]', true) ?: [],
            'lastRunAt' => Iso::from($r->last_run_at), 'createdAt' => Iso::from($r->created_at), 'updatedAt' => Iso::from($r->updated_at),
        ];
    }

    // ---- saved views -------------------------------------------------------------------

    public function views(Request $request): JsonResponse
    {
        $me = $this->auth($request)->userId;
        $rows = $this->scoped($request, 'saved_views')->where('entity', (string) $request->query('entity', ''))
            ->where(fn ($w) => $w->where('owner_id', $me)->orWhere('is_shared', true))
            ->orderByDesc('is_default')->orderBy('name')->get();

        return response()->json(['items' => $rows->map(fn ($r) => $this->presentView($request, $r))->all()]);
    }

    public function storeView(Request $request): JsonResponse
    {
        $dto = $this->viewInput($request);
        $me = $this->auth($request)->userId;
        $this->assertViewNameFree($request, $dto, null);
        if ($dto['isDefault']) {
            $this->clearDefault($request, $dto['entity']);
        }
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('saved_views')->insert(['id' => $id, 'tenant_id' => $this->auth($request)->tenantId, 'owner_id' => $me, 'entity' => $dto['entity'],
            'name' => $dto['name'], 'filters' => json_encode((object) $dto['filters'], JSON_UNESCAPED_UNICODE), 'is_shared' => $dto['isShared'],
            'is_default' => $dto['isDefault'], 'created_at' => $now, 'updated_at' => $now]);

        return response()->json($this->presentView($request, $this->scoped($request, 'saved_views')->where('id', $id)->first()), 201);
    }

    public function updateView(Request $request, string $id): JsonResponse
    {
        $row = $this->view($request, $id);
        $this->assertOwner($request, $row->owner_id, 'This view belongs to someone else');
        $dto = $this->viewInput($request);
        $this->assertViewNameFree($request, $dto, $id);
        if ($dto['isDefault']) {
            $this->clearDefault($request, $dto['entity']);
        }
        // NestJS keeps the view's entity: a view cannot be moved to another list.
        $this->scoped($request, 'saved_views')->where('id', $id)->update(['name' => $dto['name'], 'filters' => json_encode((object) $dto['filters'], JSON_UNESCAPED_UNICODE),
            'is_shared' => $dto['isShared'], 'is_default' => $dto['isDefault'], 'updated_at' => CarbonImmutable::now()]);

        return response()->json($this->presentView($request, $this->scoped($request, 'saved_views')->where('id', $id)->first()));
    }

    public function destroyView(Request $request, string $id): JsonResponse
    {
        $row = $this->view($request, $id);
        $this->assertOwner($request, $row->owner_id, 'This view belongs to someone else');
        $this->scoped($request, 'saved_views')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now()]);

        return response()->json(['deleted' => true]);
    }

    private function viewInput(Request $request): array
    {
        foreach (['entity', 'name'] as $k) {
            if (is_string($request->input($k))) {
                $request->merge([$k => trim($request->input($k))]);
            }
        }
        $dto = $request->validate([
            'entity' => ['required', 'string', 'min:1', 'max:60'],
            'name' => ['required', 'string', 'min:1', 'max:80'],
            'filters' => ['sometimes', 'array'],
            'filters.*' => ['string', 'max:200'],
            'isShared' => ['sometimes', 'boolean'],
            'isDefault' => ['sometimes', 'boolean'],
        ]);
        if (array_is_list($dto['filters'] ?? []) && ($dto['filters'] ?? []) !== []) {
            throw ValidationException::withMessages(['filters' => 'Filters are a map of field to value']);
        }

        return ['entity' => $dto['entity'], 'name' => $dto['name'], 'filters' => $dto['filters'] ?? [],
            'isShared' => (bool) ($dto['isShared'] ?? false), 'isDefault' => (bool) ($dto['isDefault'] ?? false)];
    }

    private function assertViewNameFree(Request $request, array $dto, ?string $exceptId): void
    {
        $clash = $this->scoped($request, 'saved_views')->where('entity', $dto['entity'])->where('name', $dto['name'])
            ->where('owner_id', $this->auth($request)->userId)->when($exceptId, fn ($q) => $q->where('id', '<>', $exceptId))->exists();
        if ($clash) {
            throw ApiProblem::badRequest('You already have a view with that name');
        }
    }

    private function clearDefault(Request $request, string $entity): void
    {
        $this->scoped($request, 'saved_views')->where('entity', $entity)->where('owner_id', $this->auth($request)->userId)
            ->where('is_default', true)->update(['is_default' => false]);
    }

    private function view(Request $request, string $id): object
    {
        $row = $this->scoped($request, 'saved_views')->where('id', $id)->first();
        if (! $row || ($row->owner_id !== $this->auth($request)->userId && ! $row->is_shared)) {
            throw ApiProblem::notFound('View not found');
        }

        return $row;
    }

    private function presentView(Request $request, object $r): array
    {
        return ['id' => $r->id, 'entity' => $r->entity, 'name' => $r->name, 'filters' => json_decode($r->filters ?? '{}') ?: new \stdClass,
            'isShared' => (bool) $r->is_shared, 'isDefault' => (bool) $r->is_default, 'ownerId' => $r->owner_id,
            'isOwn' => $r->owner_id === $this->auth($request)->userId, 'createdAt' => Iso::from($r->created_at)];
    }

    // ---- exports -----------------------------------------------------------------------

    public function exports(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'export_jobs', false)->where('requested_by', $this->auth($request)->userId)
            ->orderByDesc('created_at')->limit(25)->get();

        return response()->json(['items' => $rows->map(fn ($r) => self::presentExport($r))->all()]);
    }

    public function storeExport(Request $request): JsonResponse
    {
        $dto = $request->validate([
            'entity' => ['required', 'string', 'min:1'],
            'columns' => ['required', 'array', 'min:1', 'max:30'],
            'columns.*' => ['string', 'min:1'],
            'filters' => ['sometimes', 'array', 'max:10'],
            'filters.*.column' => ['required', 'string', 'min:1'],
            'filters.*.op' => ['required', 'in:'.implode(',', Reports::OPERATORS)],
            'filters.*.value' => ['sometimes', 'string', 'max:200'],
        ]);
        $entity = Reports::entity($dto['entity']);
        if (! $entity) {
            throw ApiProblem::badRequest('Unknown export subject');
        }
        $auth = $this->auth($request);
        if (! Permission::allows($entity['permission'], $auth->grants, $auth->denies)) {
            throw ApiProblem::forbidden('You do not have access to these records');
        }
        $known = array_column($entity['columns'], 'key');
        if ($unknown = array_values(array_diff($dto['columns'], $known))) {
            throw ApiProblem::badRequest('Unknown column: '.implode(', ', $unknown));
        }
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('export_jobs')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'requested_by' => $auth->userId, 'entity' => $dto['entity'],
            'columns' => json_encode(array_values($dto['columns'])), 'filters' => json_encode(array_values($dto['filters'] ?? [])),
            'status' => 'PENDING', 'filename' => "{$dto['entity']}-{$now->format('Y-m-d')}.csv", 'expires_at' => $now->addHours(24),
            'created_at' => $now, 'updated_at' => $now]);

        return response()->json(self::presentExport($this->scoped($request, 'export_jobs', false)->where('id', $id)->first()), 201);
    }

    public function download(Request $request, string $id): BinaryFileResponse
    {
        $row = $this->scoped($request, 'export_jobs', false)->where('id', $id)->first();
        if (! $row || $row->requested_by !== $this->auth($request)->userId) {
            throw ApiProblem::notFound('Export not found');
        }
        if ($row->status !== 'READY' || ! $row->storage_key) {
            throw ApiProblem::badRequest('That export is not ready');
        }
        if (CarbonImmutable::parse($row->expires_at, 'UTC')->isPast()) {
            throw ApiProblem::badRequest('That export has expired. Ask for it again.');
        }
        if (! Storage::disk('local')->exists($row->storage_key)) {
            throw ApiProblem::notFound('Export file not found');
        }

        return response()->file(Storage::disk('local')->path($row->storage_key), [
            'Content-Type' => 'text/csv; charset=utf-8', 'Content-Disposition' => "attachment; filename=\"{$row->filename}\"",
        ]);
    }

    public static function presentExport(object $r): array
    {
        $expired = $r->status === 'READY' && CarbonImmutable::parse($r->expires_at, 'UTC')->isPast();

        return ['id' => $r->id, 'entity' => $r->entity, 'status' => $expired ? 'EXPIRED' : $r->status, 'filename' => $r->filename,
            'rowCount' => $r->row_count === null ? null : (int) $r->row_count, 'error' => $r->error, 'expiresAt' => Iso::from($r->expires_at),
            'createdAt' => Iso::from($r->created_at), 'finishedAt' => Iso::from($r->finished_at)];
    }
}
