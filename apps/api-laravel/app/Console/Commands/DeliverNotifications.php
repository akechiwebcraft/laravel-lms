<?php

namespace App\Console\Commands;

use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

/**
 * Port of delivery/outbox-relay.ts: sends due email deliveries, retrying with exponential back-off
 * (2 s × 2^attempts) and giving up after five attempts. Run it from the scheduler or by hand:
 *
 *   php artisan akechi:deliver-notifications
 *
 * Mail goes wherever MAIL_MAILER points; with the default `log` it lands in storage/logs.
 */
class DeliverNotifications extends Command
{
    protected $signature = 'akechi:deliver-notifications {--batch=20} {--max-attempts=5}';

    protected $description = 'Send pending notification emails';

    public function handle(): int
    {
        $base = rtrim((string) config('app.web_url'), '/');
        $max = (int) $this->option('max-attempts');
        $due = DB::table('notification_deliveries')->where('status', 'PENDING')->where('next_attempt_at', '<=', now())
            ->orderBy('next_attempt_at')->limit((int) $this->option('batch'))->get();
        $result = ['sent' => 0, 'retried' => 0, 'failed' => 0];
        foreach ($due as $row) {
            $attempts = (int) $row->attempts + 1;
            try {
                $text = implode("\n\n", array_filter([$row->body, $row->link ? $base.$row->link : null])) ?: $row->subject;
                Mail::raw($text, fn ($m) => $m->to($row->to)->subject($row->subject));
                DB::table('notification_deliveries')->where('id', $row->id)
                    ->update(['status' => 'SENT', 'sent_at' => now(), 'attempts' => $attempts, 'last_error' => null]);
                $result['sent']++;
            } catch (\Throwable $e) {
                $exhausted = $attempts >= $max;
                DB::table('notification_deliveries')->where('id', $row->id)->update([
                    'status' => $exhausted ? 'FAILED' : 'PENDING', 'attempts' => $attempts, 'last_error' => mb_substr($e->getMessage(), 0, 500),
                    'next_attempt_at' => CarbonImmutable::now()->addMilliseconds(2000 * 2 ** $attempts),
                ]);
                $result[$exhausted ? 'failed' : 'retried']++;
            }
        }
        $this->info("sent {$result['sent']}, retried {$result['retried']}, failed {$result['failed']}");

        return self::SUCCESS;
    }
}
