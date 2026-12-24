<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\Iso;
use App\Support\Permission;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Platform admin (port of modules/platform): feature flags with per-institute overrides, API keys
 * (shown once, stored as SHA-256), outbound webhooks with signed, retried deliveries, the job
 * console, custom-field definitions, and the public status probe.
 */
class PlatformController extends Controller
{
    public const WEBHOOK_EVENTS = ['learn.enrollment.created', 'crm.lead.assigned', 'crm.application.decided', 'placement.application.moved', 'cms.page.published'];

    public const WEBHOOK_MAX_ATTEMPTS = 6;

    private const MAX_FIELDS_PER_ENTITY = 50;

    private const FIELD_KINDS = 'TEXT,LONG_TEXT,NUMBER,BOOLEAN,DATE,SELECT,MULTI_SELECT,EMAIL,URL';

    // ---- feature flags -----------------------------------------------------------------------

    public function flags(Request $request): JsonResponse
    {
        return response()->json($this->flagList($this->auth($request)->tenantId));
    }

    public function setFlag(Request $request, string $key): JsonResponse
    {
        $dto = $request->validate(['enabled' => ['present', 'nullable', 'boolean'], 'reason' => ['sometimes', 'nullable', 'string', 'max:300']]);
        $auth = $this->auth($request);
        $flag = DB::table('feature_flags')->where('key', $key)->first() ?? throw ApiProblem::notFound('No such feature');
        $where = ['tenant_id' => $auth->tenantId, 'flag_id' => $flag->id];
        if ($dto['enabled'] === null) {
            DB::table('feature_flag_overrides')->where($where)->delete();
        } else {
            $now = CarbonImmutable::now();
            $values = ['is_enabled' => (bool) $dto['enabled'], 'reason' => isset($dto['reason']) ? (trim($dto['reason']) ?: null) : null,
                'updated_by' => $auth->userId, 'updated_at' => $now];
            DB::table('feature_flag_overrides')->where($where)->exists()
                ? DB::table('feature_flag_overrides')->where($where)->update($values)
                : DB::table('feature_flag_overrides')->insert($where + $values + ['id' => (string) Str::uuid(), 'created_at' => $now]);
        }

        return response()->json($this->flagList($auth->tenantId));
    }

    /** A flag that is not defined is on: a missing seed must not quietly switch a feature off. */
    public static function flagEnabled(string $key, string $tenantId): bool
    {
        $flag = DB::table('feature_flags')->where('key', $key)->first();
        if (! $flag) {
            return true;
        }
        $override = DB::table('feature_flag_overrides')->where('flag_id', $flag->id)->where('tenant_id', $tenantId)->value('is_enabled');

        return $override === null ? (bool) $flag->is_enabled : (bool) $override;
    }

    private function flagList(string $tenantId): array
    {
        $overrides = DB::table('feature_flag_overrides')->where('tenant_id', $tenantId)->get()->keyBy('flag_id');

        return ['items' => DB::table('feature_flags')->orderBy('key')->get()->map(function ($f) use ($overrides) {
            $o = $overrides[$f->id] ?? null;

            return ['key' => $f->key, 'description' => $f->description, 'defaultEnabled' => (bool) $f->is_enabled,
                'enabled' => $o ? (bool) $o->is_enabled : (bool) $f->is_enabled, 'overridden' => $o !== null, 'reason' => $o->reason ?? null];
        })->all()];
    }

    // ---- API keys ----------------------------------------------------------------------------

    public function apiKeys(Request $request): JsonResponse
    {
        $rows = $this->scoped($request, 'api_keys', false)->orderByDesc('created_at')->get();

        return response()->json(['items' => $rows->map(fn ($r) => self::presentKey($r))->all()]);
    }

    public function createApiKey(Request $request): JsonResponse
    {
        if (is_string($request->input('name'))) {
            $request->merge(['name' => trim($request->input('name'))]);
        }
        $dto = $request->validate(['name' => ['required', 'string', 'min:1', 'max:120'], 'scopes' => ['required', 'array', 'min:1', 'max:50'],
            'scopes.*' => ['string', 'min:1'], 'expiresAt' => ['sometimes', 'nullable', 'date']]);
        $auth = $this->auth($request);
        $beyond = array_values(array_filter($dto['scopes'], fn ($s) => ! Permission::allows($s, $auth->grants, $auth->denies)));
        if ($beyond) {
            throw ApiProblem::forbidden('A key cannot do more than you can. You do not hold: '.implode(', ', $beyond));
        }
        $prefix = '';
        for ($i = 0; $i < 5 && $prefix === ''; $i++) {
            $candidate = 'ak_'.substr(self::base64url(random_bytes(6)), 0, 8);
            if (! DB::table('api_keys')->where('prefix', $candidate)->exists()) {
                $prefix = $candidate;
            }
        }
        if ($prefix === '') {
            throw ApiProblem::badRequest('Could not allocate a key. Try again.');
        }
        $token = $prefix.'.'.self::base64url(random_bytes(32));
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('api_keys')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'name' => $dto['name'], 'prefix' => $prefix,
            'token_hash' => hash('sha256', $token), 'scopes' => json_encode(array_values($dto['scopes'])), 'created_by' => $auth->userId,
            'expires_at' => empty($dto['expiresAt']) ? null : CarbonImmutable::parse($dto['expiresAt'])->utc(), 'created_at' => $now, 'updated_at' => $now]);

        return response()->json(self::presentKey(DB::table('api_keys')->where('id', $id)->first()) + ['token' => $token], 201);
    }

    public function revokeApiKey(Request $request, string $id): JsonResponse
    {
        $this->scoped($request, 'api_keys', false)->where('id', $id)->first() ?? throw ApiProblem::notFound('Key not found');
        $this->scoped($request, 'api_keys', false)->where('id', $id)->update(['revoked_at' => CarbonImmutable::now(),
            'revoked_by' => $this->auth($request)->userId, 'updated_at' => CarbonImmutable::now()]);

        return response()->json(['revoked' => true]);
    }

    private static function presentKey(object $r): array
    {
        return ['id' => $r->id, 'name' => $r->name, 'prefix' => $r->prefix, 'scopes' => json_decode($r->scopes ?? '[]', true) ?: [],
            'lastUsedAt' => Iso::from($r->last_used_at), 'expiresAt' => Iso::from($r->expires_at), 'revokedAt' => Iso::from($r->revoked_at),
            'createdAt' => Iso::from($r->created_at)];
    }

    // ---- webhooks ----------------------------------------------------------------------------

    public function endpoints(Request $request): JsonResponse
    {
        return response()->json($this->endpointList($request));
    }

    public function createEndpoint(Request $request): JsonResponse
    {
        $dto = $this->webhookDto($request);
        $auth = $this->auth($request);
        $secret = 'whsec_'.self::base64url(random_bytes(24));
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('webhook_endpoints')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'name' => $dto['name'], 'url' => $dto['url'],
            'events' => json_encode($dto['events']), 'secret' => $secret, 'is_active' => $dto['isActive'], 'created_by' => $auth->userId,
            'created_at' => $now, 'updated_at' => $now]);

        return response()->json(['id' => $id, 'name' => $dto['name'], 'url' => $dto['url'], 'events' => $dto['events'], 'isActive' => $dto['isActive'],
            'createdAt' => Iso::from($now), 'pending' => 0, 'failed' => 0, 'secret' => $secret], 201);
    }

    public function updateEndpoint(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'webhook_endpoints', $id, 'Endpoint not found');
        $dto = $this->webhookDto($request);
        $this->scoped($request, 'webhook_endpoints')->where('id', $id)->update(['name' => $dto['name'], 'url' => $dto['url'],
            'events' => json_encode($dto['events']), 'is_active' => $dto['isActive'], 'updated_at' => CarbonImmutable::now()]);

        return response()->json($this->endpointList($request));
    }

    public function deleteEndpoint(Request $request, string $id): JsonResponse
    {
        $this->findOr404($request, 'webhook_endpoints', $id, 'Endpoint not found');
        $this->scoped($request, 'webhook_endpoints')->where('id', $id)->update(['deleted_at' => CarbonImmutable::now(), 'is_active' => false]);

        return response()->json(['deleted' => true]);
    }

    public function deliveries(Request $request): JsonResponse
    {
        $q = $request->validate(['limit' => ['sometimes', 'integer', 'min:1', 'max:100'], 'cursor' => ['sometimes', 'nullable', 'uuid'],
            'endpointId' => ['sometimes', 'uuid'], 'status' => ['sometimes', 'in:PENDING,DELIVERED,FAILED']]);
        $limit = (int) ($q['limit'] ?? 25);
        $query = $this->scoped($request, 'webhook_deliveries', false)
            ->when($q['endpointId'] ?? null, fn ($w, $v) => $w->where('endpoint_id', $v))->when($q['status'] ?? null, fn ($w, $v) => $w->where('status', $v));
        if (! empty($q['cursor']) && ($at = DB::table('webhook_deliveries')->where('id', $q['cursor'])->first(['created_at', 'id']))) {
            $query->where(fn ($w) => $w->where('created_at', '<', $at->created_at)->orWhere(fn ($w) => $w->where('created_at', $at->created_at)->where('id', '<', $at->id)));
        }
        $rows = $query->orderByDesc('created_at')->orderByDesc('id')->limit($limit + 1)->get();
        $more = $rows->count() > $limit;
        $page = $rows->take($limit);

        return response()->json(['items' => $page->map(fn ($r) => ['id' => $r->id, 'endpointId' => $r->endpoint_id, 'event' => $r->event, 'status' => $r->status,
            'attempts' => (int) $r->attempts, 'lastError' => $r->last_error, 'responseStatus' => $r->response_status === null ? null : (int) $r->response_status,
            'nextAttemptAt' => Iso::from($r->next_attempt_at), 'deliveredAt' => Iso::from($r->delivered_at), 'createdAt' => Iso::from($r->created_at)])->values()->all(),
            'nextCursor' => $more ? $page->last()->id : null]);
    }

    public function retryDelivery(Request $request, string $id): JsonResponse
    {
        $row = $this->scoped($request, 'webhook_deliveries', false)->where('id', $id)->first() ?? throw ApiProblem::notFound('Delivery not found');
        if ($row->status !== 'FAILED') {
            throw ApiProblem::badRequest('Only a failed delivery can be re-sent');
        }
        DB::table('webhook_deliveries')->where('id', $id)->update(['status' => 'PENDING', 'attempts' => 0, 'next_attempt_at' => CarbonImmutable::now(), 'last_error' => null]);

        return response()->json(['requeued' => true], 201);
    }

    private function webhookDto(Request $request): array
    {
        foreach (['name', 'url'] as $k) {
            if (is_string($request->input($k))) {
                $request->merge([$k => trim($request->input($k))]);
            }
        }
        $dto = $request->validate(['name' => ['required', 'string', 'min:1', 'max:120'], 'url' => ['required', 'string', 'url', 'starts_with:http', 'max:500'],
            'events' => ['required', 'array', 'min:1', 'max:50'], 'events.*' => ['string', 'min:1'], 'isActive' => ['sometimes', 'boolean']]);
        $unknown = array_diff($dto['events'], self::WEBHOOK_EVENTS);
        if ($unknown) {
            throw ApiProblem::badRequest('This platform does not send: '.implode(', ', $unknown));
        }

        return ['name' => $dto['name'], 'url' => $dto['url'], 'events' => array_values($dto['events']), 'isActive' => (bool) ($dto['isActive'] ?? true)];
    }

    private function endpointList(Request $request): array
    {
        $rows = $this->scoped($request, 'webhook_endpoints')->orderByDesc('created_at')->get();
        $counts = DB::table('webhook_deliveries')->whereIn('endpoint_id', $rows->pluck('id'))->whereIn('status', ['PENDING', 'FAILED'])
            ->groupBy('endpoint_id', 'status')->selectRaw('endpoint_id, status, count(*) as n')->get()->groupBy('endpoint_id');

        return ['items' => $rows->map(fn ($r) => ['id' => $r->id, 'name' => $r->name, 'url' => $r->url, 'events' => json_decode($r->events ?? '[]', true) ?: [],
            'isActive' => (bool) $r->is_active, 'createdAt' => Iso::from($r->created_at),
            'pending' => (int) (($counts[$r->id] ?? collect())->firstWhere('status', 'PENDING')->n ?? 0),
            'failed' => (int) (($counts[$r->id] ?? collect())->firstWhere('status', 'FAILED')->n ?? 0)])->all()];
    }

    /** Queue one delivery per active endpoint subscribed to the event. Never throws into the caller. */
    public static function publishWebhook(string $tenantId, string $event, array $payload): void
    {
        try {
            $endpoints = DB::table('webhook_endpoints')->where('tenant_id', $tenantId)->whereNull('deleted_at')->where('is_active', true)
                ->whereRaw('JSON_CONTAINS(events, ?)', [json_encode($event)])->pluck('id');
            $now = CarbonImmutable::now();
            foreach ($endpoints as $endpointId) {
                DB::table('webhook_deliveries')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'endpoint_id' => $endpointId, 'event' => $event,
                    'payload' => json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), 'status' => 'PENDING', 'attempts' => 0,
                    'next_attempt_at' => $now, 'created_at' => $now]);
            }
        } catch (\Throwable $e) {
            Log::error("could not queue webhooks for {$event}: {$e->getMessage()}");
        }
    }

    /** Backoff after a failed attempt: 1, 5, 25, 125, 625 minutes, then give up. */
    public static function webhookBackoffMs(int $attemptsMade): ?int
    {
        return $attemptsMade < 1 || $attemptsMade >= self::WEBHOOK_MAX_ATTEMPTS ? null : 60000 * 5 ** ($attemptsMade - 1);
    }

    // ---- job console and status --------------------------------------------------------------

    public function jobs(Request $request): JsonResponse
    {
        $t = $this->auth($request)->tenantId;
        $q = fn (string $table) => DB::table($table)->where('tenant_id', $t);
        $queue = fn (string $key, int $pending, int $failed, $last) => ['key' => $key, 'pending' => $pending, 'failed' => $failed, 'lastSuccessAt' => Iso::from($last)];

        return response()->json(['queues' => [
            $queue('notification-outbox', $q('notification_deliveries')->where('status', 'PENDING')->count(), $q('notification_deliveries')->where('status', 'FAILED')->count(),
                $q('notification_deliveries')->where('status', 'SENT')->max('sent_at')),
            $queue('webhook-deliveries', $q('webhook_deliveries')->where('status', 'PENDING')->count(), $q('webhook_deliveries')->where('status', 'FAILED')->count(),
                $q('webhook_deliveries')->where('status', 'DELIVERED')->max('delivered_at')),
            $queue('exports', $q('export_jobs')->whereIn('status', ['PENDING', 'RUNNING'])->count(), $q('export_jobs')->where('status', 'FAILED')->count(),
                $q('export_jobs')->where('status', 'READY')->max('finished_at')),
        ]]);
    }

    public function status(): JsonResponse
    {
        $started = microtime(true);
        $database = 'ok';
        $latency = null;
        try {
            DB::select('SELECT 1');
            $latency = (int) round((microtime(true) - $started) * 1000);
        } catch (\Throwable) {
            $database = 'down';
        }

        return response()->json(['status' => $database === 'ok' ? 'ok' : 'down', 'checkedAt' => Iso::from(CarbonImmutable::now()),
            'components' => [['key' => 'api', 'status' => 'ok', 'latencyMs' => null], ['key' => 'database', 'status' => $database, 'latencyMs' => $latency]]]);
    }

    // ---- custom fields -----------------------------------------------------------------------

    public function fields(Request $request): JsonResponse
    {
        $entity = in_array($request->query('entity'), ['COURSE', 'LEAD', 'STAFF'], true) ? $request->query('entity') : null;

        return response()->json(['items' => self::definitions($this->auth($request)->tenantId, $entity)]);
    }

    public function createField(Request $request): JsonResponse
    {
        $dto = $this->fieldDto($request, true);
        $auth = $this->auth($request);
        $existing = collect(self::definitions($auth->tenantId, $dto['entity']));
        if ($existing->contains('key', $dto['key'])) {
            throw ApiProblem::badRequest('A field with that key already exists on this record type');
        }
        if ($existing->where('archived', false)->count() >= self::MAX_FIELDS_PER_ENTITY) {
            throw ApiProblem::badRequest('That record type already has '.self::MAX_FIELDS_PER_ENTITY.' fields. Archive one before adding another.');
        }
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('custom_field_definitions')->insert(['id' => $id, 'tenant_id' => $auth->tenantId, 'entity' => $dto['entity'], 'key' => $dto['key'],
            'label' => $dto['label'], 'kind' => $dto['kind'], 'help_text' => $dto['helpText'], 'required' => $dto['required'], 'options' => json_encode($dto['options']),
            'validation' => json_encode((object) $dto['validation']), 'position' => $dto['position'], 'created_at' => $now, 'updated_at' => $now]);

        return response()->json(collect(self::definitions($auth->tenantId, $dto['entity']))->firstWhere('id', $id), 201);
    }

    public function updateField(Request $request, string $id): JsonResponse
    {
        $row = $this->scoped($request, 'custom_field_definitions', false)->where('id', $id)->first() ?? throw ApiProblem::notFound('Field not found');
        $request->merge(['kind' => $row->kind]);
        $dto = $this->fieldDto($request, false);
        $archived = (bool) ($request->validate(['archived' => ['sometimes', 'boolean']])['archived'] ?? false);
        DB::table('custom_field_definitions')->where('id', $id)->update(['label' => $dto['label'], 'help_text' => $dto['helpText'], 'required' => $dto['required'],
            'options' => json_encode($dto['options']), 'validation' => json_encode((object) $dto['validation']), 'position' => $dto['position'],
            'archived_at' => $archived ? ($row->archived_at ?? CarbonImmutable::now()) : null, 'updated_at' => CarbonImmutable::now()]);

        return response()->json(collect(self::definitions($this->auth($request)->tenantId, $row->entity))->firstWhere('id', $id));
    }

    private function fieldDto(Request $request, bool $creating): array
    {
        foreach (['key', 'label', 'helpText'] as $k) {
            if (is_string($request->input($k))) {
                $request->merge([$k => trim($request->input($k))]);
            }
        }
        $dto = $request->validate(($creating ? [
            'entity' => ['required', 'in:COURSE,LEAD,STAFF'],
            'key' => ['required', 'string', 'max:40', 'regex:/^[a-z][a-z0-9_]*$/'],
        ] : []) + [
            'label' => ['required', 'string', 'min:1', 'max:120'],
            'kind' => ['required', 'in:'.self::FIELD_KINDS],
            'helpText' => ['sometimes', 'nullable', 'string', 'max:300'],
            'required' => ['sometimes', 'boolean'],
            'options' => ['sometimes', 'array', 'max:200'],
            'options.*.value' => ['required', 'string', 'min:1'],
            'options.*.label' => ['required', 'string', 'min:1'],
            'validation' => ['sometimes', 'array'],
            'validation.min' => ['sometimes', 'numeric'],
            'validation.max' => ['sometimes', 'numeric'],
            'validation.maxLength' => ['sometimes', 'integer', 'min:1'],
            'position' => ['sometimes', 'integer', 'min:0', 'max:999'],
        ], ['key.regex' => 'Use lowercase letters, numbers and underscores, starting with a letter']);
        $options = array_map(fn ($o) => ['value' => $o['value'], 'label' => $o['label']], $dto['options'] ?? []);
        $choosable = in_array($dto['kind'], ['SELECT', 'MULTI_SELECT'], true);
        if ($choosable && ! $options) {
            throw ValidationException::withMessages(['options' => 'A choice field needs at least one option']);
        }
        if (! $choosable && $options) {
            throw ValidationException::withMessages(['options' => 'Only choice fields have options']);
        }
        if (count(array_unique(array_column($options, 'value'))) !== count($options)) {
            throw ValidationException::withMessages(['options' => 'Two options share a value']);
        }
        $validation = array_intersect_key($dto['validation'] ?? [], array_flip(['min', 'max', 'maxLength']));

        return ['entity' => $dto['entity'] ?? null, 'key' => $dto['key'] ?? null, 'label' => $dto['label'], 'kind' => $dto['kind'],
            'helpText' => ($dto['helpText'] ?? null) ?: null, 'required' => (bool) ($dto['required'] ?? false), 'options' => $options,
            'validation' => $validation, 'position' => (int) ($dto['position'] ?? 0)];
    }

    public static function definitions(string $tenantId, ?string $entity): array
    {
        return DB::table('custom_field_definitions')->where('tenant_id', $tenantId)->when($entity, fn ($q) => $q->where('entity', $entity))
            ->orderBy('entity')->orderBy('position')->orderBy('label')->get()->map(fn ($r) => [
                'id' => $r->id, 'entity' => $r->entity, 'key' => $r->key, 'label' => $r->label, 'kind' => $r->kind, 'helpText' => $r->help_text,
                'required' => (bool) $r->required, 'options' => json_decode($r->options ?? '[]', true) ?: [],
                'validation' => (object) (json_decode($r->validation ?? '{}', true) ?: []), 'position' => (int) $r->position, 'archived' => $r->archived_at !== null,
            ])->all();
    }

    private static function base64url(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }
}
