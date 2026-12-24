<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * grades, finance, CRM, placement and HR
 *
 * Generated from apps/api/prisma/schema.prisma (models: GradeScale, GradeScaleBand, GradeCategory, GradeCategoryItem, GradeOverride, FeePlan, TaxRate, Coupon, Scholarship, Invoice, InvoiceLine, InvoiceDiscount, Payment, CreditNote, Pipeline, PipelineStage, LeadAssignmentRule, Lead, LeadActivity, FollowUpTask, LeadMerge, Application, PlacementDrive, JobPost, JobApplication, Interview, InterviewScorecard, ScorecardRating, StaffProfile, LeaveType, LeaveBalance, LeaveRequest, StaffAttendance, Holiday, HrSettings), so table and
 * column names, defaults, unique keys, indexes and foreign keys match the NestJS database.
 * Postgres enums become strings with CHECK constraints; String[] and Json become JSON.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('grade_scales', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->string('name', 191);
            $table->boolean('is_default')->default(false);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['tenant_id', 'name']);
            $table->index(['tenant_id', 'is_default']);
        });

        Schema::create('grade_scale_bands', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('scale_id');
            $table->text('label');
            $table->integer('min_percent');
            $table->integer('grade_points')->nullable();
            $table->boolean('is_pass')->default(true);
            $table->unique(['scale_id', 'min_percent']);
            $table->index(['tenant_id', 'scale_id']);
        });

        Schema::create('grade_categories', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->text('name');
            $table->integer('weight_percent');
            $table->integer('drop_lowest')->default(0);
            $table->integer('position')->default(0);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->index(['tenant_id', 'course_id', 'position']);
        });

        Schema::create('grade_category_items', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->uuid('category_id');
            $table->string('item_kind', 32);
            $table->uuid('item_id');
            $table->unique(['course_id', 'item_kind', 'item_id']);
            $table->index(['tenant_id', 'category_id']);
        });

        Schema::create('grade_overrides', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->uuid('user_id');
            $table->string('item_kind', 32);
            $table->uuid('item_id');
            $table->integer('marks');
            $table->text('reason')->nullable();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['course_id', 'user_id', 'item_kind', 'item_id']);
            $table->index(['tenant_id', 'course_id']);
        });

        Schema::create('fee_plans', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id')->nullable();
            $table->text('name');
            $table->text('description')->nullable();
            $table->bigInteger('amount_minor');
            $table->char('currency', 3)->default('INR');
            $table->string('interval', 32)->default('ONE_OFF');
            $table->integer('installments')->default(1);
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'deleted_at']);
        });

        Schema::create('tax_rates', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->string('name', 191);
            $table->integer('basis_points');
            $table->text('registration')->nullable();
            $table->boolean('is_archived')->default(false);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['tenant_id', 'name']);
            $table->index(['tenant_id', 'is_archived']);
        });

        Schema::create('coupons', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->string('code', 191);
            $table->text('description')->nullable();
            $table->integer('percent_off')->nullable();
            $table->bigInteger('amount_off_minor')->nullable();
            $table->char('currency', 3)->default('INR');
            $table->dateTime('starts_at', 3)->nullable();
            $table->dateTime('ends_at', 3)->nullable();
            $table->integer('max_redemptions')->nullable();
            $table->integer('redeemed_count')->default(0);
            $table->boolean('is_active')->default(true);
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['tenant_id', 'code']);
            $table->index(['tenant_id', 'is_active']);
        });

        Schema::create('scholarships', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->text('name');
            $table->integer('percent_off')->nullable();
            $table->bigInteger('amount_off_minor')->nullable();
            $table->char('currency', 3)->default('INR');
            $table->uuid('course_id')->nullable();
            $table->dateTime('starts_at', 3)->nullable();
            $table->dateTime('ends_at', 3)->nullable();
            $table->text('note')->nullable();
            $table->uuid('awarded_by')->nullable();
            $table->boolean('is_active')->default(true);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->index(['tenant_id', 'user_id', 'is_active']);
        });

        Schema::create('invoices', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->text('number');
            $table->integer('year');
            $table->integer('sequence');
            $table->uuid('user_id');
            $table->uuid('course_id')->nullable();
            $table->uuid('fee_plan_id')->nullable();
            $table->string('status', 32)->default('DRAFT');
            $table->char('currency', 3)->default('INR');
            $table->text('notes')->nullable();
            $table->dateTime('issued_at', 3)->nullable();
            $table->dateTime('due_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['tenant_id', 'year', 'sequence']);
            $table->index(['tenant_id', 'status']);
            $table->index(['tenant_id', 'user_id']);
        });

        Schema::create('invoice_lines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('invoice_id');
            $table->text('description');
            $table->bigInteger('amount_minor');
            $table->integer('quantity')->default(1);
            $table->uuid('tax_rate_id')->nullable();
            $table->text('tax_rate_name')->nullable();
            $table->integer('tax_basis_points')->default(0);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['tenant_id', 'invoice_id']);
        });

        Schema::create('invoice_discounts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('invoice_id');
            $table->string('kind', 32);
            $table->uuid('coupon_id')->nullable();
            $table->uuid('scholarship_id')->nullable();
            $table->text('label');
            $table->bigInteger('amount_minor');
            $table->uuid('applied_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['tenant_id', 'invoice_id']);
        });

        Schema::create('payments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('invoice_id');
            $table->bigInteger('amount_minor');
            $table->string('method', 32);
            $table->text('reference')->nullable();
            $table->text('note')->nullable();
            $table->dateTime('paid_at', 3)->useCurrent();
            $table->uuid('recorded_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['tenant_id', 'invoice_id']);
        });

        Schema::create('credit_notes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('invoice_id');
            $table->bigInteger('amount_minor');
            $table->text('reason');
            $table->uuid('issued_by')->nullable();
            $table->dateTime('issued_at', 3)->useCurrent();
            $table->index(['tenant_id', 'invoice_id']);
        });

        Schema::create('pipelines', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->string('name', 191);
            $table->boolean('is_default')->default(false);
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->unique(['tenant_id', 'name']);
            $table->index(['tenant_id', 'deleted_at']);
        });

        Schema::create('pipeline_stages', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('pipeline_id');
            $table->string('name', 191);
            $table->string('kind', 32)->default('OPEN');
            $table->integer('position')->default(0);
            $table->integer('probability')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['pipeline_id', 'name']);
            $table->index(['tenant_id', 'pipeline_id', 'position']);
        });

        Schema::create('lead_assignment_rules', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->text('name');
            $table->integer('priority')->default(0);
            $table->uuid('course_id')->nullable();
            $table->uuid('branch_id')->nullable();
            $table->string('source', 32)->nullable();
            $table->json('assignee_ids')->nullable();
            $table->integer('cursor')->default(0);
            $table->boolean('is_active')->default(true);
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->index(['tenant_id', 'is_active', 'priority']);
        });

        Schema::create('leads', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->text('name');
            $table->text('email')->nullable();
            $table->text('phone')->nullable();
            $table->string('email_normalized', 191)->nullable();
            $table->string('phone_normalized', 191)->nullable();
            $table->string('source', 32)->default('OTHER');
            $table->text('source_detail')->nullable();
            $table->text('utm_source')->nullable();
            $table->text('utm_medium')->nullable();
            $table->text('utm_campaign')->nullable();
            $table->text('utm_term')->nullable();
            $table->text('utm_content')->nullable();
            $table->uuid('course_id')->nullable();
            $table->uuid('branch_id')->nullable();
            $table->uuid('owner_id')->nullable();
            $table->uuid('pipeline_id');
            $table->uuid('stage_id');
            $table->dateTime('next_follow_up_at', 3)->nullable();
            $table->dateTime('closed_at', 3)->nullable();
            $table->text('lost_reason')->nullable();
            $table->text('notes')->nullable();
            $table->uuid('merged_into_id')->nullable();
            $table->json('custom_fields')->nullable();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'stage_id', 'deleted_at']);
            $table->index(['tenant_id', 'owner_id', 'next_follow_up_at']);
            $table->index(['tenant_id', 'email_normalized']);
            $table->index(['tenant_id', 'phone_normalized']);
        });

        Schema::create('lead_activities', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('lead_id');
            $table->string('kind', 32);
            $table->text('body')->nullable();
            $table->uuid('from_stage_id')->nullable();
            $table->uuid('to_stage_id')->nullable();
            $table->integer('duration_minutes')->nullable();
            $table->dateTime('occurred_at', 3)->useCurrent();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['tenant_id', 'lead_id', 'occurred_at']);
        });

        Schema::create('follow_up_tasks', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('lead_id');
            $table->text('title');
            $table->dateTime('due_at', 3);
            $table->uuid('assigned_to')->nullable();
            $table->dateTime('completed_at', 3)->nullable();
            $table->uuid('completed_by')->nullable();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'assigned_to', 'completed_at', 'due_at']);
            $table->index(['tenant_id', 'lead_id']);
        });

        Schema::create('lead_merges', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('primary_lead_id');
            $table->uuid('merged_lead_id');
            $table->uuid('merged_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->unique(['merged_lead_id']);
            $table->index(['tenant_id', 'primary_lead_id']);
        });

        Schema::create('applications', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('lead_id')->nullable();
            $table->uuid('course_id');
            $table->text('applicant_name');
            $table->text('applicant_email');
            $table->text('applicant_phone')->nullable();
            $table->string('status', 32)->default('SUBMITTED');
            $table->text('reference');
            $table->integer('year');
            $table->integer('sequence');
            $table->uuid('decided_by')->nullable();
            $table->dateTime('decided_at', 3)->nullable();
            $table->text('decision_note')->nullable();
            $table->uuid('invitation_id')->nullable();
            $table->uuid('enrollment_id')->nullable()->unique();
            $table->dateTime('submitted_at', 3)->useCurrent();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->unique(['tenant_id', 'year', 'sequence']);
            $table->index(['tenant_id', 'status']);
            $table->index(['tenant_id', 'course_id']);
            $table->index(['tenant_id', 'lead_id']);
        });

        Schema::create('placement_drives', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->text('name');
            $table->text('description')->nullable();
            $table->dateTime('starts_at', 3);
            $table->dateTime('ends_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'starts_at']);
        });

        Schema::create('job_posts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('drive_id')->nullable();
            $table->text('company');
            $table->text('title');
            $table->text('description')->nullable();
            $table->text('location')->nullable();
            $table->bigInteger('ctc_minor')->nullable();
            $table->char('currency', 3)->default('INR');
            $table->integer('min_percent')->nullable();
            $table->json('eligible_course_ids')->nullable();
            $table->string('status', 32)->default('DRAFT');
            $table->dateTime('closes_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'status']);
            $table->index(['tenant_id', 'drive_id']);
        });

        Schema::create('job_applications', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('job_post_id');
            $table->uuid('user_id');
            $table->string('stage', 32)->default('APPLIED');
            $table->string('furthest', 32)->default('APPLIED');
            $table->text('note')->nullable();
            $table->dateTime('applied_at', 3)->useCurrent();
            $table->dateTime('decided_at', 3)->nullable();
            $table->uuid('decided_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->unique(['job_post_id', 'user_id']);
            $table->index(['tenant_id', 'stage']);
            $table->index(['tenant_id', 'user_id']);
        });

        Schema::create('interviews', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('application_id')->nullable();
            $table->uuid('job_post_id')->nullable();
            $table->uuid('candidate_id');
            $table->integer('round')->default(1);
            $table->text('kind')->default('technical');
            $table->string('mode', 32)->default('ONLINE');
            $table->dateTime('scheduled_at', 3);
            $table->integer('duration_minutes')->default(45);
            $table->text('meeting_url')->nullable();
            $table->json('panelist_ids')->nullable();
            $table->string('status', 32)->default('SCHEDULED');
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'scheduled_at']);
            $table->index(['tenant_id', 'candidate_id']);
        });

        Schema::create('interview_scorecards', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('interview_id');
            $table->uuid('panelist_id');
            $table->string('recommendation', 32);
            $table->text('notes')->nullable();
            $table->dateTime('submitted_at', 3)->useCurrent();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['interview_id', 'panelist_id']);
            $table->index(['tenant_id', 'interview_id']);
        });

        Schema::create('scorecard_ratings', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('scorecard_id');
            $table->text('competency');
            $table->integer('weight')->default(1);
            $table->integer('score');
            $table->text('note')->nullable();
            $table->index(['tenant_id', 'scorecard_id']);
        });

        Schema::create('staff_profiles', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->text('employee_code');
            $table->text('designation')->nullable();
            $table->string('department', 191)->nullable();
            $table->string('employment_type', 32)->default('FULL_TIME');
            $table->string('status', 32)->default('ACTIVE');
            $table->date('joined_on');
            $table->date('exited_on')->nullable();
            $table->uuid('reports_to_id')->nullable();
            $table->text('work_phone')->nullable();
            $table->json('custom_fields')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->unique(['tenant_id', 'user_id']);
            $table->index(['tenant_id', 'status']);
            $table->index(['tenant_id', 'department']);
        });

        Schema::create('leave_types', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->string('name', 191);
            $table->integer('annual_half_days');
            $table->boolean('paid')->default(true);
            $table->text('description')->nullable();
            $table->boolean('is_active')->default(true);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->unique(['tenant_id', 'name']);
            $table->index(['tenant_id', 'is_active']);
        });

        Schema::create('leave_balances', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('staff_id');
            $table->uuid('leave_type_id');
            $table->integer('year');
            $table->integer('entitled_half_days');
            $table->text('note')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['tenant_id', 'staff_id', 'leave_type_id', 'year']);
            $table->index(['tenant_id', 'year']);
        });

        Schema::create('leave_requests', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('staff_id');
            $table->uuid('leave_type_id');
            $table->date('from_date');
            $table->date('to_date');
            $table->boolean('is_half_day')->default(false);
            $table->integer('half_days');
            $table->text('reason');
            $table->string('status', 32)->default('PENDING');
            $table->uuid('decided_by')->nullable();
            $table->dateTime('decided_at', 3)->nullable();
            $table->text('decision_note')->nullable();
            $table->uuid('approval_request_id')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->index(['tenant_id', 'status', 'from_date']);
            $table->index(['tenant_id', 'staff_id', 'from_date']);
        });

        Schema::create('staff_attendance', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('staff_id');
            $table->date('date');
            $table->string('status', 32);
            $table->dateTime('check_in', 3)->nullable();
            $table->dateTime('check_out', 3)->nullable();
            $table->text('note')->nullable();
            $table->uuid('marked_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['tenant_id', 'staff_id', 'date']);
            $table->index(['tenant_id', 'date']);
        });

        Schema::create('holidays', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->date('date');
            $table->text('name');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->unique(['tenant_id', 'date']);
            $table->index(['tenant_id', 'date']);
        });

        Schema::create('hr_settings', function (Blueprint $table) {
            $table->uuid('tenant_id')->primary();
            $table->json('working_days')->nullable();
            $table->uuid('fallback_approver_id')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
        });

        Schema::table('grade_scales', fn (Blueprint $table) => $table->foreign(['tenant_id'])->references(['id'])->on('tenants')->cascadeOnDelete());
        Schema::table('grade_scale_bands', fn (Blueprint $table) => $table->foreign(['scale_id'])->references(['id'])->on('grade_scales')->cascadeOnDelete());
        Schema::table('grade_category_items', fn (Blueprint $table) => $table->foreign(['category_id'])->references(['id'])->on('grade_categories')->cascadeOnDelete());
        Schema::table('tax_rates', fn (Blueprint $table) => $table->foreign(['tenant_id'])->references(['id'])->on('tenants')->cascadeOnDelete());
        Schema::table('coupons', fn (Blueprint $table) => $table->foreign(['tenant_id'])->references(['id'])->on('tenants')->cascadeOnDelete());
        Schema::table('scholarships', fn (Blueprint $table) => $table->foreign(['tenant_id'])->references(['id'])->on('tenants')->cascadeOnDelete());
        Schema::table('invoices', fn (Blueprint $table) => $table->foreign(['fee_plan_id'])->references(['id'])->on('fee_plans')->nullOnDelete());
        Schema::table('invoice_lines', fn (Blueprint $table) => $table->foreign(['invoice_id'])->references(['id'])->on('invoices')->cascadeOnDelete());
        Schema::table('invoice_lines', fn (Blueprint $table) => $table->foreign(['tax_rate_id'])->references(['id'])->on('tax_rates')->nullOnDelete());
        Schema::table('invoice_discounts', fn (Blueprint $table) => $table->foreign(['invoice_id'])->references(['id'])->on('invoices')->cascadeOnDelete());
        Schema::table('invoice_discounts', fn (Blueprint $table) => $table->foreign(['coupon_id'])->references(['id'])->on('coupons')->nullOnDelete());
        Schema::table('invoice_discounts', fn (Blueprint $table) => $table->foreign(['scholarship_id'])->references(['id'])->on('scholarships')->nullOnDelete());
        Schema::table('payments', fn (Blueprint $table) => $table->foreign(['invoice_id'])->references(['id'])->on('invoices')->cascadeOnDelete());
        Schema::table('credit_notes', fn (Blueprint $table) => $table->foreign(['invoice_id'])->references(['id'])->on('invoices')->cascadeOnDelete());
        Schema::table('pipeline_stages', fn (Blueprint $table) => $table->foreign(['pipeline_id'])->references(['id'])->on('pipelines')->cascadeOnDelete());
        Schema::table('leads', fn (Blueprint $table) => $table->foreign(['pipeline_id'])->references(['id'])->on('pipelines')->restrictOnDelete());
        Schema::table('leads', fn (Blueprint $table) => $table->foreign(['stage_id'])->references(['id'])->on('pipeline_stages')->restrictOnDelete());
        Schema::table('leads', fn (Blueprint $table) => $table->foreign(['branch_id'])->references(['id'])->on('branches')->nullOnDelete());
        Schema::table('leads', fn (Blueprint $table) => $table->foreign(['merged_into_id'])->references(['id'])->on('leads')->nullOnDelete());
        Schema::table('lead_activities', fn (Blueprint $table) => $table->foreign(['lead_id'])->references(['id'])->on('leads')->cascadeOnDelete());
        Schema::table('lead_activities', fn (Blueprint $table) => $table->foreign(['from_stage_id'])->references(['id'])->on('pipeline_stages')->nullOnDelete());
        Schema::table('lead_activities', fn (Blueprint $table) => $table->foreign(['to_stage_id'])->references(['id'])->on('pipeline_stages')->nullOnDelete());
        Schema::table('follow_up_tasks', fn (Blueprint $table) => $table->foreign(['lead_id'])->references(['id'])->on('leads')->cascadeOnDelete());
        Schema::table('lead_merges', fn (Blueprint $table) => $table->foreign(['primary_lead_id'])->references(['id'])->on('leads')->cascadeOnDelete());
        Schema::table('lead_merges', fn (Blueprint $table) => $table->foreign(['merged_lead_id'])->references(['id'])->on('leads')->cascadeOnDelete());
        Schema::table('applications', fn (Blueprint $table) => $table->foreign(['lead_id'])->references(['id'])->on('leads')->nullOnDelete());
        Schema::table('job_posts', fn (Blueprint $table) => $table->foreign(['drive_id'])->references(['id'])->on('placement_drives')->nullOnDelete());
        Schema::table('job_applications', fn (Blueprint $table) => $table->foreign(['job_post_id'])->references(['id'])->on('job_posts')->cascadeOnDelete());
        Schema::table('interviews', fn (Blueprint $table) => $table->foreign(['application_id'])->references(['id'])->on('job_applications')->nullOnDelete());
        Schema::table('interviews', fn (Blueprint $table) => $table->foreign(['job_post_id'])->references(['id'])->on('job_posts')->nullOnDelete());
        Schema::table('interview_scorecards', fn (Blueprint $table) => $table->foreign(['interview_id'])->references(['id'])->on('interviews')->cascadeOnDelete());
        Schema::table('scorecard_ratings', fn (Blueprint $table) => $table->foreign(['scorecard_id'])->references(['id'])->on('interview_scorecards')->cascadeOnDelete());
        Schema::table('staff_profiles', fn (Blueprint $table) => $table->foreign(['reports_to_id'])->references(['id'])->on('staff_profiles')->nullOnDelete());
        Schema::table('leave_balances', fn (Blueprint $table) => $table->foreign(['staff_id'])->references(['id'])->on('staff_profiles')->cascadeOnDelete());
        Schema::table('leave_balances', fn (Blueprint $table) => $table->foreign(['leave_type_id'])->references(['id'])->on('leave_types')->cascadeOnDelete());
        Schema::table('leave_requests', fn (Blueprint $table) => $table->foreign(['staff_id'])->references(['id'])->on('staff_profiles')->cascadeOnDelete());
        Schema::table('leave_requests', fn (Blueprint $table) => $table->foreign(['leave_type_id'])->references(['id'])->on('leave_types')->restrictOnDelete());
        Schema::table('staff_attendance', fn (Blueprint $table) => $table->foreign(['staff_id'])->references(['id'])->on('staff_profiles')->cascadeOnDelete());
        DB::statement("ALTER TABLE grade_category_items ADD CONSTRAINT grade_category_items_item_kind_check CHECK (`item_kind` IN ('ASSESSMENT','ASSIGNMENT'))");
        DB::statement("ALTER TABLE grade_overrides ADD CONSTRAINT grade_overrides_item_kind_check CHECK (`item_kind` IN ('ASSESSMENT','ASSIGNMENT'))");
        DB::statement("ALTER TABLE fee_plans ADD CONSTRAINT fee_plans_interval_check CHECK (`interval` IN ('ONE_OFF','MONTHLY','TERM'))");
        DB::statement("ALTER TABLE invoices ADD CONSTRAINT invoices_status_check CHECK (`status` IN ('DRAFT','ISSUED','PAID','PART_PAID','VOID','OVERDUE'))");
        DB::statement("ALTER TABLE invoice_discounts ADD CONSTRAINT invoice_discounts_kind_check CHECK (`kind` IN ('COUPON','SCHOLARSHIP','MANUAL'))");
        DB::statement("ALTER TABLE payments ADD CONSTRAINT payments_method_check CHECK (`method` IN ('CASH','BANK_TRANSFER','CARD','UPI','CHEQUE','GATEWAY'))");
        DB::statement("ALTER TABLE pipeline_stages ADD CONSTRAINT pipeline_stages_kind_check CHECK (`kind` IN ('OPEN','WON','LOST'))");
        DB::statement("ALTER TABLE lead_assignment_rules ADD CONSTRAINT lead_assignment_rules_source_check CHECK (`source` IN ('WEB','PHONE','WALK_IN','REFERRAL','IMPORT','API','SOCIAL','EVENT','OTHER'))");
        DB::statement("ALTER TABLE leads ADD CONSTRAINT leads_source_check CHECK (`source` IN ('WEB','PHONE','WALK_IN','REFERRAL','IMPORT','API','SOCIAL','EVENT','OTHER'))");
        DB::statement("ALTER TABLE lead_activities ADD CONSTRAINT lead_activities_kind_check CHECK (`kind` IN ('NOTE','CALL','EMAIL','MEETING','WHATSAPP','SMS','STAGE_CHANGE','ASSIGNED'))");
        DB::statement("ALTER TABLE applications ADD CONSTRAINT applications_status_check CHECK (`status` IN ('SUBMITTED','UNDER_REVIEW','ACCEPTED','REJECTED','WITHDRAWN','INVITED','ENROLLED'))");
        DB::statement("ALTER TABLE job_posts ADD CONSTRAINT job_posts_status_check CHECK (`status` IN ('DRAFT','OPEN','CLOSED'))");
        DB::statement("ALTER TABLE job_applications ADD CONSTRAINT job_applications_stage_check CHECK (`stage` IN ('APPLIED','SHORTLISTED','INTERVIEWED','OFFERED','JOINED','REJECTED','WITHDRAWN'))");
        DB::statement("ALTER TABLE job_applications ADD CONSTRAINT job_applications_furthest_check CHECK (`furthest` IN ('APPLIED','SHORTLISTED','INTERVIEWED','OFFERED','JOINED','REJECTED','WITHDRAWN'))");
        DB::statement("ALTER TABLE interviews ADD CONSTRAINT interviews_mode_check CHECK (`mode` IN ('ONLINE','IN_PERSON','PHONE'))");
        DB::statement("ALTER TABLE interviews ADD CONSTRAINT interviews_status_check CHECK (`status` IN ('SCHEDULED','COMPLETED','CANCELLED','NO_SHOW'))");
        DB::statement("ALTER TABLE interview_scorecards ADD CONSTRAINT interview_scorecards_recommendation_check CHECK (`recommendation` IN ('STRONG_YES','YES','NO','STRONG_NO'))");
        DB::statement("ALTER TABLE staff_profiles ADD CONSTRAINT staff_profiles_employment_type_check CHECK (`employment_type` IN ('FULL_TIME','PART_TIME','CONTRACT','VISITING','INTERN'))");
        DB::statement("ALTER TABLE staff_profiles ADD CONSTRAINT staff_profiles_status_check CHECK (`status` IN ('ACTIVE','ON_NOTICE','EXITED'))");
        DB::statement("ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_status_check CHECK (`status` IN ('PENDING','APPROVED','REJECTED','CANCELLED'))");
        DB::statement("ALTER TABLE staff_attendance ADD CONSTRAINT staff_attendance_status_check CHECK (`status` IN ('PRESENT','ABSENT','LEAVE','HOLIDAY','WEEKLY_OFF','HALF_DAY'))");
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
        Schema::dropIfExists('hr_settings');
        Schema::dropIfExists('holidays');
        Schema::dropIfExists('staff_attendance');
        Schema::dropIfExists('leave_requests');
        Schema::dropIfExists('leave_balances');
        Schema::dropIfExists('leave_types');
        Schema::dropIfExists('staff_profiles');
        Schema::dropIfExists('scorecard_ratings');
        Schema::dropIfExists('interview_scorecards');
        Schema::dropIfExists('interviews');
        Schema::dropIfExists('job_applications');
        Schema::dropIfExists('job_posts');
        Schema::dropIfExists('placement_drives');
        Schema::dropIfExists('applications');
        Schema::dropIfExists('lead_merges');
        Schema::dropIfExists('follow_up_tasks');
        Schema::dropIfExists('lead_activities');
        Schema::dropIfExists('leads');
        Schema::dropIfExists('lead_assignment_rules');
        Schema::dropIfExists('pipeline_stages');
        Schema::dropIfExists('pipelines');
        Schema::dropIfExists('credit_notes');
        Schema::dropIfExists('payments');
        Schema::dropIfExists('invoice_discounts');
        Schema::dropIfExists('invoice_lines');
        Schema::dropIfExists('invoices');
        Schema::dropIfExists('scholarships');
        Schema::dropIfExists('coupons');
        Schema::dropIfExists('tax_rates');
        Schema::dropIfExists('fee_plans');
        Schema::dropIfExists('grade_overrides');
        Schema::dropIfExists('grade_category_items');
        Schema::dropIfExists('grade_categories');
        Schema::dropIfExists('grade_scale_bands');
        Schema::dropIfExists('grade_scales');
        Schema::enableForeignKeyConstraints();
    }
};
