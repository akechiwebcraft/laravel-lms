<?php

namespace App\Console\Commands;

use App\Http\Controllers\PlatformController;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

/**
 * Send due webhook deliveries (port of platform/delivery/webhook-relay.ts): up to 20 at a time,
 * signed with `akechi-signature: t=<unix>,v1=<hmac-sha256(secret, "<t>.<body>")>`, ten-second
 * timeout, retried at 1/5/25/125/625 minutes and failed after six attempts.
 */
class RelayWebhooks extends Command
{
    protected $signature = 'akechi:relay-webhooks';

    protected $description = 'Deliver pending outbound webhooks';

    public function handle(): int
    {
        $now = CarbonImmutable::now();
        $due = DB::table('webhook_deliveries as d')->join('webhook_endpoints as e', 'e.id', '=', 'd.endpoint_id')
            ->where('d.status', 'PENDING')->where('d.next_attempt_at', '<=', $now)->orderBy('d.next_attempt_at')->limit(20)
            ->get(['d.*', 'e.url', 'e.secret', 'e.is_active', 'e.deleted_at as endpoint_deleted_at']);
        $result = ['delivered' => 0, 'retried' => 0, 'failed' => 0];
        foreach ($due as $d) {
            $set = fn (array $v) => DB::table('webhook_deliveries')->where('id', $d->id)->update($v);
            if (! $d->is_active || $d->endpoint_deleted_at) {
                $set(['status' => 'FAILED', 'last_error' => 'Endpoint is no longer active']);
                $result['failed']++;

                continue;
            }
            $body = json_encode(['event' => $d->event, 'id' => $d->id, 'occurredAt' => Iso::from($d->created_at),
                'data' => json_decode($d->payload ?? 'null')], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            $ts = $now->getTimestamp();
            $signature = hash_hmac('sha256', "{$ts}.{$body}", $d->secret);
            $attempts = (int) $d->attempts + 1;
            $status = null;
            $error = null;
            try {
                $response = Http::timeout(10)->withHeaders(['akechi-signature' => "t={$ts},v1={$signature}", 'akechi-event' => $d->event])
                    ->withBody($body, 'application/json')->post($d->url);
                $status = $response->status();
                if (! $response->successful()) {
                    $error = "HTTP {$status}";
                }
            } catch (\Throwable $e) {
                $error = $e->getMessage();
            }
            if ($error === null) {
                $set(['status' => 'DELIVERED', 'attempts' => $attempts, 'response_status' => $status, 'delivered_at' => $now, 'last_error' => null]);
                $result['delivered']++;
            } elseif (($backoff = PlatformController::webhookBackoffMs($attempts)) === null) {
                $set(['status' => 'FAILED', 'attempts' => $attempts, 'response_status' => $status, 'last_error' => mb_substr($error, 0, 1000)]);
                $result['failed']++;
            } else {
                $set(['attempts' => $attempts, 'response_status' => $status, 'last_error' => mb_substr($error, 0, 1000),
                    'next_attempt_at' => $now->addMilliseconds($backoff)]);
                $result['retried']++;
            }
        }
        $this->line(json_encode($result));

        return self::SUCCESS;
    }
}
