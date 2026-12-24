<?php

namespace App\Services;

use App\Support\ApiProblem;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/** Port of InvitationService: a 7-day, single-use link; only its SHA-256 is stored. */
class InvitationService
{
    private const TTL_DAYS = 7;

    public function __construct(private PasswordService $passwords, private AuthMail $mail) {}

    /** @return array{token: string, invitationId: string} */
    public function create(string $tenantId, string $email, string $roleKey, string $invitedBy): array
    {
        $email = strtolower(trim($email));
        $member = DB::table('user_tenant_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')
            ->where('m.tenant_id', $tenantId)->where('u.email', $email)->where('m.status', 'ACTIVE')->exists();
        if ($member) {
            throw ApiProblem::conflict('This person is already a member of this institute');
        }
        self::assertSeatAvailable($tenantId);
        DB::table('invitations')->where('tenant_id', $tenantId)->where('email', $email)->whereNull('accepted_at')->whereNull('revoked_at')
            ->update(['revoked_at' => now()]);
        $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $id = (string) Str::uuid();
        DB::table('invitations')->insert(['id' => $id, 'tenant_id' => $tenantId, 'email' => $email, 'role_key' => $roleKey, 'invited_by' => $invitedBy,
            'token_hash' => hash('sha256', $token), 'expires_at' => CarbonImmutable::now()->addDays(self::TTL_DAYS), 'created_at' => now()]);

        return ['token' => $token, 'invitationId' => $id];
    }

    public function send(string $tenantId, string $invitedBy, string $email, string $token): void
    {
        $tenant = DB::table('tenants')->where('id', $tenantId)->value('name') ?? 'your institute';
        $inviter = DB::table('users')->where('id', $invitedBy)->value('name') ?? 'An administrator';
        $this->mail->invitation(strtolower(trim($email)), $token, $tenant, $inviter);
    }

    public function preview(string $token): array
    {
        $inv = $this->live($token);
        $tenant = DB::table('tenants')->where('id', $inv->tenant_id)->value('name');

        return ['email' => $inv->email, 'tenantName' => $tenant, 'roleKey' => $inv->role_key, 'expiresAt' => \App\Support\Iso::from($inv->expires_at),
            'hasAccount' => DB::table('users')->where('email', $inv->email)->exists()];
    }

    /** @return array{userId: string, tenantId: string, createdAccount: bool} */
    public function accept(string $token, ?string $name, ?string $password): array
    {
        $inv = $this->live($token);
        $user = DB::table('users')->where('email', $inv->email)->first(['id', 'status']);
        if ($user && $user->status !== 'ACTIVE') {
            throw ApiProblem::unauthorized('This account is suspended');
        }
        if (! $user && ($name === null || $password === null)) {
            throw ApiProblem::badRequest('A name and password are required to create your account');
        }
        $alreadyActive = $user && DB::table('user_tenant_memberships')->where('tenant_id', $inv->tenant_id)->where('user_id', $user->id)
            ->where('status', 'ACTIVE')->whereNull('deleted_at')->exists();
        if (! $alreadyActive) {
            self::assertSeatAvailable($inv->tenant_id);
        }
        $hash = $user ? null : $this->passwords->hash($password);

        return DB::transaction(function () use ($inv, $user, $name, $hash) {
            $now = now();
            $userId = $user?->id;
            if (! $userId) {
                $userId = (string) Str::uuid();
                DB::table('users')->insert(['id' => $userId, 'email' => $inv->email, 'name' => $name, 'status' => 'ACTIVE',
                    'email_verified_at' => $now, 'created_at' => $now, 'updated_at' => $now]);
                DB::table('credentials')->insert(['user_id' => $userId, 'password_hash' => $hash]);
            }
            $membership = DB::table('user_tenant_memberships')->where('tenant_id', $inv->tenant_id)->where('user_id', $userId)->first();
            if ($membership) {
                DB::table('user_tenant_memberships')->where('id', $membership->id)->update(['status' => 'ACTIVE', 'deleted_at' => null]);
            } else {
                DB::table('user_tenant_memberships')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $inv->tenant_id, 'user_id' => $userId, 'status' => 'ACTIVE']);
            }
            $role = DB::table('roles')->whereNull('deleted_at')->where('key', $inv->role_key)
                ->where(fn ($q) => $q->where('tenant_id', $inv->tenant_id)->orWhere(fn ($s) => $s->whereNull('tenant_id')->where('is_system', 1)))
                ->orderByRaw('tenant_id IS NULL')->first();
            if ($role) {
                $exists = DB::table('user_roles')->where('tenant_id', $inv->tenant_id)->where('user_id', $userId)->where('role_id', $role->id)
                    ->where('scope_type', 'TENANT')->where('scope_id', $inv->tenant_id)->exists();
                if (! $exists) {
                    DB::table('user_roles')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $inv->tenant_id, 'user_id' => $userId, 'role_id' => $role->id,
                        'scope_type' => 'TENANT', 'scope_id' => $inv->tenant_id, 'granted_by' => $inv->invited_by]);
                }
                app(GrantsService::class)->bump($userId, $inv->tenant_id);
            }
            DB::table('invitations')->where('id', $inv->id)->update(['accepted_at' => $now]);

            return ['userId' => $userId, 'tenantId' => $inv->tenant_id, 'createdAccount' => $user === null];
        });
    }

    public function listPending(string $tenantId): array
    {
        return DB::table('invitations')->where('tenant_id', $tenantId)->whereNull('accepted_at')->whereNull('revoked_at')->where('expires_at', '>', now())
            ->orderByDesc('created_at')->get()->map(fn ($i) => [
                // The token hash stays here: it is a credential, and the list never needed it.
                'id' => $i->id, 'tenantId' => $i->tenant_id, 'email' => $i->email, 'roleKey' => $i->role_key, 'invitedBy' => $i->invited_by,
                'expiresAt' => \App\Support\Iso::from($i->expires_at), 'acceptedAt' => null, 'revokedAt' => null, 'createdAt' => \App\Support\Iso::from($i->created_at),
            ])->all();
    }

    public function revoke(string $tenantId, string $id): void
    {
        $inv = DB::table('invitations')->where('tenant_id', $tenantId)->where('id', $id)->first() ?? throw ApiProblem::notFound('Invitation not found');
        if ($inv->accepted_at) {
            throw ApiProblem::conflict('This invitation has already been accepted');
        }
        DB::table('invitations')->where('id', $id)->update(['revoked_at' => now()]);
    }

    public static function assertSeatAvailable(string $tenantId): void
    {
        $plan = DB::table('tenants as t')->join('plans as p', 'p.key', '=', 't.plan_key')->where('t.id', $tenantId)->first(['p.name', 'p.max_seats']);
        if (! $plan || $plan->max_seats === null) {
            return;
        }
        $used = DB::table('user_tenant_memberships')->where('tenant_id', $tenantId)->where('status', 'ACTIVE')->whereNull('deleted_at')->count();
        if ($used + 1 > $plan->max_seats) {
            throw ApiProblem::forbidden("Your {$plan->name} plan allows {$plan->max_seats} people. You are using {$used}. Upgrade the plan to add more.");
        }
    }

    private function live(string $token): object
    {
        $inv = DB::table('invitations')->where('token_hash', hash('sha256', $token))->first();
        if (! $inv || $inv->accepted_at || $inv->revoked_at || CarbonImmutable::parse($inv->expires_at, 'UTC')->isPast()) {
            throw ApiProblem::unauthorized('This invitation link is invalid or has expired');
        }

        return $inv;
    }
}
