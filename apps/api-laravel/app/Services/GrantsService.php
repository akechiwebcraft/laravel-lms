<?php

namespace App\Services;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * Resolves a user's effective permissions in one tenant: every role assigned to them (and to
 * anyone who delegated to them), plus per-user ALLOW overrides; DENY overrides are returned
 * separately because a deny beats any grant. Port of the NestJS GrantsService.
 *
 * Cached for 60 seconds under the user's permission version, so a role change (which bumps
 * the version) is visible on the very next request.
 */
class GrantsService
{
    public function currentVersion(string $userId, string $tenantId): int
    {
        $version = DB::table('permission_versions')->where('tenant_id', $tenantId)->where('user_id', $userId)->value('version');

        return $version === null ? 1 : (int) $version;
    }

    /** A grant changed: the next request carries a stale version, so it re-resolves (GrantsService.bumpVersion). */
    public function bump(string $userId, string $tenantId): int
    {
        $row = DB::table('permission_versions')->where('tenant_id', $tenantId)->where('user_id', $userId);
        if ((clone $row)->exists()) {
            (clone $row)->update(['version' => DB::raw('version + 1'), 'updated_at' => now()]);
        } else {
            DB::table('permission_versions')->insert(['tenant_id' => $tenantId, 'user_id' => $userId, 'version' => 2, 'updated_at' => now()]);
        }

        return $this->currentVersion($userId, $tenantId);
    }

    /** Everyone holding a role whose permissions changed. */
    public function bumpRoleMembers(string $roleId, string $tenantId): int
    {
        $users = DB::table('user_roles')->where('tenant_id', $tenantId)->where('role_id', $roleId)->distinct()->pluck('user_id');
        foreach ($users as $userId) {
            $this->bump($userId, $tenantId);
        }

        return $users->count();
    }

    /** @return array{roles: list<string>, grants: list<string>, denies: list<string>, version: int} */
    public function resolve(string $userId, string $tenantId, ?int $knownVersion = null): array
    {
        $version = $knownVersion ?? $this->currentVersion($userId, $tenantId);

        return Cache::remember("grants:{$userId}:{$tenantId}:{$version}", 60,
            fn () => $this->resolveUncached($userId, $tenantId, $version));
    }

    /** @return array{roles: list<string>, grants: list<string>, denies: list<string>, version: int} */
    private function resolveUncached(string $userId, string $tenantId, int $version): array
    {
        $now = CarbonImmutable::now();

        $delegators = DB::getSchemaBuilder()->hasTable('permission_delegations')
            ? DB::table('permission_delegations')->where('tenant_id', $tenantId)->where('delegate_id', $userId)
                ->whereNull('revoked_at')->where('starts_at', '<=', $now)->where('ends_at', '>', $now)
                ->pluck('delegator_id')->all()
            : [];

        $assignments = DB::table('user_roles as ur')
            ->join('roles as r', 'r.id', '=', 'ur.role_id')
            ->where('ur.tenant_id', $tenantId)
            ->whereIn('ur.user_id', array_merge([$userId], $delegators))
            ->where(fn ($q) => $q->whereNull('ur.expires_at')->orWhere('ur.expires_at', '>', $now))
            ->whereNull('r.deleted_at')
            ->select('r.id', 'r.key')
            ->get();

        $roles = $assignments->pluck('key')->unique()->values()->all();
        $grants = DB::table('role_permissions')->whereIn('role_id', $assignments->pluck('id')->unique())
            ->pluck('permission_key')->all();

        $overrides = DB::table('user_permission_overrides')
            ->where('tenant_id', $tenantId)->where('user_id', $userId)
            ->where(fn ($q) => $q->whereNull('expires_at')->orWhere('expires_at', '>', $now))
            ->get(['permission_key', 'effect']);

        $denies = [];
        foreach ($overrides as $o) {
            if ($o->effect === 'DENY') {
                $denies[] = $o->permission_key;
            } else {
                $grants[] = $o->permission_key;
            }
        }

        return [
            'roles' => $roles,
            'grants' => array_values(array_unique($grants)),
            'denies' => array_values(array_unique($denies)),
            'version' => $version,
        ];
    }
}
