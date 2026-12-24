<?php

namespace Tests\Feature;

use App\Http\Controllers\LiveController;
use App\Services\PasswordService;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 4b end to end against MariaDB: batches with a waitlist and timetable, invite codes,
 * notes and Q&A, live classes with attendance and regularisation, and certificates.
 */
class Phase4bFlowTest extends TestCase
{
    use RefreshDatabase;

    private string $tenantId;

    private string $courseId;

    private string $lessonId;

    private string $teacherId;

    private string $studentId;

    private string $student2Id;

    private string $enrolmentId;

    private string $enrolment2Id;

    private const TEACHER = [
        'learn.batch.view', 'learn.batch.create', 'learn.batch.update', 'learn.batch.delete', 'learn.batch.assign',
        'learn.invite.view', 'learn.invite.create', 'learn.invite.delete', 'learn.qa.view', 'learn.qa.answer', 'learn.qa.moderate',
        'live.session.view', 'live.session.create', 'live.session.update', 'live.session.delete', 'live.attendance.view',
        'live.attendance.update', 'live.attendance.manage', 'live.regularization.decide',
        'cert.template.view', 'cert.template.manage', 'cert.certificate.view', 'cert.certificate.issue', 'cert.certificate.revoke',
    ];

    private const STUDENT = [
        'learn.course.access', 'learn.enrollment.self', 'learn.note.view', 'learn.note.create', 'learn.note.update', 'learn.note.delete',
        'learn.qa.view', 'learn.qa.ask', 'learn.qa.answer', 'live.session.join', 'live.regularization.request', 'cert.certificate.own',
    ];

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
        DB::table('courses')->insert(['id' => $this->courseId, 'tenant_id' => $this->tenantId, 'title' => 'Number Systems', 'slug' => 'numbers',
            'status' => 'PUBLISHED', 'custom_fields' => '{}', 'updated_at' => now()]);
        [$module, $unit, $this->lessonId] = [(string) Str::uuid(), (string) Str::uuid(), (string) Str::uuid()];
        DB::table('course_modules')->insert(['id' => $module, 'tenant_id' => $this->tenantId, 'course_id' => $this->courseId, 'title' => 'Basics', 'position' => 0, 'updated_at' => now()]);
        DB::table('units')->insert(['id' => $unit, 'tenant_id' => $this->tenantId, 'module_id' => $module, 'title' => 'Counting', 'position' => 0, 'updated_at' => now()]);
        DB::table('lessons')->insert(['id' => $this->lessonId, 'tenant_id' => $this->tenantId, 'unit_id' => $unit, 'title' => 'Zero', 'position' => 0, 'updated_at' => now()]);
        $teacherRole = $this->role('teacher', self::TEACHER);
        $studentRole = $this->role('student', self::STUDENT);
        $this->teacherId = $this->makeUser('arjun@sunrise.local', 'Arjun', $teacherRole);
        $this->studentId = $this->makeUser('sana@sunrise.local', 'Sana', $studentRole);
        $this->student2Id = $this->makeUser('ravi@sunrise.local', 'Ravi', $studentRole);
        $this->makeUser('meera@sunrise.local', 'Meera', $studentRole);
        $this->enrolmentId = $this->enrol($this->studentId, 'COMPLETED');
        $this->enrolment2Id = $this->enrol($this->student2Id, 'ACTIVE');
    }

    private function role(string $key, array $permissions): string
    {
        $id = (string) Str::uuid();
        DB::table('roles')->insert(['id' => $id, 'tenant_id' => $this->tenantId, 'key' => $key, 'name' => ucfirst($key)]);
        DB::table('role_permissions')->insert(array_map(fn ($p) => ['role_id' => $id, 'permission_key' => $p], $permissions));

        return $id;
    }

    private function makeUser(string $email, string $name, string $roleId): string
    {
        $id = (string) Str::uuid();
        DB::table('users')->insert(['id' => $id, 'email' => $email, 'name' => $name]);
        DB::table('credentials')->insert(['user_id' => $id, 'password_hash' => app(PasswordService::class)->hash('Correct-Horse-9')]);
        DB::table('user_tenant_memberships')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'user_id' => $id]);
        DB::table('user_roles')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'user_id' => $id, 'role_id' => $roleId]);

        return $id;
    }

    private function enrol(string $userId, string $status): string
    {
        $id = (string) Str::uuid();
        DB::table('enrollments')->insert(['id' => $id, 'tenant_id' => $this->tenantId, 'course_id' => $this->courseId, 'user_id' => $userId,
            'status' => $status, 'updated_at' => now()]);

        return $id;
    }

    private function as(string $email): static
    {
        $this->flushHeaders();

        return $this->withToken($this->postJson('/v1/auth/login', ['email' => $email, 'password' => 'Correct-Horse-9'])->json('data.accessToken'));
    }

    public function test_batches_fill_waitlist_transfer_and_learners_see_their_timetable(): void
    {
        $this->as('arjun@sunrise.local');
        $morning = $this->postJson("/v1/courses/{$this->courseId}/batches", ['name' => ' Morning ', 'capacity' => 1])->assertCreated()
            ->assertJsonPath('data.name', 'Morning')->json('data.id');
        $evening = $this->postJson("/v1/courses/{$this->courseId}/batches", ['name' => 'Evening'])->json('data.id');
        $this->postJson("/v1/batches/{$morning}/members", ['enrollmentId' => $this->enrolmentId])->assertCreated()->assertJsonCount(1, 'data.members');
        $this->postJson("/v1/batches/{$morning}/members", ['enrollmentId' => $this->enrolmentId])->assertStatus(409);
        $this->postJson("/v1/batches/{$morning}/members", ['enrollmentId' => $this->enrolment2Id])->assertStatus(409)->assertJsonPath('detail', 'This batch is full');
        $this->postJson("/v1/batches/{$morning}/waitlist", ['enrollmentId' => $this->enrolment2Id])->assertJsonPath('data.waitlist.0.position', 1);
        $this->postJson("/v1/batches/{$evening}/transfer", ['enrollmentId' => $this->enrolmentId, 'fromBatchId' => $evening])->assertStatus(400);
        $this->postJson("/v1/batches/{$evening}/transfer", ['enrollmentId' => $this->enrolmentId, 'fromBatchId' => $morning])->assertJsonPath('data.members.0.learnerName', 'Sana');
        $this->postJson("/v1/batches/{$morning}/waitlist/{$this->enrolment2Id}/promote")->assertJsonPath('data.members.0.learnerName', 'Ravi')->assertJsonCount(0, 'data.waitlist');

        $this->postJson("/v1/batches/{$evening}/timetable", ['title' => 'Maths', 'day' => 'WED', 'startMinute' => 600, 'endMinute' => 660])->assertCreated();
        $this->postJson("/v1/batches/{$evening}/timetable", ['title' => 'Lab', 'day' => 'MON', 'startMinute' => 540, 'endMinute' => 600])->assertCreated();
        $this->postJson("/v1/batches/{$evening}/timetable", ['title' => 'Bad', 'day' => 'MON', 'startMinute' => 600, 'endMinute' => 600])->assertStatus(422);
        $this->as('sana@sunrise.local')->getJson("/v1/learn/courses/{$this->courseId}/timetable")
            ->assertJsonPath('data.batchName', 'Evening')->assertJsonPath('data.entries.0.day', 'MON')->assertJsonPath('data.entries.1.day', 'WED');
        $this->assertSame(['learn.batch.assigned', 'learn.batch.transferred'], DB::table('notifications')->where('user_id', $this->studentId)->orderBy('created_at')->pluck('kind')->all());

        $this->as('arjun@sunrise.local')->deleteJson("/v1/batches/{$evening}")->assertJsonPath('data.deleted', true);
        $this->assertSame(0, DB::table('batch_members')->where('batch_id', $evening)->count());
    }

    public function test_an_invite_code_enrols_once_and_then_is_used_up(): void
    {
        $this->as('arjun@sunrise.local');
        $this->postJson("/v1/courses/{$this->courseId}/invites", ['expiresAt' => '2020-01-01T00:00:00Z'])->assertStatus(400);
        $invite = $this->postJson("/v1/courses/{$this->courseId}/invites", ['maxUses' => 1])->assertCreated()->json('data');
        $this->assertMatchesRegularExpression('/^[A-HJ-NP-Z2-9]{8}$/', $invite['code']);

        $spaced = strtolower(substr($invite['code'], 0, 4)).'-'.substr($invite['code'], 4);
        $this->as('meera@sunrise.local')->postJson('/v1/invites/redeem', ['code' => $spaced])->assertCreated()->assertJsonPath('data.courseId', $this->courseId);
        $this->postJson('/v1/invites/redeem', ['code' => $invite['code']])->assertStatus(409)->assertJsonPath('detail', 'You are already enrolled in this course');
        DB::table('enrollments')->where('user_id', $this->student2Id)->update(['deleted_at' => now()]);
        $this->as('ravi@sunrise.local')->postJson('/v1/invites/redeem', ['code' => $invite['code']])->assertStatus(409)->assertJsonPath('detail', 'That invite code has reached its limit');

        $this->as('arjun@sunrise.local')->deleteJson("/v1/invites/{$invite['id']}")->assertJsonPath('data.revoked', true);
        $this->getJson("/v1/courses/{$this->courseId}/invites")->assertJsonPath('data.0.uses', 1)->assertJsonPath('data.0.status', 'REVOKED');
    }

    public function test_notes_are_private_and_questions_are_answered_by_staff(): void
    {
        $this->as('sana@sunrise.local');
        $note = $this->postJson("/v1/learn/lessons/{$this->lessonId}/notes", ['body' => 'No time'])->assertCreated()->json('data.id');
        $this->postJson("/v1/learn/lessons/{$this->lessonId}/notes", ['body' => 'Base, "10"', 'timestampSeconds' => 3725])->assertCreated();
        $this->postJson("/v1/learn/lessons/{$this->lessonId}/notes", ['body' => '   '])->assertStatus(422);
        $this->getJson("/v1/learn/lessons/{$this->lessonId}/notes")->assertJsonPath('data.0.timestampSeconds', 3725)->assertJsonPath('data.1.timestampSeconds', null);
        $csv = $this->get("/v1/learn/courses/{$this->courseId}/notes/export")->assertOk()->getContent();
        $this->assertStringContainsString("Zero,1:02:05,\"Base, \"\"10\"\"\",", $csv);
        $this->as('ravi@sunrise.local')->patchJson("/v1/learn/notes/{$note}", ['body' => 'mine now'])->assertNotFound();

        $question = $this->as('sana@sunrise.local')->postJson("/v1/learn/lessons/{$this->lessonId}/questions", ['body' => 'Is zero even?'])
            ->assertCreated()->assertJsonPath('data.canModerate', true)->json('data.id');
        $this->as('arjun@sunrise.local')->postJson("/v1/learn/questions/{$question}/answers", ['body' => 'Yes.'])->assertJsonPath('data.byStaff', true);
        $this->getJson('/v1/learn/qa/questions')->assertJsonCount(1, 'data')->assertJsonPath('data.0.lessonTitle', 'Zero');
        $this->as('ravi@sunrise.local')->postJson("/v1/learn/questions/{$question}/resolve", ['resolved' => true])->assertStatus(403);
        $this->as('sana@sunrise.local')->postJson("/v1/learn/questions/{$question}/resolve", ['resolved' => true])->assertJsonPath('data.resolved', true);
        $this->as('arjun@sunrise.local')->getJson('/v1/learn/qa/questions')->assertJsonCount(0, 'data');
        $this->getJson('/v1/learn/qa/questions?status=all')->assertJsonCount(1, 'data');
        $this->assertSame('learn.qa.answered', DB::table('notifications')->where('user_id', $this->studentId)->value('kind'));
    }

    public function test_live_classes_take_attendance_and_the_rule_can_bar_an_assessment(): void
    {
        $this->as('arjun@sunrise.local');
        $now = CarbonImmutable::now();
        $live = $this->postJson('/v1/live/sessions', ['courseId' => $this->courseId, 'title' => 'Today', 'joinUrl' => 'https://meet.example.com/a',
            'room' => 'Room 4', 'hostId' => $this->teacherId, 'startsAt' => $now->subMinutes(10)->toIso8601ZuluString(), 'endsAt' => $now->addHour()->toIso8601ZuluString()])
            ->assertCreated()->assertJsonPath('data.hostName', 'Arjun')->json('data.id');
        $this->postJson('/v1/live/sessions', ['courseId' => $this->courseId, 'title' => 'Clash', 'joinUrl' => 'https://meet.example.com/b',
            'room' => 'ROOM 4', 'startsAt' => $now->toIso8601ZuluString(), 'endsAt' => $now->addMinutes(30)->toIso8601ZuluString()])->assertStatus(409);
        $series = $this->postJson('/v1/live/sessions', ['courseId' => $this->courseId, 'title' => 'Weekly', 'joinUrl' => 'https://meet.example.com/w',
            'startsAt' => '2099-01-05T10:00:00Z', 'endsAt' => '2099-01-05T11:00:00Z', 'repeat' => ['frequency' => 'WEEKLY', 'daysOfWeek' => [1, 3], 'count' => 3]])->json('data.id');
        $this->assertSame(['2099-01-05', '2099-01-07', '2099-01-12'], DB::table('live_sessions')->where('title', 'Weekly')->orderBy('starts_at')->pluck('starts_at')->map(fn ($d) => substr($d, 0, 10))->all());
        $this->postJson("/v1/live/sessions/{$series}/cancel-series")->assertJsonPath('data.cancelled', 3);

        $this->as('sana@sunrise.local')->getJson('/v1/learn/live')->assertJsonPath('data.items.0.canJoin', true)->assertJsonMissingPath('data.items.0.joinUrl');
        $this->postJson("/v1/live/sessions/{$live}/join")->assertJsonPath('data.joinUrl', 'https://meet.example.com/a');
        $this->postJson("/v1/live/sessions/{$live}/check-in", ['code' => 'abcd'])->assertStatus(400);
        $this->as('arjun@sunrise.local')->putJson("/v1/live/sessions/{$live}/check-in-code", ['code' => 'abcd'])->assertOk();
        $this->as('sana@sunrise.local')->postJson("/v1/live/sessions/{$live}/check-in", ['code' => 'ABCD'])->assertJsonPath('data.status', 'LATE');

        $this->as('arjun@sunrise.local')->postJson("/v1/live/sessions/{$live}/attendance", ['entries' => [['userId' => $this->teacherId, 'status' => 'PRESENT']]])->assertStatus(400);
        $this->postJson("/v1/live/sessions/{$live}/attendance", ['entries' => [['userId' => $this->student2Id, 'status' => 'ABSENT']]])->assertCreated()
            ->assertJsonPath('data.rows.0.status', 'LATE')->assertJsonPath('data.rows.1.status', 'ABSENT');
        $request = $this->as('ravi@sunrise.local')->postJson("/v1/live/sessions/{$live}/regularizations", ['requestedStatus' => 'EXCUSED', 'reason' => 'Doctor visit'])
            ->assertCreated()->assertJsonPath('data.currentStatus', 'ABSENT')->json('data.id');

        $this->as('arjun@sunrise.local')->putJson("/v1/courses/{$this->courseId}/attendance/rule", ['minPercent' => 75, 'blocksAssessment' => true])
            ->assertJsonPath('data.rows.0.percent', 100)->assertJsonPath('data.rows.1.percent', 0)->assertJsonPath('data.rows.1.meetsMinimum', false);
        $this->assertStringContainsString('below the 75%', LiveController::assessmentBlocker($this->tenantId, $this->courseId, $this->student2Id));
        $this->postJson("/v1/live/regularizations/{$request}/decide", ['approve' => true])->assertJsonPath('data.currentStatus', 'EXCUSED');
        $this->postJson("/v1/live/regularizations/{$request}/decide", ['approve' => false])->assertStatus(400);
        // Excused is not counted, so nothing is known to be short and the gate opens.
        $this->assertNull(LiveController::assessmentBlocker($this->tenantId, $this->courseId, $this->student2Id));
    }

    public function test_a_certificate_is_issued_on_completion_verified_publicly_and_revoked(): void
    {
        $this->as('arjun@sunrise.local');
        $template = $this->postJson('/v1/certificate-templates', ['name' => 'Completion', 'title' => 'For {{learner}}', 'body' => '{{learner}} completed {{course}}. {{code}}'])
            ->assertCreated()->json('data.id');
        $this->postJson('/v1/certificates', ['courseId' => $this->courseId, 'userId' => $this->student2Id, 'templateId' => $template])->assertStatus(400);
        $cert = $this->postJson('/v1/certificates', ['courseId' => $this->courseId, 'userId' => $this->studentId, 'templateId' => $template])
            ->assertCreated()->assertJsonPath('data.title', 'For Sana')->json('data');
        $this->assertStringEndsWith($cert['code'], $cert['body']);
        $this->postJson('/v1/certificates', ['courseId' => $this->courseId, 'userId' => $this->studentId, 'templateId' => $template])->assertStatus(409);
        $this->getJson('/v1/certificate-templates')->assertJsonPath('data.0.issuedCount', 1);

        $this->as('sana@sunrise.local')->getJson('/v1/learn/certificates')->assertJsonCount(1, 'data.items');
        $this->flushHeaders()->getJson("/v1/certificates/verify/{$cert['code']}")->assertJsonPath('data.valid', true)->assertJsonPath('data.learnerName', 'Sana');
        $this->getJson('/v1/certificates/verify/nope')->assertJsonPath('data.valid', false);
        $this->as('arjun@sunrise.local')->postJson("/v1/certificates/{$cert['id']}/revoke", ['reason' => 'Issued in error'])->assertJsonPath('data.revokedReason', 'Issued in error');
        $this->postJson("/v1/certificates/{$cert['id']}/revoke", ['reason' => 'Again'])->assertStatus(409);
        $this->flushHeaders()->getJson("/v1/certificates/verify/{$cert['code']}")->assertJsonPath('data.valid', false)->assertJsonPath('data.reason', 'This certificate has been revoked');
    }
}
