<?php

namespace App\Console\Commands;

use App\Http\Controllers\ReportController;
use App\Support\Reports;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Scheduled reports (modules/analytics/jobs/report-schedule.ts): run every report whose cadence is
 * due and queue one e-mail per recipient through notification_deliveries (sent by
 * akechi:deliver-notifications) with the first 20 rows as CSV.
 */
class RunScheduledReports extends Command
{
    protected $signature = 'akechi:run-reports';

    protected $description = 'Run due scheduled reports and queue their e-mails';

    public function handle(): int
    {
        $now = CarbonImmutable::now();
        $base = rtrim((string) config('app.web_url'), '/');
        [$ran, $emailed, $failed] = [0, 0, 0];
        foreach (DB::table('report_definitions')->whereNull('deleted_at')->where('schedule_frequency', '<>', 'NONE')->get() as $report) {
            $last = $report->last_run_at ? CarbonImmutable::parse($report->last_run_at, 'UTC') : null;
            $recipients = json_decode($report->schedule_recipients ?? '[]', true) ?: [];
            if (! Reports::isScheduleDue($report->schedule_frequency, $last, $now) || ! $recipients) {
                continue;
            }
            try {
                $rendered = Reports::run(ReportController::spec($report), $report->tenant_id);
                $ran++;
                $head = ['rows' => array_slice($rendered['rows'], 0, 20)] + $rendered;
                $omitted = $rendered['rowCount'] - count($head['rows']);
                $subject = "{$report->name} — {$rendered['rowCount']} ".($rendered['rowCount'] === 1 ? 'row' : 'rows');
                $body = implode("\n", array_filter([
                    $report->name, $report->description ?? '', '', Reports::toCsv($head),
                    $omitted > 0 ? "\n… and {$omitted} more. Open the report to see all of them:" : "\nOpen the report:",
                    "{$base}/reports",
                ], fn ($line) => $line !== ''));
                foreach ($recipients as $to) {
                    DB::table('notification_deliveries')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $report->tenant_id,
                        'user_id' => $report->owner_id, 'kind' => 'analytics.report.scheduled', 'channel' => 'EMAIL', 'status' => 'PENDING',
                        'to' => $to, 'subject' => $subject, 'body' => $body, 'attempts' => 0, 'next_attempt_at' => $now, 'created_at' => $now]);
                    $emailed++;
                }
                DB::table('report_definitions')->where('id', $report->id)->update(['last_run_at' => $now]);
                DB::table('report_runs')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $report->tenant_id, 'definition_id' => $report->id,
                    'run_by' => null, 'row_count' => $rendered['rowCount'], 'truncated' => $rendered['truncated'], 'duration_ms' => 0,
                    'format' => 'email', 'created_at' => $now]);
            } catch (\Throwable $e) {
                $failed++;
                $this->warn("{$report->entity}: {$e->getMessage()}");
            }
        }
        $this->info("ran {$ran}, emailed {$emailed}, failed {$failed}");

        return self::SUCCESS;
    }
}
