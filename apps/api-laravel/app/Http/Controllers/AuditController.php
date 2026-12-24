<?php

namespace App\Http\Controllers;

use App\Services\AuditService;
use App\Support\ApiProblem;
use App\Support\Permission;
use App\Support\Iso;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** `/audit-logs` — the caller's institute's audit trail and its hash-chain check. */
class AuditController extends Controller
{
    public function __construct(private AuditService $audit) {}

    public function index(Request $request): JsonResponse
    {
        $take = min((int) $request->query('limit', 50) ?: 50, 100);
        $query = DB::table('audit_logs')->where('tenant_id', $this->auth($request)->tenantId);
        foreach (['actorId' => 'actor_id', 'entityType' => 'entity_type', 'entityId' => 'entity_id'] as $param => $column) {
            if ($value = $request->query($param)) {
                $query->where($column, $value);
            }
        }
        if ($cursor = $request->query('cursor')) {
            $at = DB::table('audit_logs')->where('id', $cursor)->first(['created_at', 'id']);
            if ($at) {
                $query->where(fn ($q) => $q->where('created_at', '<', $at->created_at)
                    ->orWhere(fn ($q) => $q->where('created_at', $at->created_at)->where('id', '<', $at->id)));
            }
        }
        $items = $query->orderByDesc('created_at')->orderByDesc('id')->limit($take + 1)->get();
        $hasMore = $items->count() > $take;
        $items = $items->take($take);

        return response()->json([
            'items' => $items->map(fn ($e) => $this->entry($e))->values()->all(),
            'nextCursor' => $hasMore ? $items->last()->id : null,
        ]);
    }

    public function verify(Request $request): JsonResponse
    {
        return response()->json($this->audit->verifyChain($this->auth($request)->tenantId));
    }

    public function history(Request $request, string $entityType, string $entityId): JsonResponse
    {
        $items = DB::table('audit_logs')->where('tenant_id', $this->auth($request)->tenantId)
            ->where('entity_type', $entityType)->where('entity_id', $entityId)->orderByDesc('created_at')->get();

        return response()->json($items->map(fn ($e) => $this->entry($e))->all());
    }

    /** Entities a restore may write back to, the fields it may touch, and the edit key it also needs. */
    public const RESTORABLE = [
        'Course' => ['table' => 'courses', 'permission' => 'course.course.update', 'fields' => ['title', 'summary', 'description', 'level', 'language', 'durationMinutes'], 'label' => 'title'],
        'CourseModule' => ['table' => 'course_modules', 'permission' => 'course.module.update', 'fields' => ['title', 'summary'], 'label' => 'title'],
        'Unit' => ['table' => 'units', 'permission' => 'course.unit.update', 'fields' => ['title'], 'label' => 'title'],
        'Lesson' => ['table' => 'lessons', 'permission' => 'course.lesson.update', 'fields' => ['title', 'durationMinutes', 'isPreview'], 'label' => 'title'],
        'Category' => ['table' => 'categories', 'permission' => 'course.category.update', 'fields' => ['name', 'description'], 'label' => 'name'],
        'QuestionBank' => ['table' => 'question_banks', 'permission' => 'assess.question.update', 'fields' => ['name', 'description'], 'label' => 'name'],
        'Assignment' => ['table' => 'assignments', 'permission' => 'assign.assignment.update', 'fields' => ['title', 'instructions'], 'label' => 'title'],
        'Batch' => ['table' => 'batches', 'permission' => 'learn.batch.update', 'fields' => ['name', 'code'], 'label' => 'name'],
    ];

    private const BOOLEAN_FIELDS = ['isPreview'];

    /** CSV of the trail (`audit.log.export`), newest first, capped at 10,000 rows. */
    public function export(Request $request): Response
    {
        $cap = 10000;
        $rows = DB::table('audit_logs')->where('tenant_id', $this->auth($request)->tenantId)
            ->when($request->query('actorId'), fn ($q, $v) => $q->where('actor_id', $v))
            ->when($request->query('entityType'), fn ($q, $v) => $q->where('entity_type', $v))
            ->orderByDesc('created_at')->limit($cap)->get(['created_at', 'actor_id', 'action', 'entity_type', 'entity_id', 'ip', 'correlation_id', 'hash']);
        $field = fn (?string $v) => preg_match('/[",\r\n]/', $v ?? '') ? '"'.str_replace('"', '""', $v).'"' : ($v ?? '');
        $lines = ['When,Actor,Action,Entity type,Entity id,IP,Correlation id,Hash'];
        foreach ($rows as $r) {
            $lines[] = implode(',', array_map($field, [Iso::from($r->created_at), $r->actor_id, $r->action, $r->entity_type, $r->entity_id, $r->ip, $r->correlation_id, $r->hash]));
        }
        $name = 'audit-log-'.now()->utc()->format('Y-m-d').'.csv';

        return response(implode("\r\n", $lines)."\r\n", 200, ['Content-Type' => 'text/csv; charset=utf-8', 'Content-Disposition' => "attachment; filename=\"{$name}\""]);
    }

    /** What restoring this entry would change (`audit.log.restore` plus the entity's own edit key). */
    public function previewRestore(Request $request, string $id): JsonResponse
    {
        [$entry, $target, $snapshot, $row] = $this->plan($request, $id);

        return response()->json(self::toPreview($entry, $target, $snapshot, $row, false));
    }

    /** Put the record back the way this entry recorded it; appends to the chain, never rewrites it. */
    public function applyRestore(Request $request, string $id): JsonResponse
    {
        $auth = $this->auth($request);
        [$entry, $target, $snapshot, $row] = $this->plan($request, $id);
        $preview = self::toPreview($entry, $target, $snapshot, $row, true);
        $data = [];
        foreach ($preview['fields'] as $f) {
            if ($f['changed']) {
                $data[$f['field']] = $f['restored'];
            }
        }
        if ($preview['deleted']) {
            $data['deletedAt'] = null;
        }
        if (! $data) {
            throw ApiProblem::badRequest('This record already matches that audit entry — nothing to restore');
        }
        $columns = [];
        foreach ($data as $k => $v) {
            $columns[Str::snake($k)] = $v;
        }
        DB::table($target['table'])->where('tenant_id', $auth->tenantId)->where('id', $entry->entity_id)->update($columns + ['updated_at' => now()]);
        $changed = array_filter($preview['fields'], fn ($f) => $f['changed']);
        $this->audit->log($auth->tenantId, $auth->userId, 'audit.log.restored', $entry->entity_type, $entry->entity_id,
            array_combine(array_column($changed, 'field'), array_column($changed, 'current')) ?: new \stdClass,
            $data + ['restoredFromAuditLogId' => $id], $request->ip(), $request->userAgent(), $request->attributes->get('requestId'));

        return response()->json($preview, 201);
    }

    private function plan(Request $request, string $id): array
    {
        $auth = $this->auth($request);
        $entry = DB::table('audit_logs')->where('tenant_id', $auth->tenantId)->where('id', $id)->first();
        if (! $entry) {
            throw ApiProblem::notFound('Audit entry not found');
        }
        if (! $this->audit->verifyEntry($entry)) {
            throw ApiProblem::badRequest('This audit entry no longer matches its own hash, so its contents cannot be trusted as a source to restore from');
        }
        $target = self::RESTORABLE[$entry->entity_type] ?? null;
        if (! $target) {
            throw ApiProblem::badRequest("{$entry->entity_type} records cannot be restored from the audit trail. Restorable: ".implode(', ', array_keys(self::RESTORABLE)));
        }
        if (! $entry->entity_id) {
            throw ApiProblem::badRequest('This audit entry does not name a record');
        }
        if (! Permission::allows($target['permission'], $auth->grants, $auth->denies)) {
            throw ApiProblem::forbidden("Restoring a {$entry->entity_type} also needs permission to edit one");
        }
        $snapshot = self::readSnapshot($entry->after === null ? null : json_decode($entry->after, true));
        if ($snapshot === null) {
            throw ApiProblem::badRequest('This audit entry recorded no snapshot of the record — pick an entry that shows the version you want back');
        }
        if (! array_intersect($target['fields'], array_keys($snapshot))) {
            throw ApiProblem::badRequest('This audit entry carries none of the fields a restore can put back');
        }
        $row = DB::table($target['table'])->where('tenant_id', $auth->tenantId)->where('id', $entry->entity_id)->first();
        if (! $row) {
            throw ApiProblem::notFound('The record this entry refers to no longer exists');
        }

        return [$entry, $target, $snapshot, $row];
    }

    public static function readSnapshot(mixed $after): ?array
    {
        if (! is_array($after) || array_is_list($after)) {
            return null;
        }
        if (isset($after['data']) && is_array($after['data']) && ! array_is_list($after['data'])) {
            return $after['data'];
        }

        return $after;
    }

    public static function toPreview(object $entry, array $target, array $snapshot, object $row, bool $applied): array
    {
        $fields = [];
        foreach ($target['fields'] as $field) {
            if (! array_key_exists($field, $snapshot)) {
                continue;
            }
            $restored = $snapshot[$field];
            if (! is_scalar($restored) && $restored !== null) {
                continue;
            }
            $current = $row->{Str::snake($field)} ?? null;
            if (in_array($field, self::BOOLEAN_FIELDS, true) && $current !== null) {
                $current = (bool) $current;
            }
            $fields[] = ['field' => $field, 'current' => $current, 'restored' => $restored, 'changed' => $current !== $restored];
        }
        $label = $row->{$target['label']} ?? null;
        $label = is_string($label) && $label !== '' ? $label : (is_string($snapshot[$target['label']] ?? null) && $snapshot[$target['label']] !== '' ? $snapshot[$target['label']] : $entry->entity_type);

        return ['auditLogId' => $entry->id, 'entityType' => $entry->entity_type, 'entityId' => $entry->entity_id, 'label' => $label,
            'action' => $entry->action, 'recordedAt' => Iso::from($entry->created_at), 'fields' => $fields,
            'changedCount' => count(array_filter($fields, fn ($f) => $f['changed'])), 'deleted' => ($row->deleted_at ?? null) !== null, 'applied' => $applied];
    }

    /** @return array<string, mixed> */
    private function entry(object $e): array
    {
        return [
            'id' => $e->id,
            'tenantId' => $e->tenant_id,
            'actorId' => $e->actor_id,
            'impersonatedBy' => $e->impersonated_by,
            'action' => $e->action,
            'entityType' => $e->entity_type,
            'entityId' => $e->entity_id,
            'before' => $e->before === null ? null : json_decode($e->before),
            'after' => $e->after === null ? null : json_decode($e->after),
            'ip' => $e->ip,
            'userAgent' => $e->user_agent,
            'correlationId' => $e->correlation_id,
            'prevHash' => $e->prev_hash,
            'hash' => $e->hash,
            'createdAt' => Iso::from($e->created_at),
        ];
    }
}
