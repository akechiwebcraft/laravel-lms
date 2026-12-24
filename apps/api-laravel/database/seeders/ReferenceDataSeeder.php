<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Reference data every environment needs, production included: the permission catalog (it IS
 * the authorization schema), the system role templates, the plans and the feature flags.
 *
 * A port of the reference half of the original NestJS seed. The catalog comes from
 * data/authz-catalog.json, a snapshot of packages/authz written by
 * scripts/export-authz-catalog.ts — rerun that after changing the catalog.
 *
 * Safe to run again: everything is find-then-write, and nothing an operator may have changed
 * (a plan's limits, a flag's on/off state) is overwritten.
 */
class ReferenceDataSeeder extends Seeder
{
    public function run(): void
    {
        $catalog = self::catalog();

        $this->permissions($catalog['permissions']);
        $this->roleTemplates($catalog['roles']);
        $this->plans();
        $this->featureFlags();
    }

    /** @return array{permissions: list<array<string, mixed>>, roles: list<array<string, mixed>>} */
    public static function catalog(): array
    {
        $path = __DIR__.'/data/authz-catalog.json';
        $catalog = json_decode((string) file_get_contents($path), true);
        if (! is_array($catalog) || empty($catalog['permissions']) || empty($catalog['roles'])) {
            throw new RuntimeException("The permission catalog snapshot is missing or empty: {$path}");
        }

        return $catalog;
    }

    /** @param list<array<string, mixed>> $permissions */
    private function permissions(array $permissions): void
    {
        foreach ($permissions as $p) {
            DB::table('permissions')->updateOrInsert(['key' => $p['key']], [
                'module' => $p['module'],
                'resource' => $p['resource'],
                'action' => $p['action'],
                'description' => $p['description'],
                'is_system' => $p['isSystem'],
                'sensitive' => $p['sensitive'],
            ]);
        }

        // A key removed from the catalog must not linger in the database granting access.
        // role_permissions rows go with it (cascade).
        $stale = DB::table('permissions')->whereNotIn('key', array_column($permissions, 'key'))->pluck('key');
        if ($stale->isNotEmpty()) {
            DB::table('permissions')->whereIn('key', $stale)->delete();
            $this->command?->warn('  removed '.$stale->count().' stale permission(s): '.$stale->implode(', '));
        }

        $this->command?->info('  '.count($permissions).' permissions');
    }

    /** @param list<array<string, mixed>> $roles */
    private function roleTemplates(array $roles): void
    {
        foreach ($roles as $template) {
            // Not updateOrInsert on (tenant_id, key): tenant_id is NULL for a template, and a
            // unique index does not treat NULLs as equal, so it would not stop a duplicate.
            $id = DB::table('roles')->whereNull('tenant_id')->where('key', $template['key'])->value('id');
            $values = ['name' => $template['name'], 'description' => $template['description'], 'updated_at' => now()];

            if ($id) {
                DB::table('roles')->where('id', $id)->update($values);
            } else {
                $id = (string) Str::uuid();
                DB::table('roles')->insert($values + ['id' => $id, 'tenant_id' => null, 'key' => $template['key'], 'is_system' => true]);
            }

            self::syncGrants($id, $template['permissions']);
            $this->command?->info("  role template \"{$template['name']}\" → ".count($template['permissions']).' permissions');
        }
    }

    /** Replace a role's grants with exactly these keys. */
    public static function syncGrants(string $roleId, array $keys): void
    {
        DB::table('role_permissions')->where('role_id', $roleId)->delete();
        DB::table('role_permissions')->insert(array_map(
            fn (string $key) => ['role_id' => $roleId, 'permission_key' => $key],
            array_values(array_unique($keys)),
        ));
    }

    /**
     * The three plans of the NestJS migration 20260726160000_plans_and_tenant_settings.
     * Inserted only when absent: limits are edited from the platform console afterwards.
     */
    private function plans(): void
    {
        $plans = [
            ['key' => 'starter', 'name' => 'Starter', 'description' => 'For a single campus getting started.', 'price_minor' => 0, 'interval' => 'MONTHLY', 'max_seats' => 100, 'max_courses' => 25, 'storage_bytes' => 5368709120, 'ai_tokens_per_month' => 200000, 'sort_order' => 1],
            ['key' => 'growth', 'name' => 'Growth', 'description' => 'For a growing institute with several branches.', 'price_minor' => 1499900, 'interval' => 'MONTHLY', 'max_seats' => 1000, 'max_courses' => 250, 'storage_bytes' => 107374182400, 'ai_tokens_per_month' => 2000000, 'sort_order' => 2],
            ['key' => 'enterprise', 'name' => 'Enterprise', 'description' => 'Unlimited scale, negotiated commercially.', 'price_minor' => 0, 'interval' => 'YEARLY', 'max_seats' => null, 'max_courses' => null, 'storage_bytes' => null, 'ai_tokens_per_month' => null, 'sort_order' => 3],
        ];

        foreach ($plans as $plan) {
            DB::table('plans')->insertOrIgnore($plan + ['currency' => 'INR', 'is_public' => true, 'updated_at' => now()]);
        }

        $this->command?->info('  '.count($plans).' plans');
    }

    /** Only flags the code actually reads. The description is refreshed; the on/off state is not. */
    private function featureFlags(): void
    {
        $flags = [
            ['key' => 'public-site', 'description' => 'Serve institutes’ public websites. Turning this off takes every institute’s site offline, whatever their own settings say.', 'is_enabled' => true],
        ];

        foreach ($flags as $flag) {
            $exists = DB::table('feature_flags')->where('key', $flag['key'])->exists();
            if ($exists) {
                DB::table('feature_flags')->where('key', $flag['key'])->update(['description' => $flag['description'], 'updated_at' => now()]);
            } else {
                DB::table('feature_flags')->insert($flag + ['id' => (string) Str::uuid(), 'updated_at' => now()]);
            }
        }

        $this->command?->info('  '.count($flags).' feature flag(s)');
    }
}
