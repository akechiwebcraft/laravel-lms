<?php

namespace App\Console\Commands;

use App\Http\Controllers\MarketplaceController;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/** Make the course copies institutes asked for (port of marketplace/jobs/import-runner.ts), five at a time. */
class RunMarketplaceImports extends Command
{
    protected $signature = 'akechi:run-imports';

    protected $description = 'Copy marketplace courses that institutes asked for';

    public function handle(): int
    {
        $result = ['copied' => 0, 'failed' => []];
        foreach (DB::table('marketplace_imports')->where('status', 'PENDING')->orderBy('created_at')->limit(5)->get() as $job) {
            $claimed = DB::table('marketplace_imports')->where('id', $job->id)->where('status', 'PENDING')
                ->update(['status' => 'RUNNING', 'started_at' => CarbonImmutable::now(), 'updated_at' => CarbonImmutable::now()]);
            if (! $claimed) {
                continue;
            }
            try {
                $courseId = MarketplaceController::copyCourse($job->listing_id, $job->tenant_id, $job->requested_by);
                DB::table('marketplace_imports')->where('id', $job->id)->update(['status' => 'DONE', 'course_id' => $courseId,
                    'finished_at' => CarbonImmutable::now(), 'updated_at' => CarbonImmutable::now()]);
                $result['copied']++;
            } catch (\Throwable $e) {
                DB::table('marketplace_imports')->where('id', $job->id)->update(['status' => 'FAILED', 'error' => mb_substr($e->getMessage(), 0, 1000),
                    'finished_at' => CarbonImmutable::now(), 'updated_at' => CarbonImmutable::now()]);
                $result['failed'][] = ['importId' => $job->id, 'error' => $e->getMessage()];
            }
        }
        $this->line(json_encode($result));

        return self::SUCCESS;
    }
}
