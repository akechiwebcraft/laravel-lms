<?php

namespace Tests\Feature;

use App\Http\Controllers\InsightController;
use App\Services\MfaService;
use App\Services\PasswordService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 4c-2 end to end against MariaDB: MFA, the public site, platform (flags, API keys,
 * webhooks), compliance, learner risk and path, the marketplace, and AI drafting.
 */
class Phase4c2FlowTest extends TestCase
{
    use RefreshDatabase;

    private string $tenantId;

    private string $otherTenantId;

    private string $courseId;

    private string $learnerId;

    private const ADMIN = [
        'cms.site.view', 'cms.site.manage', 'cms.page.view', 'cms.page.create', 'cms.page.update', 'cms.page.publish', 'cms.page.delete',
        'platform.flag.view', 'platform.flag.update', 'platform.apikey.view', 'platform.apikey.create', 'platform.apikey.delete',
        'platform.webhook.view', 'platform.webhook.create', 'platform.webhook.update', 'platform.webhook.delete', 'platform.webhook.retry',
        'audit.compliance.view', 'audit.compliance.manage', 'analytics.risk.view', 'analytics.risk.intervene',
        'marketplace.listing.view', 'marketplace.listing.publish', 'marketplace.listing.import', 'learn.enrollment.create', 'course.course.view',
        'ai.usage.view', 'ai.generate.question', 'ai.generate.course', 'self',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenantId = (string) Str::uuid();
        $this->otherTenantId = (string) Str::uuid();
        $this->courseId = (string) Str::uuid();
        DB::table('plans')->insert(['key' => 'starter', 'name' => 'Starter', 'max_seats' => 100, 'sort_order' => 1, 'ai_tokens_per_month' => 10000]);
        DB::table('tenants')->insert(['id' => $this->tenantId, 'slug' => 'sunrise', 'name' => 'Sunrise', 'status' => 'ACTIVE', 'plan_key' => 'starter']);
        DB::table('tenants')->insert(['id' => $this->otherTenantId, 'slug' => 'lotus', 'name' => 'Lotus', 'status' => 'ACTIVE', 'plan_key' => 'starter']);
        foreach ([...self::ADMIN, 'learn.path.own', 'ai.interview.practice'] as $key) {
            $parts = explode('.', $key);
            DB::table('permissions')->insertOrIgnore(['key' => $key, 'module' => $parts[0], 'resource' => $parts[1] ?? $parts[0], 'action' => $parts[2] ?? 'any', 'description' => $key]);
        }
        DB::table('feature_flags')->insert(['id' => (string) Str::uuid(), 'key' => 'public-site', 'description' => 'Public site', 'is_enabled' => true, 'updated_at' => now()]);
        DB::table('courses')->insert(['id' => $this->courseId, 'tenant_id' => $this->tenantId, 'title' => 'Number Systems', 'slug' => 'numbers',
            'level' => 'BEGINNER', 'language' => 'en', 'status' => 'PUBLISHED', 'custom_fields' => '{}', 'updated_at' => now()]);
        [$module, $unit] = [(string) Str::uuid(), (string) Str::uuid()];
        DB::table('course_modules')->insert(['id' => $module, 'tenant_id' => $this->tenantId, 'course_id' => $this->courseId, 'title' => 'Basics', 'position' => 0, 'updated_at' => now()]);
        DB::table('units')->insert(['id' => $unit, 'tenant_id' => $this->tenantId, 'module_id' => $module, 'title' => 'Counting', 'position' => 0, 'updated_at' => now()]);
        foreach (['Zero', 'One', 'Two'] as $i => $title) {
            DB::table('lessons')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'unit_id' => $unit, 'title' => $title, 'kind' => 'TEXT',
                'body' => "About $title", 'position' => $i, 'updated_at' => now()]);
        }
        $this->makeUser($this->tenantId, 'rajesh@sunrise.local', 'Rajesh', 'admin', self::ADMIN);
        $this->makeUser($this->otherTenantId, 'priya@lotus.local', 'Priya', 'admin', self::ADMIN);
        $this->learnerId = $this->makeUser($this->tenantId, 'sana@sunrise.local', 'Sana', 'student', ['learn.path.own', 'ai.interview.practice', 'self']);
    }

    private function makeUser(string $tenantId, string $email, string $name, string $roleKey, array $permissions): string
    {
        $roleId = (string) Str::uuid();
        DB::table('roles')->insert(['id' => $roleId, 'tenant_id' => $tenantId, 'key' => $roleKey, 'name' => ucfirst($roleKey)]);
        DB::table('role_permissions')->insert(array_map(fn ($p) => ['role_id' => $roleId, 'permission_key' => $p], $permissions));
        $id = (string) Str::uuid();
        DB::table('users')->insert(['id' => $id, 'email' => $email, 'name' => $name]);
        DB::table('credentials')->insert(['user_id' => $id, 'password_hash' => app(PasswordService::class)->hash('Correct-Horse-9')]);
        DB::table('user_tenant_memberships')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $id]);
        DB::table('user_roles')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $tenantId, 'user_id' => $id, 'role_id' => $roleId]);

        return $id;
    }

    private function as(string $email): static
    {
        $this->flushHeaders();

        return $this->withToken($this->postJson('/v1/auth/login', ['email' => $email, 'password' => 'Correct-Horse-9'])->json('data.accessToken'));
    }

    public function test_mfa_enrol_confirm_challenge_and_disable(): void
    {
        $this->as('sana@sunrise.local');
        $secret = $this->postJson('/v1/auth/mfa/enrol')->assertCreated()->json('data.secret');
        $this->postJson('/v1/auth/mfa/confirm', ['code' => '000000'])->assertStatus(401);
        $this->postJson('/v1/auth/mfa/confirm', ['code' => MfaService::totp($secret, intdiv(time(), 30))])->assertCreated();

        $this->flushHeaders();
        $challenge = $this->postJson('/v1/auth/login', ['email' => 'sana@sunrise.local', 'password' => 'Correct-Horse-9'])
            ->assertJsonPath('data.status', 'mfa_required')->json('data.challengeId');
        $this->postJson('/v1/auth/mfa/verify', ['challengeId' => $challenge, 'code' => '123456'])->assertStatus(401);
        $token = $this->postJson('/v1/auth/mfa/verify', ['challengeId' => $challenge, 'code' => MfaService::totp($secret, intdiv(time(), 30))])
            ->assertCreated()->json('data.accessToken');
        $this->withToken($token)->deleteJson('/v1/auth/mfa')->assertOk()->assertJsonPath('data.disabled', true);
    }

    public function test_public_site_shows_only_published_pages_and_webhooks_queue(): void
    {
        $this->as('rajesh@sunrise.local');
        $endpoint = $this->postJson('/v1/platform/webhooks', ['name' => 'CRM', 'url' => 'https://example.test/hook', 'events' => ['cms.page.published']])
            ->assertCreated()->json('data.id');
        $this->postJson('/v1/platform/webhooks', ['name' => 'Bad', 'url' => 'https://example.test/x', 'events' => ['nope']])->assertStatus(400);
        $this->putJson('/v1/cms/site', ['isPublished' => true, 'tagline' => 'Learn with us'])->assertOk();
        $page = $this->postJson('/v1/cms/pages', ['slug' => 'about', 'title' => 'About us', 'body' => 'Hello'])->assertCreated()->json('data.id');

        $this->flushHeaders();
        $this->getJson('/v1/public/institutes/sunrise/site/pages/about')->assertNotFound();
        $this->as('rajesh@sunrise.local')->postJson("/v1/cms/pages/{$page}/publish", ['published' => true])->assertCreated();
        $this->assertSame(1, DB::table('webhook_deliveries')->where('endpoint_id', $endpoint)->where('event', 'cms.page.published')->count());
        $this->flushHeaders();
        $this->getJson('/v1/public/institutes/sunrise/site/pages/about')->assertOk()->assertJsonPath('data.title', 'About us');

        $this->as('rajesh@sunrise.local')->putJson('/v1/platform/flags/public-site', ['enabled' => false])->assertOk();
        $this->flushHeaders();
        $this->getJson('/v1/public/institutes/sunrise/site')->assertNotFound();
    }

    public function test_api_keys_cannot_exceed_the_creators_grants(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->postJson('/v1/platform/api-keys', ['name' => 'Too wide', 'scopes' => ['billing.invoice.view']])->assertForbidden();
        $created = $this->postJson('/v1/platform/api-keys', ['name' => 'Sync', 'scopes' => ['course.course.view']])->assertCreated();
        $this->assertStringStartsWith('ak_', $created->json('data.token'));
        $this->assertNotSame($created->json('data.token'), DB::table('api_keys')->value('token_hash'));
        $this->deleteJson('/v1/platform/api-keys/'.$created->json('data.id'))->assertOk();
    }

    public function test_compliance_hold_blocks_retention_and_erasure(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->postJson('/v1/compliance/retention', ['subject' => 'AUDIT_LOG', 'retainDays' => 365])->assertCreated();
        $hold = $this->postJson('/v1/compliance/holds', ['reason' => 'Pending inspection by the board'])->assertCreated()->json('data.id');
        $this->postJson('/v1/compliance/retention/apply')->assertStatus(409);
        $dsr = $this->postJson('/v1/compliance/dsr', ['kind' => 'ERASURE', 'email' => 'sana@sunrise.local'])->assertCreated()->json('data.id');
        $this->postJson("/v1/compliance/dsr/{$dsr}/decide", ['approve' => true, 'notes' => 'Verified by phone'])->assertCreated();
        $this->postJson("/v1/compliance/dsr/{$dsr}/erase")->assertStatus(409);
        $this->postJson("/v1/compliance/holds/{$hold}/release", ['releaseReason' => 'Inspection closed, no findings'])->assertCreated();
        $this->postJson('/v1/compliance/retention/apply')->assertCreated();
    }

    public function test_risk_is_scored_and_interventions_logged_and_path_suggests_next(): void
    {
        $enrolment = (string) Str::uuid();
        DB::table('enrollments')->insert(['id' => $enrolment, 'tenant_id' => $this->tenantId, 'course_id' => $this->courseId, 'user_id' => $this->learnerId,
            'status' => 'ACTIVE', 'enrolled_at' => now()->subDays(40), 'updated_at' => now()]);
        $second = DB::table('lessons')->where('title', 'One')->value('id');
        DB::table('lesson_progress')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'enrollment_id' => $enrolment,
            'lesson_id' => $second, 'status' => 'COMPLETED', 'updated_at' => now()->subDays(25)]);

        $this->assertSame(['scored' => 1, 'high' => 1], InsightController::computeRisks($this->tenantId));
        $this->as('rajesh@sunrise.local');
        $risk = $this->getJson('/v1/risk?band=HIGH')->assertOk()->assertJsonPath('data.items.0.learnerName', 'Sana')
            ->assertJsonPath('data.items.0.score', 40)->assertJsonPath('data.items.0.recommendation', 'inactive')->json('data.items.0.id');
        $this->postJson("/v1/risk/{$risk}/interventions", ['kind' => 'CALLED', 'note' => 'Spoke to her mother'])->assertCreated()
            ->assertJsonPath('data.interventions.0.actedByName', 'Rajesh')->assertJsonPath('data.interventions.0.scoreAtTime', 40);

        $this->as('sana@sunrise.local')->getJson('/v1/learn/path')->assertOk()->assertJsonPath('data.next.title', 'Zero')
            ->assertJsonPath('data.skipped.0.title', 'Zero');
    }

    public function test_marketplace_listing_is_copied_into_another_institute(): void
    {
        $this->as('rajesh@sunrise.local');
        $listing = $this->postJson('/v1/marketplace/listings', ['courseId' => $this->courseId, 'title' => 'Number Systems for all'])
            ->assertCreated()->assertJsonPath('data.lessonCount', 3)->assertJsonPath('data.isMine', true)->json('data.id');
        $this->postJson("/v1/marketplace/listings/{$listing}/import")->assertStatus(400);

        $this->as('priya@lotus.local');
        $this->getJson('/v1/marketplace/listings')->assertJsonPath('data.items.0.isMine', false);
        $this->postJson("/v1/marketplace/listings/{$listing}/import")->assertCreated()->assertJsonPath('data.status', 'PENDING');
        $this->postJson("/v1/marketplace/listings/{$listing}/import")->assertStatus(400);
        Artisan::call('akechi:run-imports');
        $import = $this->getJson('/v1/marketplace/imports')->assertJsonPath('data.items.0.status', 'DONE')->json('data.items.0');
        $copy = DB::table('courses')->where('id', $import['courseId'])->first();
        $this->assertSame([$this->otherTenantId, 'DRAFT'], [$copy->tenant_id, $copy->status]);
        $this->assertSame(3, DB::table('lessons')->where('tenant_id', $this->otherTenantId)->count());
    }

    public function test_ai_is_off_without_a_provider_and_drafts_questions_with_one(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->getJson('/v1/ai/status')->assertJsonPath('data.available', false);
        $this->postJson('/v1/ai/generate/questions', ['topic' => 'Fractions', 'level' => 'BEGINNER'])->assertStatus(503);

        config(['akechi.ai' => ['provider' => 'anthropic', 'api_key' => 'test', 'base_url' => '', 'model_fast' => 'fast-model', 'model_smart' => 'smart-model']]);
        Http::fake(['*' => Http::response(['model' => 'smart-model', 'usage' => ['input_tokens' => 100, 'output_tokens' => 50],
            'content' => [['type' => 'text', 'text' => json_encode(['questions' => [
                ['type' => 'MCQ', 'stem' => 'What is 1/2 + 1/4?', 'options' => [['text' => '3/4', 'isCorrect' => true], ['text' => '2/6', 'isCorrect' => false],
                    ['text' => '1/8', 'isCorrect' => false], ['text' => '2/4', 'isCorrect' => false]], 'solution' => 'Common denominator'],
                ['type' => 'MCQ', 'stem' => 'Broken question', 'options' => [['text' => 'A', 'isCorrect' => false]]],
            ]])]]])]);
        $this->postJson('/v1/ai/generate/questions', ['topic' => 'Fractions', 'level' => 'BEGINNER', 'count' => 2])->assertCreated()
            ->assertJsonPath('data.draft', true)->assertJsonPath('data.discarded', 1)->assertJsonCount(1, 'data.questions')
            ->assertJsonPath('data.provenance.cached', false);
        $this->postJson('/v1/ai/generate/questions', ['topic' => 'Fractions', 'level' => 'BEGINNER', 'count' => 2])->assertCreated()
            ->assertJsonPath('data.provenance.cached', true);
        Http::assertSentCount(1);
        $this->getJson('/v1/ai/usage')->assertJsonPath('data.budget.tokensUsed', 150)->assertJsonPath('data.budget.tokensLimit', 10000);
    }
}
