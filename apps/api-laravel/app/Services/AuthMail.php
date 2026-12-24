<?php

namespace App\Services;

use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * Port of AuthMailService. A failed send is logged, never thrown: the invitation or reset row
 * exists either way, and the caller still gets its answer.
 */
class AuthMail
{
    public function passwordReset(string $email, string $token): void
    {
        $link = rtrim((string) config('app.web_url'), '/').'/reset-password?token='.rawurlencode($token);
        $this->send($email, 'Reset your Akechi Lms password', implode("\n", [
            'Someone asked to reset the password for this email address.', '',
            "Open this link to choose a new password: {$link}", '',
            'The link works once and expires in an hour. If this was not you, ignore this',
            'email — nothing has changed, and your current password still works.',
        ]));
    }

    public function invitation(string $email, string $token, string $tenantName, string $invitedByName): void
    {
        $link = rtrim((string) config('app.web_url'), '/').'/invite/'.rawurlencode($token);
        $this->send($email, "{$invitedByName} invited you to {$tenantName} on Akechi Lms", implode("\n", [
            "{$invitedByName} has invited you to join {$tenantName} on Akechi Lms.", '',
            "Accept the invitation here: {$link}", '',
            'The link expires in 7 days.',
        ]));
    }

    private function send(string $to, string $subject, string $text): void
    {
        try {
            Mail::raw($text, fn ($m) => $m->to($to)->subject($subject));
        } catch (\Throwable $e) {
            Log::error("Failed to send \"{$subject}\" to {$to}: ".$e->getMessage());
        }
    }
}
