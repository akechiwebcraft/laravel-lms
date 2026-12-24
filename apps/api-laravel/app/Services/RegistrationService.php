<?php

namespace App\Services;

use App\Support\ApiProblem;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * Self-service sign-up into the institute the request's host belongs to. Only the roles in
 * `config('akechi.self_service_roles')` may be chosen; admin roles are granted by an admin.
 */
class RegistrationService
{
    public function __construct(private PasswordService $passwords, private AuditService $audit) {}

    /** @return list<array{key: string, name: string}> */
    public function registerableRoles(string $tenantId): array
    {
        $allowed = config('akechi.self_service_roles');
        $rows = DB::table('roles')->whereNull('deleted_at')->whereIn('key', $allowed)
            ->where(fn ($q) => $q->where('tenant_id', $tenantId)->orWhere(fn ($q) => $q->whereNull('tenant_id')->where('is_system', true)))
            ->get(['tenant_id', 'key', 'name']);

        // The institute's own role wins over the system template of the same key.
        $byKey = [];
        foreach ($rows as $row) {
            if ($row->tenant_id !== null || ! isset($byKey[$row->key])) {
                $byKey[$row->key] = ['key' => $row->key, 'name' => $row->name];
            }
        }

        return array_values($byKey);
    }

    /**
     * @param  array{email: string, name: string, password: string, phone: string, roleKey: string}  $input
     * @return array{userId: string, tenantId: string}
     */
    public function register(string $tenantId, array $input, ?string $ip, ?string $userAgent): array
    {
        if (! in_array($input['roleKey'], config('akechi.self_service_roles'), true)) {
            throw ApiProblem::badRequest('That role is not available for self-service sign-up');
        }
        $email = strtolower(trim($input['email']));
        if (DB::table('users')->where('email', $email)->exists()) {
            throw ApiProblem::conflict('An account with this email already exists. Try signing in instead.');
        }
        if (DB::table('users')->where('phone', $input['phone'])->exists()) {
            throw ApiProblem::conflict('An account with this phone number already exists. Try signing in instead.');
        }
        $this->assertSeatAvailable($tenantId);

        $hash = $this->passwords->hash($input['password']);
        $userId = (string) Str::uuid();
        $now = CarbonImmutable::now();

        DB::transaction(function () use ($tenantId, $input, $email, $hash, $userId, $now) {
            DB::table('users')->insert([
                'id' => $userId, 'email' => $email, 'phone' => $input['phone'], 'name' => $input['name'],
                'status' => 'ACTIVE', 'custom_fields' => '{}', 'created_at' => $now, 'updated_at' => $now,
            ]);
            DB::table('credentials')->insert(['user_id' => $userId, 'password_hash' => $hash, 'last_changed_at' => $now]);
            DB::table('user_tenant_memberships')->insert([
                'id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $userId, 'status' => 'ACTIVE', 'joined_at' => $now,
            ]);
            $roleId = DB::table('roles')->whereNull('deleted_at')->where('key', $input['roleKey'])
                ->where(fn ($q) => $q->where('tenant_id', $tenantId)->orWhere(fn ($q) => $q->whereNull('tenant_id')->where('is_system', true)))
                ->orderByRaw('tenant_id IS NULL')->value('id');
            if ($roleId) {
                DB::table('user_roles')->insert([
                    'id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $userId, 'role_id' => $roleId,
                    'scope_type' => 'TENANT', 'scope_id' => $tenantId, 'granted_by' => $userId, 'created_at' => $now,
                ]);
            }
        });

        try {
            $this->audit->log($tenantId, $userId, 'auth.register', 'User', $userId,
                after: ['email' => $email, 'roleKey' => $input['roleKey']], ip: $ip, userAgent: $userAgent);
        } catch (Throwable $e) {
            // The account exists; a failed audit write is logged, not shown to the new user.
            Log::error('Audit write failed for auth.register: '.$e->getMessage());
        }

        return ['userId' => $userId, 'tenantId' => $tenantId];
    }

    private function assertSeatAvailable(string $tenantId): void
    {
        $plan = DB::table('tenants as t')->join('plans as p', 'p.key', '=', 't.plan_key')->where('t.id', $tenantId)->first(['p.name', 'p.max_seats']);
        if (! $plan || $plan->max_seats === null) {
            return;
        }
        $used = DB::table('user_tenant_memberships')->where('tenant_id', $tenantId)->where('status', 'ACTIVE')->whereNull('deleted_at')->count();
        if ($used >= $plan->max_seats) {
            throw ApiProblem::forbidden("Your {$plan->name} plan allows {$plan->max_seats} people. You are using {$used}. Upgrade the plan to add more.");
        }
    }
}
