<?php

namespace App\Services;

use App\Support\ApiProblem;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Two-step sign-in (port of auth/service/mfa.service.ts): RFC 6238 TOTP, six digits, 30-second
 * steps with one step of drift either way, and eight single-use recovery codes stored as SHA-256.
 * A sign-in with MFA on returns a challenge — a short-lived session row marked `mfa_pending` —
 * which `/auth/mfa/verify` turns into a real session.
 */
class MfaService
{
    private const DIGITS = 6;

    private const STEP = 30;

    private const RECOVERY_COUNT = 8;

    private const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    /** @return array{secret: string, uri: string, recoveryCodes: list<string>} */
    public function enrol(string $userId, string $email): array
    {
        $existing = DB::table('mfa_secrets')->where('user_id', $userId)->where('method', 'TOTP')->first();
        if ($existing && $existing->verified) {
            throw ApiProblem::conflict('TOTP is already enabled. Disable it first to re-enrol.');
        }
        if ($existing) {
            DB::table('mfa_secrets')->where('id', $existing->id)->delete();
        }
        $secret = self::base32Encode(random_bytes(20));
        DB::table('mfa_secrets')->insert(['id' => (string) Str::uuid(), 'user_id' => $userId, 'method' => 'TOTP', 'secret' => $secret,
            'verified' => false, 'created_at' => CarbonImmutable::now()]);

        DB::table('mfa_recovery_codes')->where('user_id', $userId)->delete();
        $codes = [];
        for ($i = 0; $i < self::RECOVERY_COUNT; $i++) {
            $code = self::randomCode(10);
            $codes[] = $code;
            DB::table('mfa_recovery_codes')->insert(['id' => (string) Str::uuid(), 'user_id' => $userId, 'code_hash' => self::hashCode($code),
                'created_at' => CarbonImmutable::now()]);
        }
        $issuer = rawurlencode('Akechi Lms');
        $uri = "otpauth://totp/{$issuer}:".rawurlencode($email)."?secret={$secret}&issuer={$issuer}&algorithm=SHA1&digits=".self::DIGITS.'&period='.self::STEP;

        return ['secret' => $secret, 'uri' => $uri, 'recoveryCodes' => $codes];
    }

    public function confirm(string $userId, string $code): void
    {
        $record = DB::table('mfa_secrets')->where('user_id', $userId)->where('method', 'TOTP')->first();
        if (! $record || $record->verified) {
            throw ApiProblem::unauthorized('No pending MFA enrolment');
        }
        if (! self::verifyTotp($record->secret, $code)) {
            throw ApiProblem::unauthorized('Invalid code. Try again.');
        }
        DB::transaction(function () use ($record, $userId) {
            DB::table('mfa_secrets')->where('id', $record->id)->update(['verified' => true]);
            DB::table('users')->where('id', $userId)->update(['mfa_enabled' => true, 'updated_at' => CarbonImmutable::now()]);
        });
    }

    /** The challenge row a password sign-in gets instead of a session when MFA is on. */
    public function createChallenge(string $userId, string $tenantId): string
    {
        $id = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('sessions')->insert(['id' => $id, 'user_id' => $userId, 'tenant_id' => $tenantId, 'created_at' => $now, 'last_seen_at' => $now,
            'expires_at' => $now->addMinutes(5), 'revoked_reason' => 'mfa_pending']);

        return $id;
    }

    /** @return array{userId: string, tenantId: string} */
    public function verifyChallenge(string $challengeId, string $code): array
    {
        $challenge = DB::table('sessions')->where('id', $challengeId)->first();
        if (! $challenge || $challenge->revoked_reason !== 'mfa_pending' || CarbonImmutable::parse($challenge->expires_at)->isPast()) {
            throw ApiProblem::unauthorized('MFA challenge expired or invalid');
        }
        if (preg_match('/^[A-Z0-9]{10}$/', $code)) {
            $used = DB::table('mfa_recovery_codes')->where('user_id', $challenge->user_id)->where('code_hash', self::hashCode($code))
                ->whereNull('used_at')->limit(1)->update(['used_at' => CarbonImmutable::now()]);
            if (! $used) {
                throw ApiProblem::unauthorized('Invalid recovery code');
            }
        } else {
            $record = DB::table('mfa_secrets')->where('user_id', $challenge->user_id)->where('method', 'TOTP')->first();
            if (! $record || ! $record->verified || ! self::verifyTotp($record->secret, $code)) {
                throw ApiProblem::unauthorized('Invalid code');
            }
            DB::table('mfa_secrets')->where('id', $record->id)->update(['last_used_at' => CarbonImmutable::now()]);
        }
        DB::table('sessions')->where('id', $challengeId)->update(['revoked_at' => CarbonImmutable::now(), 'revoked_reason' => 'mfa_verified']);

        return ['userId' => $challenge->user_id, 'tenantId' => $challenge->tenant_id];
    }

    public function disable(string $userId): void
    {
        DB::transaction(function () use ($userId) {
            DB::table('mfa_secrets')->where('user_id', $userId)->delete();
            DB::table('mfa_recovery_codes')->where('user_id', $userId)->delete();
            DB::table('users')->where('id', $userId)->update(['mfa_enabled' => false, 'updated_at' => CarbonImmutable::now()]);
        });
    }

    // ---- RFC 6238 / RFC 4648 ---------------------------------------------------------------

    public static function verifyTotp(string $secret, string $code, ?int $now = null): bool
    {
        $now ??= time();
        for ($offset = -1; $offset <= 1; $offset++) {
            if (hash_equals(self::totp($secret, intdiv($now + $offset * self::STEP, self::STEP)), $code)) {
                return true;
            }
        }

        return false;
    }

    public static function totp(string $secret, int $counter): string
    {
        $hash = hash_hmac('sha1', pack('J', $counter), self::base32Decode($secret), true);
        $offset = ord($hash[19]) & 0x0F;
        $binary = ((ord($hash[$offset]) & 0x7F) << 24) | (ord($hash[$offset + 1]) << 16) | (ord($hash[$offset + 2]) << 8) | ord($hash[$offset + 3]);

        return str_pad((string) ($binary % 10 ** self::DIGITS), self::DIGITS, '0', STR_PAD_LEFT);
    }

    public static function base32Encode(string $bytes): string
    {
        $bits = 0;
        $value = 0;
        $out = '';
        foreach (str_split($bytes) as $char) {
            $value = (($value << 8) | ord($char)) & 0xFFFF;
            $bits += 8;
            while ($bits >= 5) {
                $out .= self::BASE32[($value >> ($bits - 5)) & 31];
                $bits -= 5;
            }
        }
        if ($bits > 0) {
            $out .= self::BASE32[($value << (5 - $bits)) & 31];
        }

        return $out;
    }

    public static function base32Decode(string $encoded): string
    {
        $bits = 0;
        $value = 0;
        $out = '';
        foreach (str_split(rtrim(strtoupper($encoded), '=')) as $char) {
            $idx = strpos(self::BASE32, $char);
            if ($idx === false) {
                continue;
            }
            $value = (($value << 5) | $idx) & 0xFFFF;
            $bits += 5;
            if ($bits >= 8) {
                $out .= chr(($value >> ($bits - 8)) & 0xFF);
                $bits -= 8;
            }
        }

        return $out;
    }

    private static function hashCode(string $code): string
    {
        return hash('sha256', strtoupper($code));
    }

    private static function randomCode(int $length): string
    {
        $chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        $out = '';
        for ($i = 0; $i < $length; $i++) {
            $out .= $chars[random_int(0, strlen($chars) - 1)];
        }

        return $out;
    }
}
