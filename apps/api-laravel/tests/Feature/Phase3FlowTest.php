<?php

namespace Tests\Feature;

use App\Services\AuditService;
use App\Services\PasswordService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * Phase 3 end to end against MariaDB: an invoice with a coupon is paid off, leave is taken
 * around a holiday, enquiries are deduplicated and merged, and a candidate moves through a
 * placement funnel with a scored interview panel.
 */
class Phase3FlowTest extends TestCase
{
    use RefreshDatabase;

    private string $tenantId;

    private string $courseId;

    private string $adminId;

    private string $teacherId;

    private string $studentId;

    private const ADMIN = [
        'grade.gradebook.view', 'grade.scale.manage',
        'finance.invoice.view', 'finance.invoice.create', 'finance.invoice.issue', 'finance.invoice.void', 'finance.invoice.refund',
        'finance.payment.record', 'finance.pricing.manage',
        'hr.staff.view', 'hr.staff.create', 'hr.leavetype.manage', 'hr.balance.manage', 'hr.leave.own', 'hr.leave.view',
        'hr.leave.request', 'hr.leave.approve', 'hr.holiday.manage',
        'crm.pipeline.view', 'crm.lead.view', 'crm.lead.create', 'crm.lead.update', 'crm.lead.assign', 'crm.lead.merge',
        'crm.lead.import', 'crm.task.create', 'crm.task.view', 'crm.application.view', 'crm.application.create',
        'crm.application.decide', 'crm.application.convert',
        'placement.drive.manage', 'placement.job.view', 'placement.job.create', 'placement.job.update', 'placement.application.own',
        'placement.application.view', 'placement.application.update', 'placement.report.view',
        'interview.interview.view', 'interview.interview.schedule', 'interview.interview.update', 'interview.scorecard.view',
        'interview.scorecard.submit', 'audit.log.view',
    ];

    private const TEACHER = ['hr.leave.own', 'hr.leave.request', 'hr.leave.approve', 'interview.interview.view', 'interview.scorecard.submit', 'crm.lead.view'];

    private const STUDENT = ['finance.invoice.own', 'placement.job.view', 'placement.application.own', 'placement.application.apply'];

    protected function setUp(): void
    {
        parent::setUp();
        $this->tenantId = (string) Str::uuid();
        $this->courseId = (string) Str::uuid();
        DB::table('plans')->insert(['key' => 'starter', 'name' => 'Starter', 'max_seats' => 100]);
        DB::table('tenants')->insert(['id' => $this->tenantId, 'slug' => 'sunrise', 'name' => 'Sunrise', 'status' => 'ACTIVE', 'plan_key' => 'starter']);
        foreach (array_unique([...self::ADMIN, ...self::TEACHER, ...self::STUDENT]) as $key) {
            [$m, $r, $a] = explode('.', $key);
            DB::table('permissions')->insert(['key' => $key, 'module' => $m, 'resource' => $r, 'action' => $a, 'description' => $key]);
        }
        DB::table('courses')->insert(['id' => $this->courseId, 'tenant_id' => $this->tenantId, 'title' => 'Numbers', 'slug' => 'numbers',
            'status' => 'PUBLISHED', 'custom_fields' => '{}', 'updated_at' => now()]);
        $this->adminId = $this->makeUser('rajesh@sunrise.local', 'Rajesh', 'admin', self::ADMIN);
        $this->teacherId = $this->makeUser('arjun@sunrise.local', 'Arjun', 'teacher', self::TEACHER);
        $this->studentId = $this->makeUser('sana@sunrise.local', 'Sana', 'student', self::STUDENT);
        DB::table('enrollments')->insert(['id' => (string) Str::uuid(), 'tenant_id' => $this->tenantId, 'course_id' => $this->courseId,
            'user_id' => $this->studentId, 'status' => 'ACTIVE', 'updated_at' => now()]);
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

    public function test_an_invoice_with_a_coupon_is_issued_paid_and_part_refunded(): void
    {
        $this->as('rajesh@sunrise.local');
        $gst = $this->postJson('/v1/finance/tax-rates', ['name' => 'GST 18', 'basisPoints' => 1800])->assertCreated()->json('data.id');
        $this->postJson('/v1/finance/tax-rates', ['name' => 'GST 18', 'basisPoints' => 1800])->assertStatus(409);
        $this->postJson('/v1/finance/coupons', ['code' => 'welcome10', 'percentOff' => 10])->assertCreated()->assertJsonPath('data.code', 'WELCOME10');

        $inv = $this->postJson('/v1/finance/invoices', ['userId' => $this->studentId, 'courseId' => $this->courseId, 'lines' => [
            ['description' => 'Tuition', 'amountMinor' => 1000000, 'taxRateId' => $gst],
            ['description' => 'Books', 'amountMinor' => 150000],
        ]])->assertCreated()->assertJsonPath('data.totalMinor', 1330000)->json('data');
        $this->assertMatchesRegularExpression('/^INV-\d{4}-000001$/', $inv['number']);
        $id = $inv['id'];

        $this->postJson("/v1/finance/invoices/{$id}/payments", ['amountMinor' => 100, 'method' => 'CASH'])->assertStatus(400);
        $this->postJson("/v1/finance/invoices/{$id}/discounts", ['kind' => 'COUPON', 'code' => 'WELCOME10'])
            ->assertJsonPath('data.discountMinor', 115000)->assertJsonPath('data.taxMinor', 162000)->assertJsonPath('data.totalMinor', 1197000);
        $this->postJson("/v1/finance/invoices/{$id}/discounts", ['kind' => 'COUPON', 'code' => 'WELCOME10'])->assertStatus(400);

        $this->postJson("/v1/finance/invoices/{$id}/issue")->assertOk()->assertJsonPath('data.status', 'ISSUED');
        $this->postJson("/v1/finance/invoices/{$id}/payments", ['amountMinor' => 2000000, 'method' => 'CASH'])->assertStatus(400);
        $this->postJson("/v1/finance/invoices/{$id}/payments", ['amountMinor' => 197000, 'method' => 'UPI'])->assertJsonPath('data.status', 'PART_PAID');
        $this->postJson("/v1/finance/invoices/{$id}/void")->assertStatus(409);
        $this->postJson("/v1/finance/invoices/{$id}/payments", ['amountMinor' => 1000000, 'method' => 'CASH'])->assertJsonPath('data.status', 'PAID');
        $this->postJson("/v1/finance/invoices/{$id}/refund", ['amountMinor' => 20000, 'reason' => 'Book returned'])
            ->assertJsonPath('data.status', 'PART_PAID')->assertJsonPath('data.dueMinor', 20000);

        $this->as('sana@sunrise.local')->getJson('/v1/learn/invoices')->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_leave_skips_a_holiday_respects_the_balance_and_needs_someone_else_to_approve(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->postJson('/v1/hr/staff', ['userId' => $this->adminId, 'employeeCode' => 'T-001', 'joinedOn' => '2024-06-01'])->assertCreated();
        $staff = $this->postJson('/v1/hr/staff', ['userId' => $this->teacherId, 'employeeCode' => 'T-002', 'joinedOn' => '2025-06-01',
            'reportsToId' => null])->assertCreated()->json('data.id');
        $type = $this->postJson('/v1/hr/leave-types', ['name' => 'Casual', 'annualHalfDays' => 24])->assertCreated()->json('data.id');
        $this->putJson('/v1/hr/balances', ['staffId' => $staff, 'leaveTypeId' => $type, 'year' => 2027, 'entitledHalfDays' => 4])->assertOk();
        $this->postJson('/v1/hr/holidays', ['date' => '2027-01-26', 'name' => 'Republic Day'])->assertCreated();

        $this->as('arjun@sunrise.local');
        $this->postJson('/v1/hr/leave', ['leaveTypeId' => $type, 'fromDate' => '2027-01-25', 'toDate' => '2027-01-29', 'reason' => 'Trip'])
            ->assertStatus(400);
        $leave = $this->postJson('/v1/hr/leave', ['leaveTypeId' => $type, 'fromDate' => '2027-01-26', 'toDate' => '2027-01-27', 'reason' => 'Family'])
            ->assertCreated()->assertJsonPath('data.halfDays', 2)->json('data.id');
        $this->postJson("/v1/hr/leave/{$leave}/decide", ['approve' => true])->assertStatus(403);

        $this->as('rajesh@sunrise.local')->postJson("/v1/hr/leave/{$leave}/decide", ['approve' => true])->assertJsonPath('data.status', 'APPROVED');
    }

    public function test_enquiries_dedupe_merge_auto_assign_and_the_public_form_never_leaks_slugs(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->postJson('/v1/crm/assignment-rules', ['name' => 'Everyone', 'assigneeIds' => [$this->teacherId, $this->adminId]])->assertCreated();
        $this->postJson('/v1/crm/leads', ['name' => 'Nobody'])->assertStatus(422);
        $first = $this->postJson('/v1/crm/leads', ['name' => 'Priya Sharma', 'phone' => '+91 98765-43210'])
            ->assertCreated()->assertJsonPath('data.stageName', 'New enquiry')->assertJsonPath('data.ownerName', 'Arjun')->json('data.id');
        $second = $this->postJson('/v1/crm/leads', ['name' => 'Priya S', 'phone' => '09876543210', 'email' => 'Priya@Example.com'])
            ->assertJsonPath('data.ownerName', 'Rajesh')->assertJsonPath('data.duplicateCount', 1)->json('data.id');

        $this->postJson("/v1/crm/leads/{$first}/tasks", ['title' => 'Call back', 'dueAt' => '2026-01-01T05:00:00.000Z'])->assertJsonPath('data.state', 'OVERDUE');
        $this->postJson('/v1/crm/leads/merge', ['primaryId' => $first, 'duplicateIds' => [$second]])
            ->assertJsonPath('data.lead.email', 'Priya@Example.com')->assertJsonPath('data.lead.overdueTasks', 1)->assertJsonCount(0, 'data.duplicates');
        $this->getJson("/v1/crm/leads/{$second}")->assertStatus(409);

        $lost = collect($this->getJson('/v1/crm/pipelines')->json('data.items.0.stages'))->firstWhere('kind', 'LOST')['id'];
        $this->postJson("/v1/crm/leads/{$first}/move", ['stageId' => $lost])->assertStatus(400);
        $this->postJson("/v1/crm/leads/{$first}/move", ['stageId' => $lost, 'lostReason' => 'Fees'])->assertJsonPath('data.stageKind', 'LOST');

        $csv = UploadedFile::fake()->createWithContent('leads.csv', "Name,Email,Phone\nAmit,amit@x.com,\n,nobody@x.com,1\nPriya,priya@example.com,\n");
        $this->post('/v1/crm/leads/import', ['file' => $csv])->assertJsonPath('data.created', 2)->assertJsonPath('data.possibleDuplicates', 1)
            ->assertJsonPath('data.errors.0.line', 3);

        $app = $this->postJson('/v1/crm/applications', ['leadId' => $first, 'courseId' => $this->courseId])
            ->assertCreated()->assertJsonPath('data.hasAccount', false)->json('data');
        $this->assertMatchesRegularExpression('/^APP-\d{4}-0001$/', $app['reference']);
        $this->postJson("/v1/crm/applications/{$app['id']}/convert")->assertStatus(400);
        $this->postJson("/v1/crm/applications/{$app['id']}/decision", ['status' => 'ACCEPTED'])->assertOk();
        // No account yet: the applicant is invited, and converting again after they accept enrols them (phase 4a).
        $this->postJson("/v1/crm/applications/{$app['id']}/convert")->assertOk()->assertJsonPath('data.outcome', 'INVITED')
            ->assertJsonPath('data.application.status', 'INVITED');
        $this->assertSame(1, DB::table('invitations')->where('email', 'priya@example.com')->whereNull('accepted_at')->count());

        $this->flushHeaders();
        $before = DB::table('leads')->count();
        $this->postJson('/v1/public/institutes/sunrise/enquiries', ['name' => 'Web visitor', 'email' => 'web@visitor.test'])->assertJsonPath('data.received', true);
        $this->postJson('/v1/public/institutes/nowhere/enquiries', ['name' => 'Web visitor', 'email' => 'web@visitor.test'])->assertJsonPath('data.received', true);
        $this->assertSame($before + 1, DB::table('leads')->count());
    }

    public function test_a_candidate_applies_moves_through_the_funnel_and_is_scored_by_the_panel(): void
    {
        $this->as('rajesh@sunrise.local');
        $this->postJson('/v1/placement/drives', ['name' => 'Campus', 'startsAt' => '2027-01-10T04:00:00Z', 'endsAt' => '2027-01-01T00:00:00Z'])->assertStatus(422);
        $job = $this->postJson('/v1/placement/jobs', ['company' => 'Infosys', 'title' => 'Trainee', 'eligibleCourseIds' => [$this->courseId], 'minPercent' => 60])
            ->assertCreated()->assertJsonPath('data.status', 'DRAFT')->json('data.id');

        $this->as('sana@sunrise.local')->getJson("/v1/placement/jobs/{$job}")->assertNotFound();
        $this->as('rajesh@sunrise.local')->postJson("/v1/placement/jobs/{$job}/status", ['status' => 'OPEN'])->assertOk();
        $this->as('sana@sunrise.local')->postJson("/v1/placement/jobs/{$job}/apply")->assertForbidden();
        $this->as('rajesh@sunrise.local')->putJson("/v1/placement/jobs/{$job}", ['company' => 'Infosys', 'title' => 'Trainee', 'eligibleCourseIds' => [$this->courseId]])->assertOk();
        $application = $this->as('sana@sunrise.local')->postJson("/v1/placement/jobs/{$job}/apply")->assertCreated()->json('data.id');
        $this->postJson("/v1/placement/jobs/{$job}/apply")->assertStatus(400);

        $this->as('rajesh@sunrise.local')->postJson("/v1/placement/applications/{$application}/stage", ['stage' => 'INTERVIEWED'])
            ->assertJsonPath('data.candidateName', 'Sana');
        $this->postJson("/v1/placement/applications/{$application}/stage", ['stage' => 'REJECTED']);
        $this->getJson("/v1/placement/funnel?jobPostId={$job}")->assertJsonPath('data.stages.2.reached', 1)->assertJsonPath('data.rejected', 1)
            ->assertJsonPath('data.placementRate', 0);

        $this->postJson('/v1/interviews', ['candidateId' => $this->studentId, 'panelistIds' => [$this->studentId], 'scheduledAt' => '2027-01-12T05:00:00Z'])->assertStatus(400);
        $iv = $this->postJson('/v1/interviews', ['applicationId' => $application, 'candidateId' => $this->studentId,
            'panelistIds' => [$this->teacherId, $this->adminId], 'scheduledAt' => '2027-01-12T05:00:00Z'])
            ->assertCreated()->assertJsonPath('data.jobTitle', 'Trainee')->assertJsonPath('data.aggregate.expected', 2)->json('data.id');

        $this->as('arjun@sunrise.local')->postJson("/v1/interviews/{$iv}/scorecard", ['recommendation' => 'STRONG_YES', 'ratings' => [
            ['competency' => 'DSA', 'weight' => 2, 'score' => 4], ['competency' => 'Comms', 'score' => 5],
        ]])->assertJsonPath('data.scorecards.0.score', 4.3)->assertJsonPath('data.aggregate', null);
        $this->as('rajesh@sunrise.local')->postJson("/v1/interviews/{$iv}/scorecard", ['recommendation' => 'NO', 'ratings' => [['competency' => 'DSA', 'score' => 2]]])
            ->assertJsonCount(2, 'data.scorecards')->assertJsonPath('data.aggregate.score', 3.2)->assertJsonPath('data.aggregate.recommendation', 'YES');

        $this->assertTrue(app(AuditService::class)->verifyChain($this->tenantId)['valid']);
    }
}
