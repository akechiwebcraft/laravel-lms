<?php

namespace App\Services;

use App\Support\ApiProblem;
use Carbon\CarbonImmutable;
use Firebase\JWT\ExpiredException;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Access tokens are short-lived HS256 JWTs (`sub` user, `tid` tenant, `sid` session, `pv`
 * permission version) — the same claims the NestJS API issued, so the web app's middleware can
 * keep reading `exp` to decide when to refresh.
 *
 * Refresh tokens are random, stored only as a SHA-256 hash, and rotate on every use. Presenting
 * one that was already used means it was copied: the whole family is revoked.
 */
class TokenService
{
    /** `$impersonatedBy` sets the `imp` claim: the administrator acting as this person. */
    public function signAccessToken(string $userId, string $tenantId, string $sessionId, int $version, ?string $impersonatedBy = null): string
    {
        $cfg = config('akechi.jwt');
        $now = time();

        return JWT::encode([
            'sub' => $userId,
            'tid' => $tenantId,
            'sid' => $sessionId,
            'pv' => $version,
            'iat' => $now,
            'exp' => $now + $cfg['access_ttl'],
            'iss' => $cfg['issuer'],
            'aud' => $cfg['audience'],
            'jti' => (string) Str::uuid(),
        ] + ($impersonatedBy ? ['imp' => $impersonatedBy] : []), $this->secret(), 'HS256');
    }

    /** @return array{sub: string, tid: string, sid: string, pv: int} */
    public function verifyAccessToken(string $token): array
    {
        $cfg = config('akechi.jwt');
        try {
            $claims = (array) JWT::decode($token, new Key($this->secret(), 'HS256'));
        } catch (ExpiredException) {
            throw ApiProblem::unauthorized('Session expired');
        } catch (Throwable) {
            throw ApiProblem::unauthorized('Invalid session');
        }
        if (($claims['iss'] ?? null) !== $cfg['issuer'] || ($claims['aud'] ?? null) !== $cfg['audience']
            || ! is_string($claims['sub'] ?? null) || ! is_string($claims['tid'] ?? null) || ! is_string($claims['sid'] ?? null)) {
            throw ApiProblem::unauthorized('Invalid session');
        }

        return ['sub' => $claims['sub'], 'tid' => $claims['tid'], 'sid' => $claims['sid'], 'pv' => (int) ($claims['pv'] ?? 1)];
    }

    public function issueRefreshToken(string $sessionId, ?string $familyId = null): string
    {
        $token = $this->randomToken();
        DB::table('refresh_tokens')->insert([
            'id' => (string) Str::uuid(),
            'session_id' => $sessionId,
            'token_hash' => hash('sha256', $token),
            'family_id' => $familyId ?? (string) Str::uuid(),
            'expires_at' => $this->refreshExpiry(),
            'created_at' => CarbonImmutable::now(),
        ]);

        return $token;
    }

    /** @return array{sessionId: string, refreshToken: string} */
    public function rotateRefreshToken(string $presented): array
    {
        $hash = hash('sha256', $presented);
        $existing = DB::table('refresh_tokens as rt')
            ->join('sessions as s', 's.id', '=', 'rt.session_id')
            ->where('rt.token_hash', $hash)
            ->select('rt.*', 's.revoked_at as session_revoked_at')
            ->first();

        if (! $existing) {
            throw ApiProblem::unauthorized('Invalid session');
        }
        if ($existing->used_at !== null) {
            Log::warning("Refresh token reuse detected for session {$existing->session_id}. Revoking family {$existing->family_id}.");
            $this->revokeFamily($existing->family_id, 'refresh_token_reuse');
            throw ApiProblem::unauthorized('Session revoked for your security. Please sign in again.');
        }
        if (CarbonImmutable::parse($existing->expires_at)->isPast()) {
            throw ApiProblem::unauthorized('Session expired');
        }
        if ($existing->session_revoked_at !== null) {
            throw ApiProblem::unauthorized('Session revoked');
        }

        $next = DB::transaction(function () use ($existing, $hash) {
            // Only the first of two racing refreshes wins; the loser sees a used token.
            $claimed = DB::table('refresh_tokens')->where('token_hash', $hash)->whereNull('used_at')
                ->update(['used_at' => CarbonImmutable::now()]);
            if ($claimed === 0) {
                throw ApiProblem::unauthorized('Invalid session');
            }
            $next = $this->randomToken();
            DB::table('refresh_tokens')->insert([
                'id' => (string) Str::uuid(),
                'session_id' => $existing->session_id,
                'token_hash' => hash('sha256', $next),
                'family_id' => $existing->family_id,
                'expires_at' => $this->refreshExpiry(),
                'created_at' => CarbonImmutable::now(),
            ]);
            DB::table('sessions')->where('id', $existing->session_id)->update(['last_seen_at' => CarbonImmutable::now()]);

            return $next;
        });

        return ['sessionId' => $existing->session_id, 'refreshToken' => $next];
    }

    public function revokeFamily(string $familyId, string $reason): void
    {
        $sessionIds = DB::table('refresh_tokens')->where('family_id', $familyId)->distinct()->pluck('session_id');
        DB::transaction(function () use ($familyId, $sessionIds, $reason) {
            DB::table('refresh_tokens')->where('family_id', $familyId)->delete();
            DB::table('sessions')->whereIn('id', $sessionIds)
                ->update(['revoked_at' => CarbonImmutable::now(), 'revoked_reason' => $reason]);
        });
    }

    public function revokeSession(string $sessionId, string $reason): void
    {
        DB::transaction(function () use ($sessionId, $reason) {
            DB::table('refresh_tokens')->where('session_id', $sessionId)->delete();
            DB::table('sessions')->where('id', $sessionId)
                ->update(['revoked_at' => CarbonImmutable::now(), 'revoked_reason' => $reason]);
        });
    }

    private function secret(): string
    {
        $secret = (string) config('akechi.jwt.secret');
        // Fail fast rather than sign tokens anyone could forge.
        if (strlen($secret) < 32) {
            throw new \RuntimeException('JWT_SECRET is missing or shorter than 32 characters.');
        }

        return $secret;
    }

    private function randomToken(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }

    private function refreshExpiry(): CarbonImmutable
    {
        return CarbonImmutable::now()->addDays(config('akechi.jwt.refresh_ttl_days'));
    }
}
