<?php

namespace App\Services;

use App\Support\StableJson;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Cache;

/**
 * The append-only, hash-chained audit log. Each row stores the SHA-256 of
 * stableStringify({prev, action, entityType, entityId, actorId, tenantId, before, after}),
 * where `prev` is the hash of the tenant's previous row — the exact scheme the NestJS API used,
 * so rows it wrote still verify here and new rows extend the same chain.
 */
class AuditService
{
    /**
     * @param  array<string, mixed>|null  $before
     * @param  array<string, mixed>|null  $after
     */
    public function log(
        ?string $tenantId,
        ?string $actorId,
        string $action,
        string $entityType,
        ?string $entityId = null,
        ?array $before = null,
        ?array $after = null,
        ?string $ip = null,
        ?string $userAgent = null,
        ?string $correlationId = null,
    ): string {
        // Hash what the row will hold: the JSON round-trip, with objects kept as objects.
        $beforeJson = $before === null ? null : json_encode($before, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $afterJson = $after === null ? null : json_encode($after, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

        // One writer per tenant chain at a time, or two concurrent appends would fork it.
        return Cache::lock('audit-chain:'.($tenantId ?? 'platform'), 10)->block(10, function () use (
            $tenantId, $actorId, $action, $entityType, $entityId, $beforeJson, $afterJson, $ip, $userAgent, $correlationId
        ) {
            // The head is the newest row that no other row points back to; the timestamp alone
            // can tie, and a tie once let two rows claim the same parent.
            $chain = fn () => DB::table('audit_logs')
                ->when($tenantId, fn ($q) => $q->where('tenant_id', $tenantId), fn ($q) => $q->whereNull('tenant_id'));
            $latest = $chain()->max('created_at');
            $heads = $latest === null ? collect() : $chain()->where('created_at', $latest)->pluck('hash');
            $prevHash = $heads->first(fn ($h) => ! $chain()->where('prev_hash', $h)->exists()) ?? $heads->first();

            $hash = $this->computeHash($prevHash, $action, $entityType, $entityId, $actorId, $tenantId,
                $beforeJson === null ? null : json_decode($beforeJson),
                $afterJson === null ? null : json_decode($afterJson));

            $id = (string) Str::uuid();
            DB::table('audit_logs')->insert([
                'id' => $id,
                'tenant_id' => $tenantId,
                'actor_id' => $actorId,
                'action' => $action,
                'entity_type' => $entityType,
                'entity_id' => $entityId,
                'before' => $beforeJson,
                'after' => $afterJson,
                'ip' => $ip,
                'user_agent' => $userAgent,
                'correlation_id' => $correlationId,
                'prev_hash' => $prevHash,
                'hash' => $hash,
                'created_at' => CarbonImmutable::now(),
            ]);

            return $id;
        });
    }

    /** @return array{valid: bool, verified: int, brokenAt?: string} */
    public function verifyChain(string $tenantId): array
    {
        $entries = DB::table('audit_logs')->where('tenant_id', $tenantId)
            ->orderBy('created_at')->orderBy('id')
            ->get(['id', 'created_at', 'prev_hash', 'hash', 'action', 'entity_type', 'entity_id', 'actor_id', 'tenant_id', 'before', 'after']);

        // Rows written in the same instant are put in chain order: the one that points back
        // at the previous row goes first. Any other order is left alone, so tampering still shows.
        $entries = $this->linkTies($entries->values()->all());

        // The oldest surviving row anchors the chain (retention prunes from the head).
        $prev = $entries[0]->prev_hash ?? null;
        foreach ($entries as $i => $e) {
            if ($e->prev_hash !== $prev || ! $this->verifyEntry($e)) {
                return ['valid' => false, 'verified' => $i, 'brokenAt' => $e->id];
            }
            $prev = $e->hash;
        }

        return ['valid' => true, 'verified' => count($entries)];
    }

    /**
     * Re-links a chain that forked because two rows were written in the same second (fixed in
     * the code since). Each row after the fork must still verify against the parent it was
     * written with — its content is untouched — and is re-hashed onto the row before it. Rows
     * whose content does not verify are refused, so this cannot launder a tampered row.
     *
     * @return list<array{id: string, prevHash: ?string, hash: string}> the old links of every rewritten row
     */
    public function relinkForks(string $tenantId): array
    {
        $rows = DB::table('audit_logs')->where('tenant_id', $tenantId)->orderBy('created_at')->orderBy('id')->get();
        $entries = $this->linkTies($rows->values()->all());
        $prev = $entries[0]->prev_hash ?? null;
        $changed = [];
        foreach ($entries as $e) {
            if ($e->prev_hash !== $prev || $changed) {
                if (! $this->verifyEntry($e)) {
                    throw new \RuntimeException("Audit row {$e->id} does not match its own content; refusing to relink");
                }
                $hash = $this->computeHash($prev, $e->action, $e->entity_type, $e->entity_id, $e->actor_id, $e->tenant_id,
                    $e->before === null ? null : json_decode($e->before), $e->after === null ? null : json_decode($e->after));
                $changed[] = ['id' => $e->id, 'prevHash' => $e->prev_hash, 'hash' => $e->hash];
                DB::table('audit_logs')->where('id', $e->id)->update(['prev_hash' => $prev, 'hash' => $hash]);
                $e->hash = $hash;
            }
            $prev = $e->hash;
        }

        return $changed;
    }

    /** @param list<object> $entries sorted by created_at, id */
    private function linkTies(array $entries): array
    {
        $out = [];
        $prev = $entries[0]->prev_hash ?? null;
        while ($entries) {
            $at = $entries[0]->created_at;
            $pick = 0;
            foreach ($entries as $k => $e) {
                if ($e->created_at !== $at) {
                    break;
                }
                if ($e->prev_hash === $prev) {
                    $pick = $k;
                    break;
                }
            }
            $out[] = $entries[$pick];
            $prev = $entries[$pick]->hash;
            array_splice($entries, $pick, 1);
        }

        return $out;
    }

    public function verifyEntry(object $e): bool
    {
        $before = $e->before === null ? null : json_decode($e->before);
        $after = $e->after === null ? null : json_decode($e->after);
        $args = [$e->prev_hash, $e->action, $e->entity_type, $e->entity_id, $e->actor_id, $e->tenant_id];

        if (hash_equals($e->hash, $this->computeHash(...$args, before: $before, after: $after))) {
            return true;
        }

        // Rows the old API wrote before its fix hashed an absent before/after by omitting the
        // key while the column stored NULL; only NULL columns get this second look.
        $omit = new \stdClass;
        $variants = [];
        if ($before === null) {
            $variants[] = [$omit, $after];
        }
        if ($after === null) {
            $variants[] = [$before, $omit];
        }
        if ($before === null && $after === null) {
            $variants[] = [$omit, $omit];
        }
        foreach ($variants as [$b, $a]) {
            if (hash_equals($e->hash, $this->computeHash(...$args, before: $b, after: $a, omitMarker: $omit))) {
                return true;
            }
        }

        return false;
    }

    private function computeHash(
        ?string $prevHash,
        string $action,
        string $entityType,
        ?string $entityId,
        ?string $actorId,
        ?string $tenantId,
        mixed $before,
        mixed $after,
        ?object $omitMarker = null,
    ): string {
        // Keys whose value is JavaScript `undefined` are dropped; `prev` is always present.
        $payload = new \stdClass;
        $payload->prev = $prevHash;
        $payload->action = $action;
        $payload->entityType = $entityType;
        if ($entityId !== null) {
            $payload->entityId = $entityId;
        }
        if ($actorId !== null) {
            $payload->actorId = $actorId;
        }
        if ($tenantId !== null) {
            $payload->tenantId = $tenantId;
        }
        if ($omitMarker === null || $before !== $omitMarker) {
            $payload->before = $before;
        }
        if ($omitMarker === null || $after !== $omitMarker) {
            $payload->after = $after;
        }

        return hash('sha256', StableJson::encode($payload));
    }
}
