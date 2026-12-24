<?php

namespace Tests\Feature;

use App\Services\PasswordService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 4c-1 end to end against MariaDB: course duplicate / diff / restore and analytics, captions
 * and chapters, reports and the dashboard, saved views and exports, guardians, search.
 */
class Phase4c1FlowTest extends TestCase
{
    use RefreshDatabase;

    private string $tenantId;

    private string $courseId;

    private string $lessonId;

    private string $adminId;

    private string $parentId;

    private string $learnerId;

    private const ADMIN = [
        'course.course.view', 'course.course.create', 'course.course.update', 'course.course.publish', 'course.module.create',
        'learn.enrollment.view', 'content.media.view', 'content.caption.update', 'content.chapter.update',
        'analytics.dashboard.view', 'analytics.report.view', 'analytics.report.create', 'analytics.report.update', 'analytics.report.delete',
        'analytics.report.run', 'analytics.report.export', 'data.view.view', 'data.view.create', 'data.view.update', 'data.view.delete',
        'data.export.view', 'data.export.create', 'identity.guardian.view', 'identity.guardian.manage', 'identity.user.view',
        'search.global.query', 'search.saved.view', 'search.saved.create', 'search.saved.update', 'search.saved.delete', 'search.index.manage', 'tenant.usage.view',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenantId = (string) Str::uuid();
        $this->courseId = (string) Str::uuid();
        DB::table('plans')->insert(['key' => 'starter', 'name' => 'Starter', 'max_seats' => 100, 'sort_order' => 1]);
        DB::table('plans')->insert(['key' => 'hidden', 'name' => 'Hidden', 'is_public' => false]);
        DB::table('tenants')->insert(['id' => $this->tenantId, 'slug' => 'sunrise', 'name' => 'Sunrise', 'status' => 'ACTIVE', 'plan_key' => 'starter']);
        foreach ([...self::ADMIN, 'learn.progress.view', 'learn.course.access', 'search.saved.view'] as $key) {
            [$m, $r, $a] = explode('.', $key);
            DB::table('permissions')->insertOrIgnore(['key' => $key, 'module' => $m, 'resource' => $r, 'action' => $a, 'description' => $key]);
        }
        DB::table('courses')->insert(['id' => $this->courseId, 'tenant_id' => $this->tenantId, 'title' => 'Number Systems', 'slug' => 'numbers',
            'summary' => 'Counting', 'status' => 'PUBLISHED', 'custom_fields' => '{}', 'updated_at' => now()]);
        [$module, $unit, $this->lessonId] = [(string) Str::uuid(), (string) Str::uuid(), (string) Str::uuid()];
        DB::table('course_modules')->insert(['id' => $module, 'tenant_id' => $this->tenantId, 'course_id' => $this->courseId, 'title' => 'Basics', 'position' => 0, 'updated_at' => now()]);
        DB::table('units')->insert(['id' => $unit, 'tenant_id' => $this->tenantId, 'module_id' => $module, 'title' => 'Counting', 'position' => 0, 'updated_at' => now()]);
        DB::table('lessons')->insert(['id' => $this->lessonId, 'tenant_id' => $this->tenantId, 'unit_id' => $unit, 'title' => 'Zero', 'kind' => 'TEXT',
            'body' => 'Nothing', 'position' => 0, 'updated_at' => now()]);
        $this->adminId = $this->makeUser('rajesh@sunrise.local', 'Rajesh', 'admin', self::ADMIN);
        $this->parentId = $this->makeUser('meera@sunrise.local', 'Meera', 'parent', ['learn.progress.view']);
        $this->learnerId = $this->makeUser('sana@sunrise.local', 'Sana', 'student', ['learn.course.access', 'search.global.query', 'search.saved.view']);
        $enrolment = (string) Str::uuid();
        DB::table('enrollments')->insert(['id' => $enrolment, 'tenant_id' => $this->tenantId, 'course_id' => $this->courseId, 'user_id' => $this->learnerId,
            'status' => 'COMPLETED', 'enrolled_at' => '2026-12-01 10:00:00', 'updated_at' => now()]);
        DB::table('enrollments')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'course_id' => $this->courseId, 'user_id' => $this->adminId,
            'status' => 'ACTIVE', 'enrolled_at' => '2026-12-05 10:00:00', 'updated_at' => now()]);
        DB::table('lesson_progress')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'enrollment_id' => $enrolment,
            'lesson_id' => $this->lessonId, 'status' => 'COMPLETED', 'updated_at' => now()]);
    }

    private function makeUser(string $email, string $name, string $roleKey, array $permissions): string
    {
        $roleId = (string) Str::uuid();
        DB::table('roles')->insert(['id' => $roleId, 'tenant_id' => $this->tenantId, 'key' => $roleKey, 'name' => ucfirst($roleKey)]);
        DB::table('role_permissions')->insert(array_map(fn ($p) => ['role_id' => $roleId, 'permission_key' => $p], $permissions));
        $id = (string) Str::uuid();
        DB::table('users')->insert(['id' => $id, 'email' => $email, 'name' => $name]);
        DB::table('credentials')->insert(['user_id' => $id, 'password_hash' => app(PasswordService::class)->hash('Correct-Horse-9')]);
        DB::table('user_tenant_memberships')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'user_id' => $id]);
        DB::table('user_roles')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'user_id' => $id, 'role_id' => $roleId]);

        return $id;
    }

    private function as(string $email): static
    {
        $this->flushHeaders();

        return $this->withToken($this->postJson('/v1/auth/login', ['email' => $email, 'password' => 'Correct-Horse-9'])->json('data.accessToken'));
    }

    public function test_a_course_is_duplicated_diffed_restored_and_analysed(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->getJson("/v1/courses/{$this->courseId}/analytics")->assertJsonPath('data.totalEnrolled', 2)->assertJsonPath('data.completedCount', 1)
            ->assertJsonPath('data.lessons.0.moduleTitle', 'Basics')->assertJsonPath('data.lessons.0.completedCount', 1);

        $copy = $this->postJson("/v1/courses/{$this->courseId}/duplicate")->assertCreated()
            ->assertJsonPath('data.title', 'Copy of Number Systems')->assertJsonPath('data.status', 'DRAFT')->json('data.id');
        $this->assertNull(DB::table('lessons as l')->join('units as u', 'u.id', '=', 'l.unit_id')->join('course_modules as m', 'm.id', '=', 'u.module_id')
            ->where('m.course_id', $copy)->value('l.body'));
        $this->postJson("/v1/courses/{$copy}/publish")->assertOk();
        $this->postJson("/v1/courses/{$copy}/unpublish")->assertOk();
        $this->patchJson("/v1/courses/{$copy}", ['title' => 'Renamed copy'])->assertOk();
        $this->postJson("/v1/courses/{$copy}/modules", ['title' => 'Extra'])->assertCreated();
        $this->postJson("/v1/courses/{$copy}/publish")->assertOk();

        $this->getJson("/v1/courses/{$copy}/versions/1/diff/2")->assertOk()->assertJsonPath('data.identical', false)
            ->assertJsonPath('data.metadata.0.field', 'title')->assertJsonPath('data.metadata.0.to', 'Renamed copy')
            ->assertJsonPath('data.outline.0.path', 'Module “Extra”')->assertJsonPath('data.outline.0.change', 'added');
        $this->getJson("/v1/courses/{$copy}/versions/1/diff/9")->assertNotFound();
        $this->postJson("/v1/courses/{$copy}/versions/1/restore")->assertStatus(409);
        $this->postJson("/v1/courses/{$copy}/unpublish")->assertOk();
        $this->postJson("/v1/courses/{$copy}/versions/1/restore")->assertCreated()->assertJsonPath('data.title', 'Copy of Number Systems');
        $this->getJson("/v1/courses/{$copy}/structure")->assertJsonCount(1, 'data.modules')->assertJsonPath('data.modules.0.title', 'Basics');
    }

    public function test_captions_replace_by_language_and_chapters_are_ordered(): void
    {
        Storage::fake('media');
        $media = (string) Str::uuid();
        DB::table('media_assets')->insert(['id' => $media, 'tenant_id' => $this->tenantId, 'lesson_id' => $this->lessonId, 'filename' => 'a.mp4',
            'content_type' => 'video/mp4', 'kind' => 'VIDEO', 'size_bytes' => 10, 'source' => 'UPLOAD', 'storage_key' => 'x/a.mp4', 'status' => 'READY',
            'created_at' => now(), 'updated_at' => now()]);
        $this->as('rajesh@sunrise.local');
        $vtt = fn (string $body) => UploadedFile::fake()->createWithContent('en.vtt', $body)->mimeType('text/vtt');
        $first = $this->post("/v1/media/{$media}/captions", ['language' => 'en', 'label' => 'English', 'file' => $vtt("WEBVTT\n\nHi")])->assertCreated()->json('data.id');
        $second = $this->post("/v1/media/{$media}/captions", ['language' => 'en', 'label' => 'English (UK)', 'file' => $vtt("\u{FEFF}WEBVTT\n")])->assertCreated()->json('data.id');
        $this->post("/v1/media/{$media}/captions", ['language' => 'hi', 'label' => 'Hindi', 'file' => $vtt('hello')])->assertStatus(400);
        $this->getJson("/v1/media/{$media}/captions")->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $second);
        $this->assertNotNull(DB::table('media_captions')->where('id', $first)->value('deleted_at'));
        $this->get("/v1/captions/{$second}/content")->assertOk()->assertHeader('Content-Disposition', 'inline; filename="en.vtt"');
        $this->deleteJson("/v1/captions/{$second}")->assertJsonPath('data.deleted', true);

        $this->postJson("/v1/media/{$media}/chapters", ['title' => 'B', 'startSeconds' => 60])->assertCreated();
        $this->postJson("/v1/media/{$media}/chapters", ['title' => ' A ', 'startSeconds' => 0])->assertCreated()->assertJsonPath('data.title', 'A');
        $this->postJson("/v1/media/{$media}/chapters", ['title' => 'C', 'startSeconds' => 90000])->assertStatus(422);
        $this->getJson("/v1/media/{$media}/chapters")->assertJsonPath('data.0.title', 'A')->assertJsonPath('data.1.startSeconds', 60);
    }

    public function test_reports_group_list_export_and_guard_ownership(): void
    {
        $this->as('rajesh@sunrise.local');
        $grouped = $this->postJson('/v1/reports', ['name' => 'By status', 'entity' => 'enrollments', 'columns' => [], 'groupBy' => 'status',
            'aggregations' => [['fn' => 'count']]])->assertCreated()->assertJsonPath('data.canRun', true)->json('data.id');
        $this->postJson("/v1/reports/{$grouped}/run")->assertCreated()
            ->assertJsonPath('data.rows', [['status' => 'ACTIVE', 'count' => 1], ['status' => 'COMPLETED', 'count' => 1]]);
        $list = $this->postJson('/v1/reports', ['name' => 'Latest', 'entity' => 'enrollments', 'columns' => ['learnerName', 'enrolledAt'],
            'filters' => [['column' => 'enrolledAt', 'op' => 'gte', 'value' => '2026-12-02']], 'sortColumn' => 'enrolledAt', 'isShared' => true])->json('data.id');
        $this->postJson("/v1/reports/{$list}/run")->assertJsonPath('data.rowCount', 1)->assertJsonPath('data.rows.0.learnerName', 'Rajesh');
        $csv = $this->get("/v1/reports/{$list}/export")->assertOk()->assertHeader('Content-Disposition', 'attachment; filename="latest-'.now()->format('Y-m-d').'.csv"')->getContent();
        $this->assertSame("learnerName,enrolledAt\r\nRajesh,2026-12-05T10:00:00.000Z\r\n", $csv);
        $this->assertSame(3, DB::table('report_runs')->count());

        $this->postJson('/v1/reports', ['name' => 'Bad', 'entity' => 'enrollments', 'columns' => ['status'], 'aggregations' => [['fn' => 'sum', 'column' => 'status']]])
            ->assertStatus(422)->assertJsonPath('errors.0.field', 'groupBy');
        $this->postJson('/v1/reports', ['name' => 'By status', 'entity' => 'enrollments', 'columns' => ['status']])->assertStatus(400);
        $this->postJson('/v1/reports', ['name' => 'Leads', 'entity' => 'leads', 'columns' => ['name']])->assertForbidden();
        $this->postJson('/v1/reports', ['name' => 'Sched', 'entity' => 'enrollments', 'columns' => ['status'], 'scheduleFrequency' => 'DAILY',
            'scheduleRecipients' => ['a@b.co']])->assertForbidden();
        $this->getJson('/v1/reports/entities')->assertJsonCount(1, 'data.items')->assertJsonPath('data.items.0.columns.0.sensitive', true);
        $this->getJson('/v1/analytics/dashboard')->assertJsonPath('data.widgets.0.key', 'activeLearners')->assertJsonPath('data.widgets.0.value', 1)
            ->assertJsonCount(3, 'data.widgets');

        // A shared report is visible to another analyst but stays its owner's to change.
        DB::table('role_permissions')->insert(['role_id' => DB::table('roles')->where('key', 'parent')->value('id'), 'permission_key' => 'analytics.report.view']);
        $this->as('meera@sunrise.local')->getJson('/v1/reports')->assertJsonCount(1, 'data.items')->assertJsonPath('data.items.0.isOwn', false)
            ->assertJsonPath('data.items.0.ownerName', 'Rajesh')->assertJsonPath('data.items.0.canRun', false);
        $this->getJson("/v1/reports/{$grouped}")->assertNotFound();
    }

    public function test_saved_views_and_background_exports(): void
    {
        Storage::fake('local');
        $this->as('rajesh@sunrise.local');
        $this->postJson('/v1/views', ['entity' => 'leads', 'name' => 'Hot', 'filters' => ['stage' => 'new'], 'isDefault' => true])->assertCreated();
        $cold = $this->postJson('/v1/views', ['entity' => 'leads', 'name' => 'Cold', 'isDefault' => true])->json('data.id');
        $this->postJson('/v1/views', ['entity' => 'leads', 'name' => ' Hot '])->assertStatus(400);
        $this->getJson('/v1/views?entity=leads')->assertJsonPath('data.items.0.name', 'Cold')->assertJsonPath('data.items.1.isDefault', false);
        $this->as('meera@sunrise.local')->putJson("/v1/views/{$cold}", ['entity' => 'leads', 'name' => 'X'])->assertForbidden();

        $this->as('rajesh@sunrise.local');
        $job = $this->postJson('/v1/exports', ['entity' => 'enrollments', 'columns' => ['learnerName', 'status'],
            'filters' => [['column' => 'status', 'op' => 'eq', 'value' => 'COMPLETED']]])->assertCreated()->assertJsonPath('data.status', 'PENDING')->json('data.id');
        $this->postJson('/v1/exports', ['entity' => 'enrollments', 'columns' => ['nope']])->assertStatus(400);
        $this->get("/v1/exports/{$job}/download")->assertStatus(400);
        Artisan::call('akechi:run-exports');
        $this->getJson('/v1/exports')->assertJsonPath('data.items.0.status', 'READY')->assertJsonPath('data.items.0.rowCount', 1);
        $this->assertSame("learnerName,status\r\nSana,COMPLETED\r\n", $this->get("/v1/exports/{$job}/download")->assertOk()->streamedContent());
        $this->as('meera@sunrise.local')->get("/v1/exports/{$job}/download")->assertForbidden();
    }

    public function test_a_guardian_sees_only_a_linked_child(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->postJson("/v1/users/{$this->learnerId}/guardians", ['guardianUserId' => $this->learnerId])->assertStatus(400);
        $link = $this->postJson("/v1/users/{$this->learnerId}/guardians", ['guardianUserId' => $this->parentId, 'relationship' => ' Mother '])
            ->assertCreated()->assertJsonPath('data.relationship', 'Mother')->json('data.id');
        $this->postJson("/v1/users/{$this->learnerId}/guardians", ['guardianUserId' => $this->parentId])->assertStatus(400);

        $this->as('meera@sunrise.local')->getJson('/v1/family/children')->assertJsonPath('data.items.0.name', 'Sana')
            ->assertJsonPath('data.items.0.completedCount', 1)->assertJsonPath('data.items.0.progressPercent', 100);
        $this->getJson("/v1/family/children/{$this->learnerId}")->assertJsonPath('data.courses.0.percent', 100)
            ->assertJsonPath('data.grades.0.courseTitle', 'Number Systems')->assertJsonPath('data.attendance.percent', null);
        $this->getJson("/v1/family/children/{$this->adminId}")->assertNotFound();

        $this->as('rajesh@sunrise.local')->deleteJson("/v1/guardians/{$link}")->assertJsonPath('data.unlinked', true);
        $this->as('meera@sunrise.local')->getJson('/v1/family/children')->assertJsonCount(0, 'data.items');
        // Linking again revives the same row rather than tripping the unique key.
        $this->as('rajesh@sunrise.local')->postJson("/v1/users/{$this->learnerId}/guardians", ['guardianUserId' => $this->parentId])
            ->assertCreated()->assertJsonPath('data.id', $link)->assertJsonPath('data.relationship', null);
    }

    public function test_search_scopes_learners_and_saved_searches_are_owned(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->getJson('/v1/search?q=n')->assertStatus(422);
        $this->getJson('/v1/search?q=sana')->assertJsonPath('data.results.0.type', 'person');
        $this->getJson('/v1/search?q=zer')->assertJsonPath('data.scope', 'staff')->assertJsonPath('data.results.0.subtitle', 'Number Systems · Basics · Counting');
        $this->postJson('/v1/search/reindex')->assertStatus(400);
        $this->getJson('/v1/plans')->assertJsonCount(1, 'data')->assertJsonPath('data.0.key', 'starter');

        DB::table('courses')->where('id', $this->courseId)->update(['status' => 'DRAFT']);
        $this->as('sana@sunrise.local')->getJson('/v1/search?q=numb')->assertJsonPath('data.scope', 'learner')->assertJsonCount(0, 'data.results');
        DB::table('courses')->where('id', $this->courseId)->update(['status' => 'PUBLISHED']);
        $this->getJson('/v1/search/suggest?q=n')->assertJsonPath('data.suggestions.0.text', 'Number Systems');

        $saved = $this->as('rajesh@sunrise.local')->postJson('/v1/saved-searches', ['name' => 'My  numbers', 'query' => 'number', 'visibility' => 'SHARED'])
            ->assertCreated()->json('data.id');
        $this->postJson('/v1/saved-searches', ['name' => 'my numbers', 'query' => 'x2'])->assertStatus(409);
        $this->as('sana@sunrise.local')->getJson('/v1/saved-searches')->assertJsonPath('data.0.isMine', false)->assertJsonPath('data.0.ownerName', 'Rajesh');
        $this->as('rajesh@sunrise.local')->patchJson("/v1/saved-searches/{$saved}", [])->assertStatus(422);
        $this->deleteJson("/v1/saved-searches/{$saved}")->assertNoContent();
    }
}
