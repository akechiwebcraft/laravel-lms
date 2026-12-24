<?php

namespace Tests\Feature;

use App\Services\PasswordService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Sign-in end to end against MariaDB (database `akechi_lms_test`). */
class AuthFlowTest extends TestCase
{
    use RefreshDatabase;

    private string $tenantId;

    private string $otherTenantId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenantId = (string) Str::uuid();
        $this->otherTenantId = (string) Str::uuid();
        DB::table('plans')->insert(['key' => 'starter', 'name' => 'Starter', 'max_seats' => 100]);
        DB::table('tenants')->insert([
            ['id' => $this->tenantId, 'slug' => 'sunrise', 'name' => 'Sunrise Academy', 'status' => 'ACTIVE', 'plan_key' => 'starter'],
            ['id' => $this->otherTenantId, 'slug' => 'other', 'name' => 'Other School', 'status' => 'ACTIVE', 'plan_key' => 'starter'],
        ]);
        DB::table('tenant_domains')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'host' => 'localhost', 'verified_at' => now()]);
        DB::table('permissions')->insert([
            ['key' => 'identity.user.view', 'module' => 'identity', 'resource' => 'user', 'action' => 'view', 'description' => 'View people'],
            ['key' => 'audit.log.view', 'module' => 'audit', 'resource' => 'log', 'action' => 'view', 'description' => 'View audit log'],
        ]);
        foreach (['teacher' => 'Teacher', 'student' => 'Student', 'institute-admin' => 'Institute Admin'] as $key => $name) {
            DB::table('roles')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'key' => $key, 'name' => $name]);
        }
        $teacherRole = DB::table('roles')->where('key', 'teacher')->value('id');
        DB::table('role_permissions')->insert(['role_id' => $teacherRole, 'permission_key' => 'identity.user.view']);

        $this->makeUser('arjun@sunrise.local', 'Arjun Teacher', $this->tenantId, 'teacher');
        // Someone in another institute, who must never appear in this one's lists.
        $this->makeUser('outsider@other.local', 'Outsider', $this->otherTenantId, null);
    }

    private function makeUser(string $email, string $name, string $tenantId, ?string $roleKey): string
    {
        $id = (string) Str::uuid();
        DB::table('users')->insert(['id' => $id, 'email' => $email, 'name' => $name]);
        DB::table('credentials')->insert(['user_id' => $id, 'password_hash' => app(PasswordService::class)->hash('Correct-Horse-9')]);
        DB::table('user_tenant_memberships')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $id]);
        if ($roleKey) {
            DB::table('user_roles')->insert([
                'id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $id,
                'role_id' => DB::table('roles')->where('tenant_id', $tenantId)->where('key', $roleKey)->value('id'),
            ]);
        }

        return $id;
    }

    private function login(string $email = 'arjun@sunrise.local', string $password = 'Correct-Horse-9')
    {
        return $this->postJson('/v1/auth/login', ['email' => $email, 'password' => $password]);
    }

    public function test_login_returns_tokens_in_the_envelope_and_me_reports_permissions(): void
    {
        $res = $this->login()->assertOk()
            ->assertJsonPath('data.status', 'authenticated')
            ->assertJsonPath('data.user.email', 'arjun@sunrise.local')
            ->assertJsonStructure(['data' => ['accessToken', 'refreshToken', 'tenantId'], 'meta' => ['requestId']]);

        $this->withToken($res->json('data.accessToken'))->getJson('/v1/auth/me')->assertOk()
            ->assertJsonPath('data.memberships.0.roles', ['teacher'])
            ->assertJsonPath('data.permissions', ['identity.user.view']);
    }

    public function test_wrong_password_is_401_and_five_failures_lock_the_account(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->login(password: 'wrong')->assertStatus(401)->assertJsonPath('detail', 'Email or password is incorrect');
        }
        $this->login()->assertStatus(401)->assertJsonPath('detail', 'Too many attempts. Try again shortly or reset your password.');
    }

    public function test_a_reused_refresh_token_revokes_the_session(): void
    {
        $first = $this->login()->json('data');
        $second = $this->postJson('/v1/auth/refresh', ['refreshToken' => $first['refreshToken']])->assertOk()->json('data');

        $this->postJson('/v1/auth/refresh', ['refreshToken' => $first['refreshToken']])->assertStatus(401);
        // The whole family is gone, so even the newest token no longer works.
        $this->postJson('/v1/auth/refresh', ['refreshToken' => $second['refreshToken']])->assertStatus(401);
        $this->withToken($second['accessToken'])->getJson('/v1/auth/me')->assertStatus(401);
    }

    public function test_logout_ends_the_session(): void
    {
        $token = $this->login()->json('data.accessToken');
        $this->withToken($token)->postJson('/v1/auth/logout')->assertOk()->assertJsonPath('data.signedOut', true);
        $this->withToken($token)->getJson('/v1/auth/me')->assertStatus(401);
    }

    public function test_user_list_only_shows_the_callers_institute(): void
    {
        $token = $this->login()->json('data.accessToken');
        $this->withToken($token)->getJson('/v1/users')->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.email', 'arjun@sunrise.local');
    }

    public function test_missing_permission_is_403(): void
    {
        $token = $this->login()->json('data.accessToken');
        $this->withToken($token)->getJson('/v1/audit-logs')->assertStatus(403);
    }

    public function test_sign_up_refuses_admin_roles_and_writes_a_verifiable_audit_entry(): void
    {
        $body = ['email' => 'new@sunrise.local', 'password' => 'A-long-password-1', 'name' => 'New Person', 'phone' => '98765 43210'];

        $this->postJson('/v1/auth/register', $body + ['roleKey' => 'institute-admin'])->assertStatus(400);
        $this->postJson('/v1/auth/register', $body + ['roleKey' => 'student'])->assertOk()->assertJsonPath('data.registered', true);

        $this->assertSame('+919876543210', DB::table('users')->where('email', 'new@sunrise.local')->value('phone'));
        $this->assertSame(['valid' => true, 'verified' => 1], app(\App\Services\AuditService::class)->verifyChain($this->tenantId));
    }
}
