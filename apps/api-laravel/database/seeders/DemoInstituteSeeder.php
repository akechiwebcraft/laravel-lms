<?php

namespace Database\Seeders;

use App\Services\PasswordService;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The demo institute: Sunrise Academy, flagged is_demo, with one account per persona.
 * A port of the demo half of the original NestJS seed — the same people, roles and
 * password, and no invented courses or records (those are created by using the product).
 *
 * Never runs in production (DatabaseSeeder checks). Safe to run again.
 */
class DemoInstituteSeeder extends Seeder
{
    public const PASSWORD = 'Akechi!2026';

    private const PEOPLE = [
        ['email' => 'divya@akechi.local', 'name' => 'Divya Menon', 'role' => 'super-admin', 'scope' => 'GLOBAL'],
        ['email' => 'rajesh@sunrise.local', 'name' => 'Rajesh Kumar', 'role' => 'institute-admin', 'scope' => 'TENANT'],
        ['email' => 'meera@sunrise.local', 'name' => 'Meera Iyer', 'role' => 'academic-head', 'scope' => 'TENANT'],
        ['email' => 'arjun@sunrise.local', 'name' => 'Arjun Nair', 'role' => 'teacher', 'scope' => 'TENANT'],
        ['email' => 'sana@sunrise.local', 'name' => 'Sana Khan', 'role' => 'student', 'scope' => 'RECORD'],
        ['email' => 'vikram@sunrise.local', 'name' => 'Vikram Rao', 'role' => 'parent', 'scope' => 'RECORD'],
    ];

    public function run(): void
    {
        $tenantId = $this->tenant();
        $roleIds = $this->tenantRoles($tenantId);
        $hash = app(PasswordService::class)->hash(self::PASSWORD);

        foreach (self::PEOPLE as $person) {
            $this->person($tenantId, $roleIds[$person['role']] ?? null, $person, $hash);
        }

        $this->guardianLink($tenantId);

        $this->command?->info('  demo tenant "Sunrise Academy" with '.count(self::PEOPLE).' users');
        $this->command?->info('  demo password for every seeded account: '.self::PASSWORD);
    }

    private function tenant(): string
    {
        $id = DB::table('tenants')->where('slug', 'sunrise')->value('id');
        if ($id) {
            return $id;
        }

        $id = (string) Str::uuid();
        // Growth, not Starter: the demo carries more people and courses than the free tier allows.
        DB::table('tenants')->insert(['id' => $id, 'slug' => 'sunrise', 'name' => 'Sunrise Academy', 'status' => 'ACTIVE', 'plan_key' => 'growth', 'is_demo' => true, 'updated_at' => now()]);
        DB::table('tenant_branding')->insert(['tenant_id' => $id, 'updated_at' => now()]);

        // `localhost` is a local-dev convenience only: with a second tenant it would be ambiguous.
        foreach ([['sunrise.localhost', true], ['localhost', false]] as [$host, $primary]) {
            DB::table('tenant_domains')->insertOrIgnore(['id' => (string) Str::uuid(), 'tenant_id' => $id, 'host' => $host, 'is_primary' => $primary, 'verified_at' => now()]);
        }
        foreach ([['Main campus', 'MAIN'], ['North centre', 'NORTH']] as [$name, $code]) {
            DB::table('branches')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $id, 'name' => $name, 'code' => $code]);
        }

        return $id;
    }

    /**
     * Tenant copies of the system templates, their grants re-synced on every run so a key added
     * to a template reaches the tenant roles too.
     *
     * @return array<string, string> role key → id
     */
    private function tenantRoles(string $tenantId): array
    {
        $ids = [];
        foreach (DB::table('roles')->whereNull('tenant_id')->get() as $template) {
            $id = DB::table('roles')->where('tenant_id', $tenantId)->where('key', $template->key)->value('id');
            if (! $id) {
                $id = (string) Str::uuid();
                DB::table('roles')->insert(['id' => $id, 'tenant_id' => $tenantId, 'key' => $template->key, 'name' => $template->name, 'description' => $template->description, 'is_system' => true, 'updated_at' => now()]);
            }

            ReferenceDataSeeder::syncGrants($id, DB::table('role_permissions')->where('role_id', $template->id)->pluck('permission_key')->all());
            $ids[$template->key] = $id;
        }

        return $ids;
    }

    /** @param array{email: string, name: string, role: string, scope: string} $person */
    private function person(string $tenantId, ?string $roleId, array $person, string $hash): void
    {
        $userId = DB::table('users')->where('email', $person['email'])->value('id');
        if (! $userId) {
            $userId = (string) Str::uuid();
            DB::table('users')->insert(['id' => $userId, 'email' => $person['email'], 'name' => $person['name'], 'email_verified_at' => now(), 'updated_at' => now()]);
            DB::table('credentials')->insert(['user_id' => $userId, 'password_hash' => $hash]);
        }

        if (! DB::table('user_tenant_memberships')->where('tenant_id', $tenantId)->where('user_id', $userId)->exists()) {
            DB::table('user_tenant_memberships')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $userId]);
        }

        if ($roleId) {
            $assigned = DB::table('user_roles')->where(['tenant_id' => $tenantId, 'user_id' => $userId, 'role_id' => $roleId, 'scope_type' => $person['scope']])->whereNull('scope_id')->exists();
            if (! $assigned) {
                DB::table('user_roles')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $userId, 'role_id' => $roleId, 'scope_type' => $person['scope']]);
            }
        }

        DB::table('permission_versions')->insertOrIgnore(['tenant_id' => $tenantId, 'user_id' => $userId, 'version' => 1]);
    }

    /** Vikram is a parent; without a guardian link to Sana his account can reach nothing. */
    private function guardianLink(string $tenantId): void
    {
        $guardian = DB::table('users')->where('email', 'vikram@sunrise.local')->value('id');
        $learner = DB::table('users')->where('email', 'sana@sunrise.local')->value('id');
        if (! $guardian || ! $learner) {
            return;
        }

        $key = ['tenant_id' => $tenantId, 'guardian_id' => $guardian, 'learner_id' => $learner];
        if (DB::table('guardian_links')->where($key)->exists()) {
            // Revive, not skip: unlinking soft-deletes this row, and a reseed restores the persona.
            DB::table('guardian_links')->where($key)->update(['deleted_at' => null, 'relationship' => 'Father', 'updated_at' => now()]);
        } else {
            DB::table('guardian_links')->insert($key + ['id' => (string) Str::uuid(), 'relationship' => 'Father', 'updated_at' => now()]);
        }
    }
}
