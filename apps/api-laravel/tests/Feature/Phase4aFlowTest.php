<?php

namespace Tests\Feature;

use App\Services\PasswordService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 4a end to end against MariaDB: invitations into accounts, role editing that takes effect
 * on the next request, the password lifecycle, notifications, and the institute's own settings.
 */
class Phase4aFlowTest extends TestCase
{
    use RefreshDatabase;

    private string $tenantId;

    private string $otherTenantId;

    private string $adminId;

    private string $teacherId;

    private const ADMIN = [
        'identity.user.view', 'identity.user.export', 'identity.user.create', 'identity.user.import', 'identity.user.update',
        'identity.user.delete', 'identity.user.impersonate', 'identity.session.view', 'identity.session.delete',
        'identity.invitation.view', 'identity.invitation.create', 'identity.invitation.delete',
        'authz.permission.view', 'authz.role.view', 'authz.role.create', 'authz.role.update', 'authz.role.delete',
        'authz.assignment.view', 'authz.assignment.create', 'authz.assignment.delete', 'authz.override.view',
        'authz.override.create', 'authz.override.delete', 'authz.review.view', 'authz.delegation.create',
        'tenant.tenant.view', 'tenant.tenant.update', 'tenant.tenant.manage', 'tenant.settings.view', 'tenant.settings.update',
        'tenant.usage.view', 'tenant.branding.view', 'tenant.branding.update', 'tenant.domain.manage',
        'tenant.branch.view', 'tenant.branch.create', 'tenant.branch.update', 'tenant.branch.delete',
        'notification.delivery.view', 'notification.delivery.retry', 'crm.lead.view', 'learn.enrollment.view',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenantId = (string) Str::uuid();
        $this->otherTenantId = (string) Str::uuid();
        DB::table('plans')->insert(['key' => 'starter', 'name' => 'Starter', 'max_seats' => 4]);
        DB::table('tenants')->insert([
            ['id' => $this->tenantId, 'slug' => 'sunrise', 'name' => 'Sunrise', 'status' => 'ACTIVE', 'plan_key' => 'starter'],
            ['id' => $this->otherTenantId, 'slug' => 'moonrise', 'name' => 'Moonrise', 'status' => 'ACTIVE', 'plan_key' => 'starter'],
        ]);
        foreach (self::ADMIN as $key) {
            [$m, $r, $a] = explode('.', $key);
            DB::table('permissions')->insert(['key' => $key, 'module' => $m, 'resource' => $r, 'action' => $a, 'description' => $key]);
        }
        $this->adminId = $this->makeUser('rajesh@sunrise.local', 'Rajesh', 'institute-admin', self::ADMIN, true);
        $this->teacherId = $this->makeUser('arjun@sunrise.local', 'Arjun', 'teacher', [], true);
    }

    private function makeUser(string $email, string $name, string $roleKey, array $permissions, bool $system = false): string
    {
        $roleId = (string) Str::uuid();
        DB::table('roles')->insert(['id' => $roleId, 'tenant_id' => $this->tenantId, 'key' => $roleKey, 'name' => ucfirst($roleKey), 'is_system' => $system]);
        if ($permissions) {
            DB::table('role_permissions')->insert(array_map(fn ($p) => ['role_id' => $roleId, 'permission_key' => $p], $permissions));
        }
        $id = (string) Str::uuid();
        DB::table('users')->insert(['id' => $id, 'email' => $email, 'name' => $name]);
        DB::table('credentials')->insert(['user_id' => $id, 'password_hash' => app(PasswordService::class)->hash('Correct-Horse-9')]);
        DB::table('user_tenant_memberships')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'user_id' => $id]);
        DB::table('user_roles')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'user_id' => $id, 'role_id' => $roleId]);

        return $id;
    }

    private function login(string $email, string $password = 'Correct-Horse-9'): ?string
    {
        $this->flushHeaders();

        return $this->postJson('/v1/auth/login', ['email' => $email, 'password' => $password])->json('data.accessToken');
    }

    private function as(string $email, string $password = 'Correct-Horse-9'): static
    {
        return $this->withToken($this->login($email, $password));
    }

    public function test_an_invitation_becomes_an_account_and_the_seat_limit_holds(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->postJson('/v1/users', ['email' => 'arjun@sunrise.local', 'roleKey' => 'teacher'])->assertStatus(409);
        $token = $this->postJson('/v1/users', ['email' => 'Neha@Example.com', 'roleKey' => 'teacher'])->assertCreated()
            ->assertJsonPath('data.invited', true)->json('data.token');
        // A second invitation to the same address replaces the first.
        $token = $this->postJson('/v1/invitations', ['email' => 'neha@example.com', 'roleKey' => 'teacher'])->assertCreated()->json('data.token');
        $this->getJson('/v1/invitations')->assertJsonCount(1, 'data')->assertJsonMissingPath('data.0.tokenHash');

        $this->flushHeaders();
        $this->postJson('/v1/auth/invitations/lookup', ['token' => $token])->assertJsonPath('data.hasAccount', false)->assertJsonPath('data.tenantName', 'Sunrise');
        $this->postJson('/v1/auth/invitations/accept', ['token' => $token])->assertStatus(400);
        $this->postJson('/v1/auth/invitations/accept', ['token' => $token, 'name' => 'Neha', 'password' => 'short'])->assertStatus(422);
        $this->postJson('/v1/auth/invitations/accept', ['token' => $token, 'name' => 'Neha', 'password' => 'Neha-Password-2027'])
            ->assertJsonPath('data.accepted', true)->assertJsonPath('data.createdAccount', true);
        $this->postJson('/v1/auth/invitations/accept', ['token' => $token, 'name' => 'Neha', 'password' => 'Neha-Password-2027'])->assertStatus(401);
        $this->assertNotNull($this->login('neha@example.com', 'Neha-Password-2027'));

        // A seat is taken when an invitation is accepted, not while it is pending (QuotaService seats).
        $this->as('rajesh@sunrise.local');
        $one = $this->postJson('/v1/users', ['email' => 'one@example.com', 'roleKey' => 'teacher'])->assertCreated()->json('data.token');
        $this->flushHeaders()->postJson('/v1/auth/invitations/accept', ['token' => $one, 'name' => 'One', 'password' => 'One-Password-2027'])->assertOk();
        $this->as('rajesh@sunrise.local');
        $this->postJson('/v1/users', ['email' => 'two@example.com', 'roleKey' => 'teacher'])->assertStatus(403);

        $csv = UploadedFile::fake()->createWithContent('people.csv', "email,role\nbad,teacher\narjun@sunrise.local,teacher\nx@y.com,\n");
        $this->post('/v1/users/import', ['file' => $csv])->assertOk()->assertJsonPath('data.skipped', 1)->assertJsonPath('data.rejected', 2);
        $this->getJson('/v1/users/teachers')->assertJsonPath('data.includesCourses', false)->assertJsonCount(3, 'data.items');
        $this->get('/v1/users/export')->assertOk()->assertHeader('Content-Type', 'text/csv; charset=utf-8');
    }

    public function test_role_edits_overrides_and_delegations_apply_on_the_next_request(): void
    {
        $this->as('rajesh@sunrise.local');
        $roles = collect($this->getJson('/v1/authz/roles')->json('data'));
        $this->patchJson('/v1/authz/roles/'.$roles->firstWhere('key', 'teacher')['id'], ['name' => 'Tutor'])->assertStatus(403);
        $this->postJson('/v1/authz/roles', ['key' => 'Bad Key', 'name' => 'Bad'])->assertStatus(422);
        $this->postJson('/v1/authz/roles', ['key' => 'leads', 'name' => 'Leads', 'permissions' => ['crm.lead.nope']])->assertStatus(409);
        $roleId = $this->postJson('/v1/authz/roles', ['key' => 'leads', 'name' => 'Leads', 'permissions' => []])->assertCreated()->json('data.id');
        $this->postJson('/v1/authz/roles', ['key' => 'leads', 'name' => 'Leads again'])->assertStatus(409);
        $this->postJson('/v1/authz/assignments', ['userId' => $this->teacherId, 'roleId' => $roleId])->assertCreated()->assertJsonPath('data.scopeType', 'TENANT');
        $this->postJson('/v1/authz/assignments', ['userId' => $this->teacherId, 'roleId' => $roleId])->assertCreated();
        $this->assertSame(1, DB::table('user_roles')->where('role_id', $roleId)->count());

        $teacher = $this->login('arjun@sunrise.local');
        $this->flushHeaders()->withToken($teacher)->getJson('/v1/crm/leads')->assertStatus(403);
        $this->as('rajesh@sunrise.local')->patchJson("/v1/authz/roles/{$roleId}", ['permissions' => ['crm.lead.view']])->assertOk();
        // The same token now passes: grants are re-resolved per request.
        $this->flushHeaders()->withToken($teacher)->getJson('/v1/crm/leads')->assertOk();

        $override = $this->as('rajesh@sunrise.local')->postJson('/v1/authz/overrides', ['userId' => $this->teacherId, 'permissionKey' => 'crm.lead.view', 'effect' => 'DENY'])
            ->assertCreated()->json('data.id');
        $this->flushHeaders()->withToken($teacher)->getJson('/v1/crm/leads')->assertStatus(403);
        $this->as('rajesh@sunrise.local')->getJson("/v1/authz/review/{$this->teacherId}")->assertJsonPath('data.effectiveDenies', ['crm.lead.view']);
        $this->deleteJson("/v1/authz/overrides/{$override}")->assertJsonPath('data.deleted', true);
        $this->deleteJson("/v1/authz/roles/{$roleId}")->assertStatus(409);
        $clone = $this->postJson("/v1/authz/roles/{$roleId}/clone", ['newKey' => 'leads-two', 'newName' => 'Leads two'])
            ->assertJsonPath('data.permissions.0.permissionKey', 'crm.lead.view')->json('data.id');
        $this->deleteJson("/v1/authz/roles/{$clone}")->assertJsonPath('data.deleted', true);

        $this->postJson('/v1/authz/delegations', ['delegateId' => $this->adminId, 'endsAt' => '2099-01-01T00:00:00Z'])->assertStatus(409);
        $this->postJson('/v1/authz/delegations', ['delegateId' => $this->teacherId, 'endsAt' => '2020-01-01T00:00:00Z'])->assertStatus(409);
        $delegation = $this->postJson('/v1/authz/delegations', ['delegateId' => $this->teacherId, 'endsAt' => '2099-01-01T00:00:00Z'])->assertCreated()->json('data.id');
        $this->flushHeaders()->withToken($teacher)->getJson('/v1/tenants/current/usage')->assertOk();
        $this->as('rajesh@sunrise.local')->deleteJson("/v1/authz/delegations/{$delegation}")->assertJsonPath('data.revoked', true);
        $this->flushHeaders()->withToken($teacher)->getJson('/v1/tenants/current/usage')->assertStatus(403);
    }

    public function test_passwords_sessions_suspension_and_impersonation(): void
    {
        $first = $this->login('arjun@sunrise.local');
        $second = $this->login('arjun@sunrise.local');
        $this->withToken($first)->patchJson('/v1/auth/locale', ['locale' => 'fr-FR'])->assertStatus(422);
        $this->withToken($first)->patchJson('/v1/auth/locale', ['locale' => 'hi-IN'])->assertJsonPath('data.locale', 'hi-IN');
        $this->postJson('/v1/auth/change-password', ['currentPassword' => 'wrong', 'newPassword' => 'Another-Horse-99'])->assertStatus(401);
        $this->postJson('/v1/auth/change-password', ['currentPassword' => 'Correct-Horse-9', 'newPassword' => 'Another-Horse-99'])->assertJsonPath('data.changed', true);
        $this->flushHeaders()->withToken($first)->getJson('/v1/auth/me')->assertOk();
        $this->flushHeaders()->withToken($second)->getJson('/v1/auth/me')->assertStatus(401);

        $this->flushHeaders();
        $this->postJson('/v1/auth/forgot-password', ['email' => 'nobody@example.com'])->assertJsonPath('data.sent', true);
        $this->postJson('/v1/auth/forgot-password', ['email' => 'ARJUN@sunrise.local'])->assertJsonPath('data.sent', true);
        // Only the hash is stored, so plant a known token the way forgotPassword does.
        $token = str_repeat('k', 43);
        DB::table('password_resets')->update(['token_hash' => hash('sha256', $token)]);
        $this->postJson('/v1/auth/reset-password', ['token' => $token, 'password' => 'Third-Horse-999'])->assertJsonPath('data.reset', true);
        $this->postJson('/v1/auth/reset-password', ['token' => $token, 'password' => 'Third-Horse-999'])->assertStatus(401);
        $this->withToken($first)->getJson('/v1/auth/me')->assertStatus(401);
        $this->assertNotNull($this->login('arjun@sunrise.local', 'Third-Horse-999'));

        $this->as('rajesh@sunrise.local');
        $this->patchJson("/v1/users/{$this->adminId}", ['membershipStatus' => 'SUSPENDED'])->assertStatus(403);
        $this->deleteJson("/v1/users/{$this->adminId}")->assertStatus(403);
        $acting = $this->postJson("/v1/users/{$this->teacherId}/impersonate")->assertCreated()->assertJsonPath('data.actingAs.name', 'Arjun')->json('data.accessToken');
        $this->assertSame($this->adminId, json_decode(base64_decode(strtr(explode('.', $acting)[1], '-_', '+/')), true)['imp']);
        $sessions = $this->getJson("/v1/users/{$this->teacherId}/sessions")->assertJsonCount(2, 'data')->json('data');
        $this->deleteJson("/v1/users/{$this->teacherId}/sessions/{$sessions[0]['id']}")->assertJsonPath('data.revoked', true);
        $this->patchJson("/v1/users/{$this->teacherId}", ['membershipStatus' => 'SUSPENDED'])->assertJsonPath('data.membershipStatus', 'SUSPENDED');
        $this->assertNull($this->login('arjun@sunrise.local', 'Third-Horse-999'));
        $this->as('rajesh@sunrise.local')->deleteJson("/v1/users/{$this->teacherId}")->assertJsonPath('data.removed', true);
        $this->getJson("/v1/users/{$this->teacherId}")->assertNotFound();
    }

    public function test_notifications_are_private_to_their_tenant_and_preferences_are_honoured(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->postJson('/v1/users', ['email' => 'neha@example.com', 'roleKey' => 'teacher'])->assertCreated();
        foreach ([$this->tenantId, $this->otherTenantId] as $tenant) {
            DB::table('notifications')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenant, 'user_id' => $this->teacherId, 'kind' => 'crm.lead.assigned',
                'title' => 'Lead', 'body' => 'A lead', 'created_at' => now()]);
        }

        $this->as('arjun@sunrise.local');
        $this->putJson('/v1/notifications/preferences', ['kind' => 'crm.lead.assigned', 'channel' => 'EMAIL', 'enabled' => false])->assertOk();
        $this->getJson('/v1/notifications/unread-count')->assertJsonPath('data.unread', 1);
        $id = $this->getJson('/v1/notifications')->assertJsonCount(1, 'data.items')->json('data.items.0.id');
        $this->postJson("/v1/notifications/{$id}/read")->assertOk();
        $this->getJson('/v1/notifications?unread=true')->assertJsonCount(0, 'data.items');
        $this->getJson('/v1/notifications/deliveries')->assertStatus(403);

        // Assigning a lead notifies in-app; the EMAIL preference suppresses the email copy.
        $this->as('rajesh@sunrise.local')->postJson('/v1/crm/leads', ['name' => 'Amit', 'email' => 'amit@example.com', 'ownerId' => $this->teacherId]);
        $this->assertSame(0, DB::table('notification_deliveries')->where('user_id', $this->teacherId)->count());
    }

    public function test_institute_settings_branding_branches_and_status(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->patchJson('/v1/tenants/current/settings', ['currency' => 'rupees'])->assertStatus(422);
        $this->patchJson('/v1/tenants/current/settings', ['currency' => 'INR', 'academicYearStartMonth' => 6])->assertJsonPath('data.academicYearStartMonth', 6);
        $this->getJson('/v1/tenants/current/branding')->assertJsonPath('data.brandColor', '#5B5BD6');
        $this->patchJson('/v1/tenants/current/branding', ['brandColor' => '#112233'])->assertJsonPath('data.brandColor', '#112233');
        $this->getJson('/v1/tenants/current/usage')->assertJsonPath('data.seats.used', 2)->assertJsonPath('data.seats.limit', 4);
        $branch = $this->postJson('/v1/tenants/current/branches', ['name' => 'North', 'code' => 'NORTH'])->assertCreated()->json('data.id');
        $this->postJson('/v1/tenants/current/branches', ['name' => 'North again', 'code' => 'NORTH'])->assertStatus(409);
        $this->patchJson("/v1/tenants/current/branches/{$branch}", ['name' => 'North campus'])->assertJsonPath('data.name', 'North campus');
        $this->deleteJson("/v1/tenants/current/branches/{$branch}")->assertOk();
        $this->getJson('/v1/tenants/current/branches')->assertJsonCount(0, 'data');

        $teacher = $this->login('arjun@sunrise.local');
        $this->as('rajesh@sunrise.local')->postJson('/v1/tenants/current/status', ['status' => 'SUSPENDED', 'reason' => 'Unpaid'])->assertOk();
        $this->flushHeaders()->withToken($teacher)->getJson('/v1/auth/me')->assertStatus(401);
        $this->assertGreaterThan(0, DB::table('audit_logs')->where('action', 'tenant.tenant.status_changed')->count());
    }
}
