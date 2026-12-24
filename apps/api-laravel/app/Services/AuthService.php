<?php

namespace App\Services;

use App\Support\ApiProblem;
use App\Support\Iso;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Sign-in, sessions and "who am I". A port of the NestJS AuthService; the responses keep its
 * exact shapes (`packages/contracts/src/auth/auth.schema.ts`).
 */
class AuthService
{
    public function __construct(
        private PasswordService $passwords,
        private TokenService $tokens,
        private GrantsService $grants,
    ) {}

    /**
     * @param  array{ip: ?string, userAgent: ?string, tenantId: ?string}  $ctx
     * @return array<string, mixed>
     */
    public function login(string $email, string $password, array $ctx): array
    {
        $email = strtolower(trim($email));
        $user = DB::table('users')->where('email', $email)->whereNull('deleted_at')->first();
        $credential = $user ? DB::table('credentials')->where('user_id', $user->id)->first() : null;

        if (! $credential) {
            $this->passwords->burnTime($password);
            throw ApiProblem::unauthorized('Email or password is incorrect');
        }
        if ($credential->locked_until !== null && CarbonImmutable::parse($credential->locked_until, 'UTC')->isFuture()) {
            throw ApiProblem::unauthorized('Too many attempts. Try again shortly or reset your password.');
        }
        if ($user->status !== 'ACTIVE') {
            $this->passwords->burnTime($password);
            throw ApiProblem::unauthorized('Email or password is incorrect');
        }
        if (! $this->passwords->verify($credential->password_hash, $password)) {
            $failed = $credential->failed_count + 1;
            DB::table('credentials')->where('user_id', $user->id)
                ->update(['failed_count' => $failed, 'locked_until' => $this->passwords->lockoutUntil($failed)]);
            throw ApiProblem::unauthorized('Email or password is incorrect');
        }

        $update = ['failed_count' => 0, 'locked_until' => null];
        if ($this->passwords->needsRehash($credential->password_hash)) {
            $update['password_hash'] = $this->passwords->hash($password);
        }
        DB::table('credentials')->where('user_id', $user->id)->update($update);

        $memberships = $this->activeMemberships($user->id);
        if ($memberships->isEmpty()) {
            throw ApiProblem::unauthorized('This account is not a member of any institute');
        }

        $target = $memberships->firstWhere('tenant_id', $ctx['tenantId'])
            ?? ($memberships->count() === 1 ? $memberships->first() : null);

        if (! $target) {
            return [
                'status' => 'tenant_selection_required',
                'memberships' => $memberships->map(fn ($m) => [
                    'tenantId' => $m->tenant_id, 'tenantName' => $m->tenant_name, 'tenantSlug' => $m->tenant_slug, 'roles' => [],
                ])->values()->all(),
            ];
        }
        if ($ctx['tenantId'] && $target->tenant_id !== $ctx['tenantId']) {
            throw ApiProblem::unauthorized('This account is not a member of this institute');
        }
        if ($user->mfa_enabled) {
            // Checked after the password is proven, so a challenge never goes to someone without it.
            return ['status' => 'mfa_required', 'challengeId' => app(MfaService::class)->createChallenge($user->id, $target->tenant_id)];
        }

        return $this->establishSession($user->id, $target->tenant_id, $ctx);
    }

    /**
     * @param  array{ip: ?string, userAgent: ?string, tenantId?: ?string}  $ctx
     * @return array<string, mixed>
     */
    public function establishSession(string $userId, string $tenantId, array $ctx): array
    {
        $this->assertTenantActive($tenantId);

        $sessionId = (string) Str::uuid();
        $now = CarbonImmutable::now();
        DB::table('sessions')->insert([
            'id' => $sessionId,
            'user_id' => $userId,
            'tenant_id' => $tenantId,
            'ip' => $ctx['ip'],
            'user_agent' => $ctx['userAgent'],
            'created_at' => $now,
            'last_seen_at' => $now,
            'expires_at' => $now->addDays(config('akechi.session_ttl_days')),
        ]);

        $version = $this->grants->currentVersion($userId, $tenantId);
        $user = DB::table('users')->where('id', $userId)->first();

        return [
            'status' => 'authenticated',
            'tenantId' => $tenantId,
            'user' => $this->sessionUser($user),
            'accessToken' => $this->tokens->signAccessToken($userId, $tenantId, $sessionId, $version),
            'refreshToken' => $this->tokens->issueRefreshToken($sessionId),
        ];
    }

    /** @return array{accessToken: string, refreshToken: string} */
    public function refresh(string $presented): array
    {
        ['sessionId' => $sessionId, 'refreshToken' => $refreshToken] = $this->tokens->rotateRefreshToken($presented);
        $session = DB::table('sessions')->where('id', $sessionId)->first();
        $version = $this->grants->currentVersion($session->user_id, $session->tenant_id);

        return [
            'accessToken' => $this->tokens->signAccessToken($session->user_id, $session->tenant_id, $session->id, $version),
            'refreshToken' => $refreshToken,
        ];
    }

    /** @return array{accessToken: string, refreshToken: string} */
    public function switchTenant(string $userId, string $currentSessionId, string $tenantId, array $ctx): array
    {
        if (! $this->activeMemberships($userId)->firstWhere('tenant_id', $tenantId)) {
            throw ApiProblem::unauthorized('You are not a member of that institute');
        }
        $session = $this->establishSession($userId, $tenantId, $ctx);
        $this->tokens->revokeSession($currentSessionId, 'tenant_switched');

        return ['accessToken' => $session['accessToken'], 'refreshToken' => $session['refreshToken']];
    }

    /** @return array<string, mixed> */
    public function me(string $userId, string $tenantId): array
    {
        $user = DB::table('users')->where('id', $userId)->first();
        $resolved = $this->grants->resolve($userId, $tenantId);

        return [
            'user' => $this->sessionUser($user) + ['phone' => $user->phone],
            'tenantId' => $tenantId,
            'memberships' => $this->activeMemberships($userId)->map(fn ($m) => [
                'tenantId' => $m->tenant_id,
                'tenantName' => $m->tenant_name,
                'tenantSlug' => $m->tenant_slug,
                'roles' => $m->tenant_id === $tenantId ? $resolved['roles'] : [],
            ])->values()->all(),
            'permissions' => $resolved['grants'],
            'permissionVersion' => $resolved['version'],
        ];
    }

    /** @return list<array<string, mixed>> */
    public function listSessions(string $userId, string $currentSessionId): array
    {
        return DB::table('sessions')->where('user_id', $userId)->whereNull('revoked_at')
            ->where('expires_at', '>', CarbonImmutable::now())->orderByDesc('last_seen_at')->limit(50)->get()
            ->map(fn ($s) => [
                'id' => $s->id,
                'ip' => $s->ip,
                'userAgent' => $s->user_agent,
                'createdAt' => Iso::from($s->created_at),
                'lastSeenAt' => Iso::from($s->last_seen_at),
                'isCurrent' => $s->id === $currentSessionId,
            ])->all();
    }

    public function logoutAll(string $userId): int
    {
        $ids = DB::table('sessions')->where('user_id', $userId)->whereNull('revoked_at')->pluck('id');
        foreach ($ids as $id) {
            $this->tokens->revokeSession($id, 'user_signed_out_everywhere');
        }

        return $ids->count();
    }

    private function activeMemberships(string $userId)
    {
        return DB::table('user_tenant_memberships as m')->join('tenants as t', 't.id', '=', 'm.tenant_id')
            ->where('m.user_id', $userId)->where('m.status', 'ACTIVE')->whereNull('m.deleted_at')->whereNull('t.deleted_at')
            ->orderBy('t.name')
            ->get(['m.tenant_id', 't.name as tenant_name', 't.slug as tenant_slug']);
    }

    private function assertTenantActive(string $tenantId): void
    {
        $tenant = DB::table('tenants')->where('id', $tenantId)->first(['status', 'name']);
        if (! $tenant) {
            throw ApiProblem::unauthorized('This institute no longer exists');
        }
        if (in_array($tenant->status, ['SUSPENDED', 'ARCHIVED'], true)) {
            throw ApiProblem::unauthorized("{$tenant->name} is ".strtolower($tenant->status).'. Contact your administrator.');
        }
    }

    /** @return array<string, mixed> */
    private function sessionUser(object $user): array
    {
        return [
            'id' => $user->id,
            'email' => $user->email,
            'name' => $user->name,
            'avatarUrl' => $user->avatar_url,
            'locale' => $user->locale,
            'mfaEnabled' => (bool) $user->mfa_enabled,
        ];
    }
}
