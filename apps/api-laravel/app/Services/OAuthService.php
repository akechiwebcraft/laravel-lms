<?php

namespace App\Services;

use App\Support\ApiProblem;
use Carbon\CarbonImmutable;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * Sign-in with Google, Microsoft or GitHub (port of oauth.service.ts + oauth-handoff.service.ts).
 *
 * A provider is offered only when both its client id and secret are set (OAUTH_<P>_ID / _SECRET).
 * The state is a signed, ten-minute JWT. After the callback the browser gets a one-time handoff
 * code (two minutes, stored hashed) that the web's BFF trades for tokens at `/auth/oauth/exchange`,
 * so tokens never travel in a URL.
 */
class OAuthService
{
    public const PROVIDERS = ['google', 'microsoft', 'github'];

    public function __construct(private TokenService $tokens, private GrantsService $grants) {}

    /** @return list<string> */
    public function configured(): array
    {
        return array_values(array_filter(self::PROVIDERS, function ($p) {
            $c = $this->config($p);

            return $c['clientId'] !== '' && $c['clientSecret'] !== '';
        }));
    }

    public function authorizationUrl(string $provider, ?string $tenantId): string
    {
        $c = $this->config($provider);
        if ($c['clientId'] === '' || $c['clientSecret'] === '') {
            throw ApiProblem::notFound('That sign-in provider is not configured');
        }
        $state = JWT::encode(['provider' => $provider, 'tenantId' => $tenantId, 'nonce' => bin2hex(random_bytes(16)), 'returnUrl' => '/',
            'exp' => time() + 600], $this->secret(), 'HS256');
        $params = ['client_id' => $c['clientId'], 'redirect_uri' => $c['redirectUri'], 'response_type' => 'code', 'scope' => implode(' ', $c['scopes']), 'state' => $state];
        if ($provider === 'google') {
            $params['access_type'] = 'offline';
        }

        return $c['authUrl'].'?'.http_build_query($params, '', '&', PHP_QUERY_RFC3986);
    }

    /** @return array{userId: string, tenantId: string, returnUrl: ?string} */
    public function handleCallback(string $provider, string $code, string $state): array
    {
        try {
            $payload = (array) JWT::decode($state, new Key($this->secret(), 'HS256'));
        } catch (\Throwable) {
            throw ApiProblem::unauthorized('Invalid or expired OAuth state');
        }
        if (($payload['provider'] ?? null) !== $provider) {
            throw ApiProblem::unauthorized('OAuth state mismatch');
        }
        $c = $this->config($provider);
        $token = Http::asForm()->acceptJson()->post($c['tokenUrl'], ['client_id' => $c['clientId'], 'client_secret' => $c['clientSecret'],
            'code' => $code, 'redirect_uri' => $c['redirectUri'], 'grant_type' => 'authorization_code']);
        if (! $token->successful() || ! $token->json('access_token')) {
            Log::error("OAuth token exchange failed: {$token->status()}");
            throw ApiProblem::unauthorized('OAuth authentication failed');
        }
        $profile = $this->profile($provider, $token->json('access_token'));
        $enum = strtoupper($provider);

        $identity = DB::table('user_identities')->where('provider', $enum)->where('provider_user_id', $profile['id'])->first();
        if ($identity) {
            $userId = $identity->user_id;
        } else {
            $userId = DB::table('users')->where('email', strtolower($profile['email']))->value('id');
            $now = CarbonImmutable::now();
            if (! $userId) {
                $userId = (string) Str::uuid();
                DB::table('users')->insert(['id' => $userId, 'email' => strtolower($profile['email']), 'name' => $profile['name'], 'avatar_url' => $profile['avatar'],
                    'email_verified_at' => $now, 'status' => 'ACTIVE', 'created_at' => $now, 'updated_at' => $now]);
            }
            DB::table('user_identities')->insert(['id' => (string) Str::uuid(), 'user_id' => $userId, 'provider' => $enum, 'provider_user_id' => $profile['id'],
                'created_at' => $now]);
        }
        $memberships = DB::table('user_tenant_memberships')->where('user_id', $userId)->where('status', 'ACTIVE')->pluck('tenant_id');
        $tenantId = $payload['tenantId'] ?? ($memberships->count() === 1 ? $memberships[0] : null);
        if (! $tenantId || ! $memberships->contains($tenantId)) {
            throw ApiProblem::unauthorized('Please select an institute before signing in');
        }

        return ['userId' => $userId, 'tenantId' => $tenantId, 'returnUrl' => $payload['returnUrl'] ?? null];
    }

    /** A session plus a two-minute, single-use code for it. */
    public function createHandoff(string $userId, string $tenantId, ?string $ip, ?string $userAgent, ?string $returnUrl): string
    {
        $code = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $now = CarbonImmutable::now();
        DB::transaction(function () use ($code, $now, $userId, $tenantId, $ip, $userAgent, $returnUrl) {
            $sessionId = (string) Str::uuid();
            DB::table('sessions')->insert(['id' => $sessionId, 'user_id' => $userId, 'tenant_id' => $tenantId, 'ip' => $ip, 'user_agent' => $userAgent,
                'created_at' => $now, 'last_seen_at' => $now, 'expires_at' => $now->addDays(30)]);
            DB::table('oauth_handoffs')->insert(['id' => (string) Str::uuid(), 'session_id' => $sessionId, 'code_hash' => hash('sha256', $code),
                'return_url' => $returnUrl, 'expires_at' => $now->addMinutes(2), 'created_at' => $now]);
        });

        return $code;
    }

    /** @return array{accessToken: string, refreshToken: string, tenantId: string, returnUrl: ?string} */
    public function exchange(string $code): array
    {
        $handoff = DB::table('oauth_handoffs as h')->join('sessions as s', 's.id', '=', 'h.session_id')->where('h.code_hash', hash('sha256', $code))
            ->first(['h.id', 'h.expires_at', 'h.return_url', 's.id as session_id', 's.user_id', 's.tenant_id', 's.revoked_at']);
        if (! $handoff || CarbonImmutable::parse($handoff->expires_at)->isPast() || $handoff->revoked_at) {
            throw ApiProblem::unauthorized('This sign-in link is invalid or has expired');
        }
        DB::table('oauth_handoffs')->where('id', $handoff->id)->delete();
        $version = $this->grants->currentVersion($handoff->user_id, $handoff->tenant_id);

        return ['accessToken' => $this->tokens->signAccessToken($handoff->user_id, $handoff->tenant_id, $handoff->session_id, $version),
            'refreshToken' => $this->tokens->issueRefreshToken($handoff->session_id), 'tenantId' => $handoff->tenant_id, 'returnUrl' => $handoff->return_url];
    }

    /** @return array{id: string, email: string, name: string, avatar: ?string} */
    private function profile(string $provider, string $accessToken): array
    {
        $get = fn (string $url) => Http::withToken($accessToken)->acceptJson()->get($url)->json() ?? [];
        if ($provider === 'google') {
            $d = $get('https://www.googleapis.com/oauth2/v2/userinfo');

            return ['id' => (string) ($d['id'] ?? ''), 'email' => $d['email'] ?? '', 'name' => $d['name'] ?? '', 'avatar' => $d['picture'] ?? null];
        }
        if ($provider === 'microsoft') {
            $d = $get('https://graph.microsoft.com/v1.0/me');

            return ['id' => (string) ($d['id'] ?? ''), 'email' => $d['mail'] ?? $d['userPrincipalName'] ?? '', 'name' => $d['displayName'] ?? '', 'avatar' => null];
        }
        $d = $get('https://api.github.com/user');
        $email = $d['email'] ?? null;
        if (! $email) {
            $emails = collect($get('https://api.github.com/user/emails'));
            $email = $emails->first(fn ($e) => ($e['primary'] ?? false) && ($e['verified'] ?? false))['email'] ?? $emails->first()['email'] ?? null;
        }
        if (! $email) {
            throw ApiProblem::unauthorized('GitHub account has no verified email');
        }

        return ['id' => (string) $d['id'], 'email' => $email, 'name' => $d['name'] ?? $d['login'], 'avatar' => $d['avatar_url'] ?? null];
    }

    private function config(string $provider): array
    {
        $base = rtrim((string) config('app.url'), '/');
        $env = fn (string $k) => (string) (config("akechi.oauth.{$provider}.{$k}") ?? '');

        return [
            'google' => ['authUrl' => 'https://accounts.google.com/o/oauth2/v2/auth', 'tokenUrl' => 'https://oauth2.googleapis.com/token', 'scopes' => ['openid', 'email', 'profile']],
            'microsoft' => ['authUrl' => 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', 'tokenUrl' => 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
                'scopes' => ['openid', 'email', 'profile', 'User.Read']],
            'github' => ['authUrl' => 'https://github.com/login/oauth/authorize', 'tokenUrl' => 'https://github.com/login/oauth/access_token', 'scopes' => ['user:email', 'read:user']],
        ][$provider] + ['clientId' => $env('id'), 'clientSecret' => $env('secret'), 'redirectUri' => "{$base}/v1/auth/oauth/{$provider}/callback"];
    }

    private function secret(): string
    {
        return (string) config('akechi.jwt.secret').':oauth-state';
    }
}
