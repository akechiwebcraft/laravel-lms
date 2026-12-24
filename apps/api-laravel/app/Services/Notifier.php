<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Port of NotificationService::notify and templates/catalog.ts: writes the in-app notification
 * and, unless the person turned email off or is on a digest, queues an email delivery that
 * `akechi:deliver-notifications` sends.
 */
class Notifier
{
    public const KINDS = [
        'learn.enrollment.created', 'learn.qa.answered', 'learn.batch.assigned', 'learn.batch.transferred', 'learn.waitlist.promoted',
        'crm.lead.assigned', 'crm.task.assigned', 'hr.leave.requested', 'hr.leave.approved', 'hr.leave.rejected',
    ];

    /** @return array{title: string, body: ?string}|null */
    public static function render(string $kind, array $p): ?array
    {
        return match ($kind) {
            'learn.enrollment.created' => ['title' => "You were enrolled in “{$p['courseTitle']}”", 'body' => null],
            'learn.qa.answered' => ['title' => 'Your question received an answer', 'body' => $p['excerpt']],
            'learn.batch.assigned' => ['title' => "You were added to batch “{$p['batchName']}” in “{$p['courseTitle']}”", 'body' => null],
            'learn.batch.transferred' => ['title' => "You were moved to batch “{$p['batchName']}” in “{$p['courseTitle']}”", 'body' => null],
            'learn.waitlist.promoted' => ['title' => "A seat opened up — you are now in batch “{$p['batchName']}” in “{$p['courseTitle']}”", 'body' => null],
            'crm.lead.assigned' => ['title' => "A new enquiry from {$p['leadName']} was assigned to you", 'body' => null],
            'crm.task.assigned' => ['title' => "Follow up with {$p['leadName']}", 'body' => $p['title']],
            'hr.leave.requested' => ['title' => "{$p['staffName']} has applied for leave", 'body' => "{$p['dates']} · {$p['days']}"],
            'hr.leave.approved' => ['title' => "Your leave for {$p['dates']} was approved", 'body' => $p['days']],
            'hr.leave.rejected' => ['title' => "Your leave for {$p['dates']} was declined", 'body' => $p['days']],
            default => null,
        };
    }

    public function notify(string $tenantId, string $userId, string $kind, array $params, ?string $link = null): void
    {
        $disabled = DB::table('notification_preferences')->where('tenant_id', $tenantId)->where('user_id', $userId)->where('kind', $kind)->where('enabled', 0)->pluck('channel')->all();
        if (in_array('IN_APP', $disabled, true) && in_array('EMAIL', $disabled, true)) {
            return;
        }
        $message = self::render($kind, $params) ?? throw new \LogicException("No notification template for kind \"{$kind}\"");
        $recipient = DB::table('users')->where('id', $userId)->first(['email', 'status']);
        $now = now();
        if (! in_array('IN_APP', $disabled, true)) {
            DB::table('notifications')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $userId, 'kind' => $kind,
                'title' => $message['title'], 'body' => $message['body'], 'params' => json_encode($params), 'link' => $link, 'created_at' => $now]);
        }
        if (in_array('EMAIL', $disabled, true) || ! $recipient || $recipient->status !== 'ACTIVE') {
            return;
        }
        $digest = DB::table('notification_digests')->where('tenant_id', $tenantId)->where('user_id', $userId)->value('frequency');
        if ($digest && $digest !== 'IMMEDIATE') {
            return;
        }
        DB::table('notification_deliveries')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $userId, 'kind' => $kind,
            'channel' => 'EMAIL', 'status' => 'PENDING', 'to' => $recipient->email, 'subject' => $message['title'], 'body' => $message['body'],
            'params' => json_encode($params), 'link' => $link, 'attempts' => 0, 'next_attempt_at' => $now, 'created_at' => $now]);
    }

    /** HR's "2026-01-26 – 2026-01-27" and "1½ days" (contracts/hr formatHalfDays). */
    public static function dateRange(string $from, string $to): string
    {
        $a = substr($from, 0, 10);
        $b = substr($to, 0, 10);

        return $a === $b ? $a : "{$a} – {$b}";
    }

    public static function halfDays(int $halfDays): string
    {
        $whole = intdiv($halfDays, 2);
        $half = $halfDays % 2 === 1;
        if ($whole === 0) {
            return $half ? '½ day' : '0 days';
        }

        return $whole.($half ? '½' : '').' '.($whole === 1 && ! $half ? 'day' : 'days');
    }
}
