<?php

namespace App\Console\Commands;

use App\Http\Controllers\InsightController;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/** Score at-risk learners once a day per institute (port of insight/jobs/risk-pass.ts). */
class RiskPass extends Command
{
    protected $signature = 'akechi:risk-pass {--force : Score every institute now, even if scored in the last day}';

    protected $description = 'Recompute learner risk scores';

    public function handle(): int
    {
        $now = CarbonImmutable::now();
        $result = ['tenants' => 0, 'scored' => 0, 'high' => 0, 'failed' => []];
        foreach (DB::table('enrollments')->where('status', 'ACTIVE')->whereNull('deleted_at')->distinct()->pluck('tenant_id') as $tenantId) {
            $latest = DB::table('learner_risks')->where('tenant_id', $tenantId)->max('computed_at');
            if (! $this->option('force') && $latest && CarbonImmutable::parse($latest)->gt($now->subDay())) {
                continue;
            }
            try {
                $out = InsightController::computeRisks($tenantId, $now);
                $result['tenants']++;
                $result['scored'] += $out['scored'];
                $result['high'] += $out['high'];
            } catch (\Throwable $e) {
                $result['failed'][] = ['tenantId' => $tenantId, 'error' => $e->getMessage()];
            }
        }
        $this->line(json_encode($result));

        return self::SUCCESS;
    }
}
