<?php

namespace App\Console\Commands;

use App\Support\Reports;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * The NestJS worker's export runner (modules/data/jobs/export-runner.ts): claim up to five PENDING
 * export jobs, write each CSV to `storage/app/private/exports/<tenant>/<job>.csv`, and expire READY
 * files past their 24 hours.
 */
class RunExports extends Command
{
    protected $signature = 'akechi:run-exports';

    protected $description = 'Produce pending CSV exports and expire old ones';

    public function handle(): int
    {
        $now = CarbonImmutable::now();
        $result = ['produced' => 0, 'failed' => 0, 'expired' => 0];
        $pending = DB::table('export_jobs')->where('status', 'PENDING')->orderBy('created_at')->limit(5)->get();
        foreach ($pending as $job) {
            // Claim it: a second runner that read the same row loses the race and skips it.
            if (DB::table('export_jobs')->where('id', $job->id)->where('status', 'PENDING')->update(['status' => 'RUNNING', 'started_at' => $now]) === 0) {
                continue;
            }
            try {
                if (! Reports::entity($job->entity)) {
                    throw new \RuntimeException("Unknown export subject: {$job->entity}");
                }
                $rendered = Reports::run(['entity' => $job->entity, 'columns' => json_decode($job->columns ?? '[]', true) ?: [],
                    'filters' => json_decode($job->filters ?? '[]', true) ?: [], 'groupBy' => null, 'aggregations' => [],
                    'sortColumn' => null, 'sortDir' => 'desc', 'rowLimit' => 5000], $job->tenant_id);
                $key = "exports/{$job->tenant_id}/{$job->id}.csv";
                Storage::disk('local')->put($key, Reports::toCsv($rendered));
                DB::table('export_jobs')->where('id', $job->id)->update(['status' => 'READY', 'storage_key' => $key,
                    'row_count' => $rendered['rowCount'], 'finished_at' => CarbonImmutable::now(), 'updated_at' => CarbonImmutable::now()]);
                $result['produced']++;
            } catch (\Throwable $e) {
                DB::table('export_jobs')->where('id', $job->id)->update(['status' => 'FAILED', 'error' => mb_substr($e->getMessage(), 0, 500),
                    'finished_at' => CarbonImmutable::now(), 'updated_at' => CarbonImmutable::now()]);
                $result['failed']++;
            }
        }
        foreach (DB::table('export_jobs')->where('status', 'READY')->where('expires_at', '<', $now)->limit(20)->get() as $job) {
            if ($job->storage_key) {
                Storage::disk('local')->delete($job->storage_key);
            }
            DB::table('export_jobs')->where('id', $job->id)->update(['status' => 'EXPIRED', 'storage_key' => null, 'updated_at' => $now]);
            $result['expired']++;
        }
        $this->info("produced {$result['produced']}, failed {$result['failed']}, expired {$result['expired']}");

        return self::SUCCESS;
    }
}
