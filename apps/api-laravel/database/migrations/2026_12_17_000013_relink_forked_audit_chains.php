<?php

use App\Services\AuditService;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Until App\Database\MariaDbGrammar, datetimes were stored without milliseconds and the audit
 * writer picked "the newest row" by timestamp alone. Two rows in one second could then claim
 * the same parent, forking the chain (it happened once, on 2026-12-17, during the phase 2b
 * test run). This re-links each forked chain after checking every row still matches its own
 * content, and records the repair — with the old links — as an audit entry of its own.
 */
return new class extends Migration
{
    public function up(): void
    {
        $audit = app(AuditService::class);
        $forked = DB::table('audit_logs')->whereNotNull('prev_hash')->groupBy('tenant_id', 'prev_hash')
            ->havingRaw('COUNT(*) > 1')->pluck('tenant_id')->unique();
        foreach ($forked as $tenantId) {
            $old = $audit->relinkForks($tenantId);
            $audit->log(
                tenantId: $tenantId,
                actorId: null,
                action: 'audit.chain.relinked',
                entityType: 'AuditLog',
                entityId: null,
                before: ['rows' => $old],
                after: ['reason' => 'Two rows written in the same second claimed the same parent; rows re-linked in time order after verifying their content.', 'rewritten' => count($old)],
            );
        }
    }

    public function down(): void
    {
        // The old links are kept in the audit.chain.relinked entry; they are not restored.
    }
};
