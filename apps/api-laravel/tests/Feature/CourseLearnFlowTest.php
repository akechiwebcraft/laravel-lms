<?php

namespace Tests\Feature;

use App\Services\PasswordService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 2 end to end: a teacher builds and publishes a course, a student joins it from the
 * catalogue, works through it and hands in an assignment the teacher marks against a rubric.
 */
class CourseLearnFlowTest extends TestCase
{
    use RefreshDatabase;

    private string $tenantId;

    private const TEACHER = [
        'course.course.view', 'course.course.create', 'course.course.update', 'course.course.submit',
        'course.course.approve', 'course.course.publish', 'course.module.create', 'course.unit.create',
        'course.lesson.create', 'course.lesson.update', 'course.module.update', 'course.category.view',
        'course.category.create', 'learn.enrollment.view', 'assign.assignment.view', 'assign.assignment.create',
        'assign.assignment.update', 'assign.assignment.publish', 'assign.submission.view', 'assign.submission.grade',
    ];

    private const STUDENT = [
        'course.catalog.view', 'learn.enrollment.self', 'learn.course.access', 'learn.lesson.access',
        'learn.progress.write', 'content.media.play', 'assign.submission.create',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenantId = (string) Str::uuid();
        DB::table('plans')->insert(['key' => 'starter', 'name' => 'Starter', 'max_seats' => 100]);
        DB::table('tenants')->insert(['id' => $this->tenantId, 'slug' => 'sunrise', 'name' => 'Sunrise Academy', 'status' => 'ACTIVE', 'plan_key' => 'starter']);
        foreach (array_unique([...self::TEACHER, ...self::STUDENT]) as $key) {
            [$module, $resource, $action] = explode('.', $key);
            DB::table('permissions')->insert(['key' => $key, 'module' => $module, 'resource' => $resource, 'action' => $action, 'description' => $key]);
        }
        $this->makeUser('arjun@sunrise.local', 'teacher', self::TEACHER);
        $this->makeUser('sana@sunrise.local', 'student', self::STUDENT);
    }

    private function makeUser(string $email, string $roleKey, array $permissions): void
    {
        $roleId = (string) Str::uuid();
        DB::table('roles')->insert(['id' => $roleId, 'tenant_id' => $this->tenantId, 'key' => $roleKey, 'name' => ucfirst($roleKey)]);
        DB::table('role_permissions')->insert(array_map(fn ($p) => ['role_id' => $roleId, 'permission_key' => $p], $permissions));
        $id = (string) Str::uuid();
        DB::table('users')->insert(['id' => $id, 'email' => $email, 'name' => ucfirst($roleKey)]);
        DB::table('credentials')->insert(['user_id' => $id, 'password_hash' => app(PasswordService::class)->hash('Correct-Horse-9')]);
        DB::table('user_tenant_memberships')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'user_id' => $id]);
        DB::table('user_roles')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'user_id' => $id, 'role_id' => $roleId]);
    }

    private function as(string $email): static
    {
        $token = $this->postJson('/v1/auth/login', ['email' => $email, 'password' => 'Correct-Horse-9'])->json('data.accessToken');

        return $this->withToken($token);
    }

    private function publishedCourse(): array
    {
        $this->as('arjun@sunrise.local');
        $course = $this->postJson('/v1/courses', ['title' => 'Number systems', 'selfEnrolment' => true])->assertCreated()->json('data');
        $this->postJson("/v1/courses/{$course['id']}/structure/apply", ['outline' => ['modules' => [
            ['title' => 'Basics', 'units' => [['title' => 'Counting', 'lessons' => [
                ['title' => 'What is a number', 'kind' => 'TEXT'], ['title' => 'Place value', 'kind' => 'TEXT'],
            ]]]],
        ]]])->assertOk();
        // Approving a course that is in review publishes it.
        foreach (['submit', 'approve'] as $step) {
            $this->postJson("/v1/courses/{$course['id']}/{$step}")->assertOk();
        }

        return $this->getJson("/v1/courses/{$course['id']}/structure")->assertOk()->json('data') + ['id' => $course['id']];
    }

    public function test_reorder_must_name_every_child_exactly_once(): void
    {
        $course = $this->publishedCourse();
        $unitId = $course['modules'][0]['units'][0]['id'];
        $lessons = array_column($course['modules'][0]['units'][0]['lessons'], 'id');

        $this->postJson("/v1/units/{$unitId}/lessons/reorder", ['orderedIds' => [$lessons[0]]])
            ->assertStatus(400)->assertJsonPath('detail', 'Reorder must list exactly the current children, once each');
        $this->postJson("/v1/units/{$unitId}/lessons/reorder", ['orderedIds' => array_reverse($lessons)])
            ->assertOk()->assertJsonPath('data.lessons.0.id', $lessons[1]);
    }

    public function test_a_learner_joins_from_the_catalogue_and_completing_every_lesson_completes_the_course(): void
    {
        $course = $this->publishedCourse();
        $lessons = array_column($course['modules'][0]['units'][0]['lessons'], 'id');

        $this->as('sana@sunrise.local');
        $this->getJson("/v1/learn/courses/{$course['id']}")->assertStatus(403)->assertJsonPath('detail', 'You are not enrolled in this course');
        $this->getJson('/v1/catalog')->assertOk()->assertJsonPath('data.total', 1)->assertJsonPath('data.items.0.enrolled', false);
        $this->postJson("/v1/catalog/{$course['id']}/enrol")->assertCreated();
        $this->postJson("/v1/catalog/{$course['id']}/enrol")->assertStatus(409);

        $this->putJson("/v1/learn/lessons/{$lessons[0]}/progress", ['completed' => true])->assertOk();
        $this->getJson("/v1/learn/courses/{$course['id']}")->assertOk()
            ->assertJsonPath('data.progress', ['completed' => 1, 'total' => 2, 'percent' => 50]);
        $this->putJson("/v1/learn/lessons/{$lessons[1]}/progress", ['completed' => true])->assertOk();
        $this->getJson('/v1/me/enrollments')->assertOk()->assertJsonPath('data.0.status', 'COMPLETED');
    }

    public function test_a_student_cannot_author_and_a_teacher_cannot_see_another_institutes_course(): void
    {
        $this->as('sana@sunrise.local')->postJson('/v1/courses', ['title' => 'Mine'])->assertStatus(403);

        $other = (string) Str::uuid();
        DB::table('tenants')->insert(['id' => $other, 'slug' => 'other', 'name' => 'Other', 'status' => 'ACTIVE', 'plan_key' => 'starter']);
        $foreign = (string) Str::uuid();
        DB::table('courses')->insert(['id' => $foreign, 'tenant_id' => $other, 'title' => 'Theirs', 'slug' => 'theirs', 'custom_fields' => '{}', 'updated_at' => now()]);
        $this->as('arjun@sunrise.local')->getJson("/v1/courses/{$foreign}")->assertStatus(404);
    }

    public function test_an_assignment_is_submitted_and_marked_against_its_rubric(): void
    {
        $course = $this->publishedCourse();
        $assignment = $this->postJson('/v1/assignments', [
            'courseId' => $course['id'], 'title' => 'Worksheet', 'latePolicy' => 'ALLOWED',
        ])->assertCreated()->json('data');
        $rubric = $this->putJson("/v1/assignments/{$assignment['id']}/rubric", ['criteria' => [
            ['title' => 'Accuracy', 'maxMarks' => 6], ['title' => 'Neatness', 'maxMarks' => 4],
        ]])->assertOk()->assertJsonPath('data.maxMarks', 10)->json('data.rubric');
        $this->postJson("/v1/assignments/{$assignment['id']}/publish")->assertOk();

        $this->as('sana@sunrise.local');
        $this->postJson("/v1/catalog/{$course['id']}/enrol")->assertCreated();
        $submission = $this->postJson("/v1/assignments/{$assignment['id']}/submissions", ['text' => 'My answers'])->assertCreated()->json('data');

        $this->as('arjun@sunrise.local');
        $this->postJson("/v1/submissions/{$submission['id']}/grade", ['criteria' => [['criterionId' => $rubric[0]['id'], 'awarded' => 5.5]]])
            ->assertStatus(400)->assertJsonPath('detail', 'Every criterion must be marked. Missing: Neatness');
        $this->postJson("/v1/submissions/{$submission['id']}/grade", ['criteria' => [
            ['criterionId' => $rubric[0]['id'], 'awarded' => 5.5], ['criterionId' => $rubric[1]['id'], 'awarded' => 3],
        ]])->assertOk()->assertJsonPath('data.status', 'GRADED')->assertJsonPath('data.awarded', 8.5);

        $this->as('sana@sunrise.local')->getJson('/v1/learn/assignments')->assertOk()
            ->assertJsonPath('data.items.0.canSubmit', false)
            ->assertJsonPath('data.items.0.blockedReason', 'Your submission has been graded');
    }
}
