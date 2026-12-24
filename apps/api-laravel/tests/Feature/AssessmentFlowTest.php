<?php

namespace Tests\Feature;

use App\Services\AuditService;
use App\Services\PasswordService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 2b end to end: a teacher builds a paper from a question bank, a student sits it, the
 * machine marks what it can, the teacher marks the essay and releases results.
 */
class AssessmentFlowTest extends TestCase
{
    use RefreshDatabase;

    private string $tenantId;

    private string $courseId;

    private const TEACHER = [
        'assess.question.view', 'assess.question.create', 'assess.question.delete', 'assess.assessment.view',
        'assess.assessment.create', 'assess.assessment.update', 'assess.assessment.publish', 'assess.attempt.view',
        'assess.attempt.evaluate', 'assess.result.release', 'assess.result.view', 'assess.result.regrade',
    ];

    private const STUDENT = ['assess.attempt.own', 'assess.attempt.create', 'assess.result.view'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenantId = (string) Str::uuid();
        $this->courseId = (string) Str::uuid();
        DB::table('plans')->insert(['key' => 'starter', 'name' => 'Starter', 'max_seats' => 100]);
        DB::table('tenants')->insert(['id' => $this->tenantId, 'slug' => 'sunrise', 'name' => 'Sunrise', 'status' => 'ACTIVE', 'plan_key' => 'starter']);
        foreach (array_unique([...self::TEACHER, ...self::STUDENT]) as $key) {
            [$m, $r, $a] = explode('.', $key);
            DB::table('permissions')->insert(['key' => $key, 'module' => $m, 'resource' => $r, 'action' => $a, 'description' => $key]);
        }
        DB::table('courses')->insert(['id' => $this->courseId, 'tenant_id' => $this->tenantId, 'title' => 'Numbers', 'slug' => 'numbers',
            'status' => 'PUBLISHED', 'custom_fields' => '{}', 'updated_at' => now()]);
        $this->makeUser('arjun@sunrise.local', 'teacher', self::TEACHER);
        $student = $this->makeUser('sana@sunrise.local', 'student', self::STUDENT);
        DB::table('enrollments')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'course_id' => $this->courseId,
            'user_id' => $student, 'status' => 'ACTIVE', 'updated_at' => now()]);
    }

    private function makeUser(string $email, string $roleKey, array $permissions): string
    {
        $roleId = (string) Str::uuid();
        DB::table('roles')->insert(['id' => $roleId, 'tenant_id' => $this->tenantId, 'key' => $roleKey, 'name' => ucfirst($roleKey)]);
        DB::table('role_permissions')->insert(array_map(fn ($p) => ['role_id' => $roleId, 'permission_key' => $p], $permissions));
        $id = (string) Str::uuid();
        DB::table('users')->insert(['id' => $id, 'email' => $email, 'name' => ucfirst($roleKey)]);
        DB::table('credentials')->insert(['user_id' => $id, 'password_hash' => app(PasswordService::class)->hash('Correct-Horse-9')]);
        DB::table('user_tenant_memberships')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'user_id' => $id]);
        DB::table('user_roles')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'user_id' => $id, 'role_id' => $roleId]);

        return $id;
    }

    private function as(string $email): static
    {
        return $this->withToken($this->postJson('/v1/auth/login', ['email' => $email, 'password' => 'Correct-Horse-9'])->json('data.accessToken'));
    }

    /** @return array{0: string, 1: array<string, string>} the published assessment id and question ids by type */
    private function publishedPaper(): array
    {
        $this->as('arjun@sunrise.local');
        $bank = $this->postJson('/v1/question-banks', ['name' => 'Numbers'])->assertCreated()->json('data.id');
        $ids = [];
        foreach ([
            ['type' => 'MCQ', 'stem' => 'Which is prime?', 'marks' => 2, 'negativeMarks' => 0.5, 'options' => [['text' => '4'], ['text' => '7', 'isCorrect' => true]]],
            ['type' => 'FILL_BLANK', 'stem' => 'The smallest prime is {{1}}.', 'options' => [['text' => '2', 'blankIndex' => 1], ['text' => 'two', 'blankIndex' => 1]]],
            ['type' => 'ESSAY', 'stem' => 'Explain place value.', 'marks' => 5],
        ] as $q) {
            $ids[$q['type']] = $this->postJson("/v1/question-banks/{$bank}/questions", $q)->assertCreated()->json('data.id');
        }
        $assessment = $this->postJson('/v1/assessments', ['courseId' => $this->courseId, 'title' => 'Number quiz', 'negativeMarking' => true, 'passPercent' => 50])
            ->assertCreated()->json('data.id');
        $section = $this->postJson("/v1/assessments/{$assessment}/sections", ['title' => 'Part A'])->assertCreated()->json('data.id');
        foreach ($ids as $questionId) {
            $this->postJson("/v1/assessment-sections/{$section}/questions", ['questionId' => $questionId])->assertCreated();
        }
        $this->postJson("/v1/assessments/{$assessment}/publish")->assertOk()->assertJsonPath('data.totalMarks', 8);

        return [$assessment, $ids];
    }

    public function test_a_paper_cannot_be_published_empty_or_changed_once_published(): void
    {
        $this->as('arjun@sunrise.local');
        $id = $this->postJson('/v1/assessments', ['courseId' => $this->courseId, 'title' => 'Empty'])->json('data.id');
        $this->postJson("/v1/assessments/{$id}/publish")->assertStatus(400)->assertJsonPath('detail', 'Add at least one section');

        [$assessment, $ids] = $this->publishedPaper();
        $this->patchJson("/v1/assessments/{$assessment}", ['title' => 'Renamed'])->assertStatus(409);
        $this->deleteJson("/v1/questions/{$ids['MCQ']}")->assertStatus(409);
    }

    public function test_sitting_marking_and_releasing_an_assessment(): void
    {
        [$assessment] = $this->publishedPaper();

        $this->as('sana@sunrise.local');
        $attempt = $this->postJson("/v1/assessments/{$assessment}/attempts")->assertCreated()->json('data');
        $this->assertStringNotContainsString('isCorrect', json_encode($attempt), 'the key never reaches the learner');
        $by = collect($attempt['questions'])->keyBy('type');
        $seven = collect($by['MCQ']['options'])->firstWhere('text', '7')['id'];
        $this->putJson("/v1/attempts/{$attempt['id']}/answers", ['answers' => [
            ['questionId' => $by['MCQ']['id'], 'selectedOptionIds' => [$seven]],
            ['questionId' => $by['FILL_BLANK']['id'], 'blankResponses' => [' Two ']],
            ['questionId' => $by['ESSAY']['id'], 'textAnswer' => 'Each digit is worth ten times the one to its right.'],
        ]])->assertOk();
        $this->postJson("/v1/attempts/{$attempt['id']}/submit")->assertOk();
        $this->getJson("/v1/learn/attempts/{$attempt['id']}/result")->assertStatus(403);

        $this->as('arjun@sunrise.local');
        $this->getJson("/v1/assessments/{$assessment}/evaluation-queue")->assertOk()->assertJsonPath('data.items.0.pendingQuestions', 1);
        $essay = collect($this->getJson("/v1/attempts/{$attempt['id']}/evaluation")->json('data.questions'))->firstWhere('type', 'ESSAY')['id'];
        $this->postJson("/v1/attempts/{$attempt['id']}/evaluate", ['marks' => [['questionId' => $essay, 'awarded' => 6]]])->assertStatus(400);
        $this->postJson("/v1/attempts/{$attempt['id']}/evaluate", ['marks' => [['questionId' => $essay, 'awarded' => 4]]])
            ->assertOk()->assertJsonPath('data.evaluation', 'EVALUATED')->assertJsonPath('data.score', 7)->assertJsonPath('data.percent', 87.5);
        $this->postJson("/v1/assessments/{$assessment}/release-results")->assertOk()->assertJsonPath('data', ['released' => 1, 'pending' => 0]);

        $this->as('sana@sunrise.local')->getJson("/v1/learn/assessments/{$assessment}/result")->assertOk()
            ->assertJsonPath('data.finalScore', 7)->assertJsonPath('data.passed', true);

        // Many writes land within the same second here; the audit chain must still verify.
        $this->assertTrue(app(AuditService::class)->verifyChain($this->tenantId)['valid']);
    }

    public function test_a_learner_cannot_author_questions(): void
    {
        $this->as('sana@sunrise.local')->postJson('/v1/question-banks', ['name' => 'Mine'])->assertStatus(403);
    }
}
