<?php

namespace App\Support;

/**
 * Port of `toE164Phone` in packages/contracts/src/auth/auth.schema.ts: accept a number in
 * international form, or an Indian mobile with or without 0 / 91 in front (+91 assumed).
 */
final class Phone
{
    public static function toE164(string $input): ?string
    {
        $compact = preg_replace('/[\s\-().]/', '', trim($input));
        if (preg_match('/^\+[1-9]\d{7,14}$/', $compact)) {
            return $compact;
        }
        if (preg_match('/^(?:0|91)?([6-9]\d{9})$/', $compact, $m)) {
            return '+91'.$m[1];
        }

        return null;
    }
}
