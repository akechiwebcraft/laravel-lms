<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Phase 2 — branches, courses, learning, media, assignments and assessments.
 *
 * Generated from apps/api/prisma/schema.prisma (models: Branch, Category, Course, CourseModule, Unit, Lesson, CourseVersion, MediaAsset, MediaCaption, MediaChapter, MediaPlayback, Batch, BatchMember, BatchWaitlistEntry, Enrollment, InviteCode, LessonProgress, LessonNote, LessonQuestion, LessonAnswer, TimetableEntry, Assignment, RubricCriterion, Submission, SubmissionCriterionMark, QuestionBank, Question, QuestionOption, Assessment, AssessmentSection, AssessmentQuestion, AssessmentTarget, Attempt, AttemptQuestion, AttemptOption, AttemptEvent), so table and
 * column names, defaults, unique keys, indexes and foreign keys match the NestJS database.
 * Postgres enums become strings with CHECK constraints; String[] and Json become JSON.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('branches', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->text('name');
            $table->string('code', 191);
            $table->text('timezone')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('deleted_at', 3)->nullable();
            $table->unique(['tenant_id', 'code']);
            $table->index(['tenant_id']);
        });

        Schema::create('categories', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->text('name');
            $table->string('slug', 191);
            $table->text('description')->nullable();
            $table->integer('position')->default(0);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->unique(['tenant_id', 'slug']);
            $table->index(['tenant_id', 'position']);
        });

        Schema::create('courses', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('category_id')->nullable();
            $table->text('title');
            $table->string('slug', 191);
            $table->text('summary')->nullable();
            $table->text('description')->nullable();
            $table->string('level', 32)->default('BEGINNER');
            $table->text('language')->default('en');
            $table->string('status', 32)->default('DRAFT');
            $table->bigInteger('price_minor')->default(0);
            $table->char('currency', 3)->default('INR');
            $table->integer('duration_minutes')->nullable();
            $table->boolean('self_enrolment')->default(false);
            $table->uuid('grade_scale_id')->nullable();
            $table->integer('access_days')->nullable();
            $table->integer('version')->default(0);
            $table->json('custom_fields')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->unique(['tenant_id', 'slug']);
            $table->index(['tenant_id', 'status']);
            $table->index(['tenant_id', 'category_id']);
            $table->index(['tenant_id', 'updated_at']);
        });

        Schema::create('course_modules', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->text('title');
            $table->text('summary')->nullable();
            $table->integer('position');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'course_id', 'position']);
        });

        Schema::create('units', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('module_id');
            $table->text('title');
            $table->integer('position');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'module_id', 'position']);
        });

        Schema::create('lessons', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('unit_id');
            $table->text('title');
            $table->string('kind', 32)->default('TEXT');
            $table->text('content_ref')->nullable();
            $table->text('body')->nullable();
            $table->integer('duration_minutes')->nullable();
            $table->boolean('is_preview')->default(false);
            $table->integer('position');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'unit_id', 'position']);
        });

        Schema::create('course_versions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->integer('version_number');
            $table->json('snapshot')->nullable();
            $table->integer('module_count');
            $table->integer('unit_count');
            $table->integer('lesson_count');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->uuid('created_by')->nullable();
            $table->unique(['course_id', 'version_number']);
            $table->index(['tenant_id', 'course_id']);
        });

        Schema::create('media_assets', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('lesson_id')->nullable();
            $table->text('filename');
            $table->text('content_type');
            $table->string('kind', 32);
            $table->bigInteger('size_bytes');
            $table->string('source', 32)->default('UPLOAD');
            $table->string('storage_key', 191)->nullable()->unique();
            $table->text('external_url')->nullable();
            $table->text('provider')->nullable();
            $table->string('status', 32)->default('READY');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->index(['tenant_id', 'lesson_id']);
        });

        Schema::create('media_captions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('media_asset_id');
            $table->text('language');
            $table->text('label');
            $table->string('storage_key', 191)->unique();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->index(['tenant_id', 'media_asset_id']);
        });

        Schema::create('media_chapters', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('media_asset_id');
            $table->text('title');
            $table->integer('start_seconds');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->index(['tenant_id', 'media_asset_id']);
        });

        Schema::create('media_playback', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('enrollment_id');
            $table->uuid('media_asset_id');
            $table->integer('position_seconds')->default(0);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['enrollment_id', 'media_asset_id']);
            $table->index(['tenant_id', 'enrollment_id']);
        });

        Schema::create('batches', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->text('name');
            $table->text('code')->nullable();
            $table->string('status', 32)->default('ACTIVE');
            $table->integer('capacity')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->index(['tenant_id', 'course_id']);
        });

        Schema::create('batch_members', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('batch_id');
            $table->uuid('enrollment_id')->unique();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->uuid('added_by')->nullable();
            $table->index(['tenant_id', 'batch_id']);
        });

        Schema::create('batch_waitlist_entries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('batch_id');
            $table->uuid('enrollment_id')->unique();
            $table->integer('position');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->uuid('added_by')->nullable();
            $table->index(['tenant_id', 'batch_id']);
        });

        Schema::create('enrollments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->uuid('user_id');
            $table->string('status', 32)->default('ACTIVE');
            $table->dateTime('enrolled_at', 3)->useCurrent();
            $table->dateTime('completed_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->uuid('enrolled_by')->nullable();
            $table->dateTime('expires_at', 3)->nullable();
            $table->index(['tenant_id', 'course_id']);
            $table->index(['tenant_id', 'user_id']);
        });

        Schema::create('invite_codes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->string('code', 191)->unique();
            $table->integer('max_uses')->nullable();
            $table->integer('uses')->default(0);
            $table->dateTime('expires_at', 3)->nullable();
            $table->string('status', 32)->default('ACTIVE');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->index(['tenant_id', 'course_id']);
        });

        Schema::create('lesson_progress', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('enrollment_id');
            $table->uuid('lesson_id');
            $table->string('status', 32)->default('NOT_STARTED');
            $table->dateTime('completed_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['enrollment_id', 'lesson_id']);
            $table->index(['tenant_id', 'enrollment_id']);
        });

        Schema::create('lesson_notes', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('enrollment_id');
            $table->uuid('lesson_id');
            $table->text('body');
            $table->integer('timestamp_seconds')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'enrollment_id', 'lesson_id']);
        });

        Schema::create('lesson_questions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('lesson_id');
            $table->uuid('enrollment_id');
            $table->uuid('author_id');
            $table->text('body');
            $table->dateTime('resolved_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'lesson_id']);
        });

        Schema::create('lesson_answers', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('question_id');
            $table->uuid('author_id');
            $table->boolean('by_staff')->default(false);
            $table->text('body');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'question_id']);
        });

        Schema::create('timetable_entries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('batch_id');
            $table->text('title');
            $table->string('day', 32);
            $table->integer('start_minute');
            $table->integer('end_minute');
            $table->text('location')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->index(['tenant_id', 'batch_id']);
        });

        Schema::create('assignments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->text('title');
            $table->text('description')->nullable();
            $table->string('type', 32)->default('ASSIGNMENT');
            $table->string('status', 32)->default('DRAFT');
            $table->string('submission_kind', 32)->default('TEXT');
            $table->integer('max_marks')->default(1000);
            $table->dateTime('due_at', 3)->nullable();
            $table->string('late_policy', 32)->default('BLOCKED');
            $table->integer('late_penalty_percent_per_day')->default(10);
            $table->boolean('allow_resubmission')->default(true);
            $table->dateTime('published_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'course_id', 'deleted_at']);
            $table->index(['tenant_id', 'status']);
        });

        Schema::create('rubric_criteria', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('assignment_id');
            $table->text('title');
            $table->text('description')->nullable();
            $table->integer('max_marks');
            $table->integer('position')->default(0);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['tenant_id', 'assignment_id', 'position']);
        });

        Schema::create('submissions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('assignment_id');
            $table->uuid('user_id');
            $table->string('status', 32)->default('SUBMITTED');
            $table->text('text')->nullable();
            $table->text('url')->nullable();
            $table->dateTime('submitted_at', 3)->useCurrent();
            $table->integer('days_late')->default(0);
            $table->integer('awarded')->nullable();
            $table->text('feedback')->nullable();
            $table->dateTime('graded_at', 3)->nullable();
            $table->uuid('graded_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['assignment_id', 'user_id']);
            $table->index(['tenant_id', 'assignment_id', 'status']);
            $table->index(['tenant_id', 'user_id']);
        });

        Schema::create('submission_criterion_marks', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('submission_id');
            $table->uuid('criterion_id');
            $table->integer('awarded');
            $table->text('comment')->nullable();
            $table->unique(['submission_id', 'criterion_id']);
            $table->index(['tenant_id', 'submission_id']);
        });

        Schema::create('question_banks', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->text('name');
            $table->text('description')->nullable();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'deleted_at']);
        });

        Schema::create('questions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('bank_id');
            $table->string('type', 32);
            $table->text('stem');
            $table->integer('marks')->default(100);
            $table->integer('negative_marks')->default(0);
            $table->string('difficulty', 32)->default('MEDIUM');
            $table->json('tags')->nullable();
            $table->text('solution')->nullable();
            $table->text('hint')->nullable();
            $table->integer('numeric_answer')->nullable();
            $table->integer('numeric_tolerance')->nullable();
            $table->json('accepted_answers')->nullable();
            $table->integer('version')->default(0);
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'bank_id', 'deleted_at']);
            $table->index(['tenant_id', 'type', 'difficulty']);
        });

        Schema::create('question_options', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('question_id');
            $table->text('text');
            $table->boolean('is_correct')->default(false);
            $table->text('feedback')->nullable();
            $table->integer('position')->default(0);
            $table->text('match_text')->nullable();
            $table->index(['tenant_id', 'question_id', 'position']);
        });

        Schema::create('assessments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->text('title');
            $table->text('description')->nullable();
            $table->text('instructions')->nullable();
            $table->string('type', 32)->default('GRADED');
            $table->string('status', 32)->default('DRAFT');
            $table->integer('time_limit_minutes')->nullable();
            $table->integer('attempts_allowed')->nullable()->default(1);
            $table->string('scoring_policy', 32)->default('BEST');
            $table->boolean('negative_marking')->default(false);
            $table->integer('pass_percent')->nullable();
            $table->boolean('shuffle_questions')->default(false);
            $table->boolean('shuffle_options')->default(false);
            $table->boolean('navigation_locked')->default(false);
            $table->text('access_code')->nullable();
            $table->dateTime('opens_at', 3)->nullable();
            $table->dateTime('closes_at', 3)->nullable();
            $table->dateTime('published_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'course_id', 'deleted_at']);
            $table->index(['tenant_id', 'status']);
        });

        Schema::create('assessment_sections', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('assessment_id');
            $table->text('title');
            $table->text('instructions')->nullable();
            $table->integer('time_limit_minutes')->nullable();
            $table->integer('position')->default(0);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->index(['tenant_id', 'assessment_id', 'position']);
        });

        Schema::create('assessment_questions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('section_id');
            $table->uuid('question_id');
            $table->integer('position')->default(0);
            $table->integer('marks_override')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->unique(['section_id', 'question_id']);
            $table->index(['tenant_id', 'section_id', 'position']);
            $table->index(['tenant_id', 'question_id']);
        });

        Schema::create('assessment_targets', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('assessment_id');
            $table->uuid('batch_id');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->unique(['assessment_id', 'batch_id']);
            $table->index(['tenant_id', 'batch_id']);
        });

        Schema::create('attempts', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('assessment_id');
            $table->uuid('user_id');
            $table->integer('attempt_no');
            $table->string('status', 32)->default('IN_PROGRESS');
            $table->dateTime('started_at', 3)->useCurrent();
            $table->dateTime('deadline_at', 3)->nullable();
            $table->dateTime('submitted_at', 3)->nullable();
            $table->boolean('auto_submitted')->default(false);
            $table->dateTime('released_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['assessment_id', 'user_id', 'attempt_no']);
            $table->index(['tenant_id', 'user_id', 'started_at']);
            $table->index(['tenant_id', 'assessment_id', 'status']);
        });

        Schema::create('attempt_questions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('attempt_id');
            $table->uuid('question_id');
            $table->integer('position');
            $table->text('section_title');
            $table->integer('section_position')->default(0);
            $table->dateTime('section_deadline_at', 3)->nullable();
            $table->string('type', 32);
            $table->text('stem');
            $table->integer('marks');
            $table->integer('negative_marks');
            $table->integer('numeric_answer')->nullable();
            $table->integer('numeric_tolerance')->nullable();
            $table->json('accepted_answers')->nullable();
            $table->json('selected_option_ids')->nullable();
            $table->text('text_answer')->nullable();
            $table->json('blank_responses')->nullable();
            $table->integer('numeric_response')->nullable();
            $table->boolean('marked_for_review')->default(false);
            $table->dateTime('answered_at', 3)->nullable();
            $table->integer('awarded')->nullable();
            $table->string('mark_source', 32)->nullable();
            $table->text('feedback')->nullable();
            $table->index(['tenant_id', 'attempt_id', 'position']);
            $table->index(['tenant_id', 'question_id']);
        });

        Schema::create('attempt_options', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('attempt_question_id');
            $table->text('text');
            $table->boolean('is_correct')->default(false);
            $table->integer('position')->default(0);
            $table->text('match_text')->nullable();
            $table->index(['tenant_id', 'attempt_question_id', 'position']);
        });

        Schema::create('attempt_events', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('attempt_id');
            $table->string('kind', 32);
            $table->dateTime('occurred_at', 3);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['tenant_id', 'attempt_id', 'occurred_at']);
        });

        Schema::table('branches', fn (Blueprint $table) => $table->foreign(['tenant_id'])->references(['id'])->on('tenants')->cascadeOnDelete());
        Schema::table('categories', fn (Blueprint $table) => $table->foreign(['tenant_id'])->references(['id'])->on('tenants')->cascadeOnDelete());
        Schema::table('courses', fn (Blueprint $table) => $table->foreign(['tenant_id'])->references(['id'])->on('tenants')->cascadeOnDelete());
        Schema::table('courses', fn (Blueprint $table) => $table->foreign(['category_id'])->references(['id'])->on('categories')->nullOnDelete());
        Schema::table('course_modules', fn (Blueprint $table) => $table->foreign(['course_id'])->references(['id'])->on('courses')->cascadeOnDelete());
        Schema::table('units', fn (Blueprint $table) => $table->foreign(['module_id'])->references(['id'])->on('course_modules')->cascadeOnDelete());
        Schema::table('lessons', fn (Blueprint $table) => $table->foreign(['unit_id'])->references(['id'])->on('units')->cascadeOnDelete());
        Schema::table('course_versions', fn (Blueprint $table) => $table->foreign(['course_id'])->references(['id'])->on('courses')->cascadeOnDelete());
        Schema::table('media_assets', fn (Blueprint $table) => $table->foreign(['lesson_id'])->references(['id'])->on('lessons')->nullOnDelete());
        Schema::table('media_captions', fn (Blueprint $table) => $table->foreign(['media_asset_id'])->references(['id'])->on('media_assets')->cascadeOnDelete());
        Schema::table('media_chapters', fn (Blueprint $table) => $table->foreign(['media_asset_id'])->references(['id'])->on('media_assets')->cascadeOnDelete());
        Schema::table('media_playback', fn (Blueprint $table) => $table->foreign(['enrollment_id'])->references(['id'])->on('enrollments')->cascadeOnDelete());
        Schema::table('media_playback', fn (Blueprint $table) => $table->foreign(['media_asset_id'])->references(['id'])->on('media_assets')->cascadeOnDelete());
        Schema::table('batches', fn (Blueprint $table) => $table->foreign(['course_id'])->references(['id'])->on('courses')->cascadeOnDelete());
        Schema::table('batch_members', fn (Blueprint $table) => $table->foreign(['batch_id'])->references(['id'])->on('batches')->cascadeOnDelete());
        Schema::table('batch_members', fn (Blueprint $table) => $table->foreign(['enrollment_id'])->references(['id'])->on('enrollments')->cascadeOnDelete());
        Schema::table('batch_waitlist_entries', fn (Blueprint $table) => $table->foreign(['batch_id'])->references(['id'])->on('batches')->cascadeOnDelete());
        Schema::table('batch_waitlist_entries', fn (Blueprint $table) => $table->foreign(['enrollment_id'])->references(['id'])->on('enrollments')->cascadeOnDelete());
        Schema::table('enrollments', fn (Blueprint $table) => $table->foreign(['course_id'])->references(['id'])->on('courses')->cascadeOnDelete());
        Schema::table('enrollments', fn (Blueprint $table) => $table->foreign(['user_id'])->references(['id'])->on('users')->cascadeOnDelete());
        Schema::table('invite_codes', fn (Blueprint $table) => $table->foreign(['course_id'])->references(['id'])->on('courses')->cascadeOnDelete());
        Schema::table('lesson_progress', fn (Blueprint $table) => $table->foreign(['enrollment_id'])->references(['id'])->on('enrollments')->cascadeOnDelete());
        Schema::table('lesson_progress', fn (Blueprint $table) => $table->foreign(['lesson_id'])->references(['id'])->on('lessons')->cascadeOnDelete());
        Schema::table('lesson_notes', fn (Blueprint $table) => $table->foreign(['enrollment_id'])->references(['id'])->on('enrollments')->cascadeOnDelete());
        Schema::table('lesson_notes', fn (Blueprint $table) => $table->foreign(['lesson_id'])->references(['id'])->on('lessons')->cascadeOnDelete());
        Schema::table('lesson_questions', fn (Blueprint $table) => $table->foreign(['lesson_id'])->references(['id'])->on('lessons')->cascadeOnDelete());
        Schema::table('lesson_questions', fn (Blueprint $table) => $table->foreign(['enrollment_id'])->references(['id'])->on('enrollments')->cascadeOnDelete());
        Schema::table('lesson_answers', fn (Blueprint $table) => $table->foreign(['question_id'])->references(['id'])->on('lesson_questions')->cascadeOnDelete());
        Schema::table('timetable_entries', fn (Blueprint $table) => $table->foreign(['batch_id'])->references(['id'])->on('batches')->cascadeOnDelete());
        Schema::table('assignments', fn (Blueprint $table) => $table->foreign(['course_id'])->references(['id'])->on('courses')->cascadeOnDelete());
        Schema::table('rubric_criteria', fn (Blueprint $table) => $table->foreign(['assignment_id'])->references(['id'])->on('assignments')->cascadeOnDelete());
        Schema::table('submissions', fn (Blueprint $table) => $table->foreign(['assignment_id'])->references(['id'])->on('assignments')->cascadeOnDelete());
        Schema::table('submission_criterion_marks', fn (Blueprint $table) => $table->foreign(['submission_id'])->references(['id'])->on('submissions')->cascadeOnDelete());
        Schema::table('submission_criterion_marks', fn (Blueprint $table) => $table->foreign(['criterion_id'])->references(['id'])->on('rubric_criteria')->cascadeOnDelete());
        Schema::table('questions', fn (Blueprint $table) => $table->foreign(['bank_id'])->references(['id'])->on('question_banks')->cascadeOnDelete());
        Schema::table('question_options', fn (Blueprint $table) => $table->foreign(['question_id'])->references(['id'])->on('questions')->cascadeOnDelete());
        Schema::table('assessments', fn (Blueprint $table) => $table->foreign(['course_id'])->references(['id'])->on('courses')->cascadeOnDelete());
        Schema::table('assessment_sections', fn (Blueprint $table) => $table->foreign(['assessment_id'])->references(['id'])->on('assessments')->cascadeOnDelete());
        Schema::table('assessment_questions', fn (Blueprint $table) => $table->foreign(['section_id'])->references(['id'])->on('assessment_sections')->cascadeOnDelete());
        Schema::table('assessment_questions', fn (Blueprint $table) => $table->foreign(['question_id'])->references(['id'])->on('questions')->cascadeOnDelete());
        Schema::table('assessment_targets', fn (Blueprint $table) => $table->foreign(['assessment_id'])->references(['id'])->on('assessments')->cascadeOnDelete());
        Schema::table('assessment_targets', fn (Blueprint $table) => $table->foreign(['batch_id'])->references(['id'])->on('batches')->cascadeOnDelete());
        Schema::table('attempts', fn (Blueprint $table) => $table->foreign(['assessment_id'])->references(['id'])->on('assessments')->cascadeOnDelete());
        Schema::table('attempt_questions', fn (Blueprint $table) => $table->foreign(['attempt_id'])->references(['id'])->on('attempts')->cascadeOnDelete());
        Schema::table('attempt_options', fn (Blueprint $table) => $table->foreign(['attempt_question_id'])->references(['id'])->on('attempt_questions')->cascadeOnDelete());
        Schema::table('attempt_events', fn (Blueprint $table) => $table->foreign(['attempt_id'])->references(['id'])->on('attempts')->cascadeOnDelete());
        DB::statement("ALTER TABLE courses ADD CONSTRAINT courses_level_check CHECK (`level` IN ('BEGINNER','INTERMEDIATE','ADVANCED'))");
        DB::statement("ALTER TABLE courses ADD CONSTRAINT courses_status_check CHECK (`status` IN ('DRAFT','IN_REVIEW','PUBLISHED','ARCHIVED'))");
        DB::statement("ALTER TABLE lessons ADD CONSTRAINT lessons_kind_check CHECK (`kind` IN ('VIDEO','TEXT','QUIZ','ASSIGNMENT','LIVE','FILE'))");
        DB::statement("ALTER TABLE media_assets ADD CONSTRAINT media_assets_kind_check CHECK (`kind` IN ('VIDEO','AUDIO','DOCUMENT','IMAGE'))");
        DB::statement("ALTER TABLE media_assets ADD CONSTRAINT media_assets_source_check CHECK (`source` IN ('UPLOAD','EXTERNAL'))");
        DB::statement("ALTER TABLE media_assets ADD CONSTRAINT media_assets_status_check CHECK (`status` IN ('PENDING','READY','FAILED'))");
        DB::statement("ALTER TABLE batches ADD CONSTRAINT batches_status_check CHECK (`status` IN ('ACTIVE','ARCHIVED'))");
        DB::statement("ALTER TABLE enrollments ADD CONSTRAINT enrollments_status_check CHECK (`status` IN ('ACTIVE','COMPLETED','CANCELLED'))");
        DB::statement("ALTER TABLE invite_codes ADD CONSTRAINT invite_codes_status_check CHECK (`status` IN ('ACTIVE','REVOKED'))");
        DB::statement("ALTER TABLE lesson_progress ADD CONSTRAINT lesson_progress_status_check CHECK (`status` IN ('NOT_STARTED','COMPLETED'))");
        DB::statement("ALTER TABLE timetable_entries ADD CONSTRAINT timetable_entries_day_check CHECK (`day` IN ('MON','TUE','WED','THU','FRI','SAT','SUN'))");
        DB::statement("ALTER TABLE assignments ADD CONSTRAINT assignments_type_check CHECK (`type` IN ('ASSIGNMENT','PROJECT','LAB','CASE_STUDY','HOMEWORK'))");
        DB::statement("ALTER TABLE assignments ADD CONSTRAINT assignments_status_check CHECK (`status` IN ('DRAFT','PUBLISHED','CLOSED'))");
        DB::statement("ALTER TABLE assignments ADD CONSTRAINT assignments_submission_kind_check CHECK (`submission_kind` IN ('TEXT','URL','FILE'))");
        DB::statement("ALTER TABLE assignments ADD CONSTRAINT assignments_late_policy_check CHECK (`late_policy` IN ('BLOCKED','PENALISED','ALLOWED'))");
        DB::statement("ALTER TABLE submissions ADD CONSTRAINT submissions_status_check CHECK (`status` IN ('SUBMITTED','GRADED','RETURNED'))");
        DB::statement("ALTER TABLE questions ADD CONSTRAINT questions_type_check CHECK (`type` IN ('MCQ','MSQ','TRUE_FALSE','NUMERIC','SHORT_ANSWER','ORDERING','MATCH'))");
        DB::statement("ALTER TABLE questions ADD CONSTRAINT questions_difficulty_check CHECK (`difficulty` IN ('EASY','MEDIUM','HARD'))");
        DB::statement("ALTER TABLE assessments ADD CONSTRAINT assessments_type_check CHECK (`type` IN ('PRACTICE','GRADED','MOCK','MIDTERM','FINAL','SURVEY'))");
        DB::statement("ALTER TABLE assessments ADD CONSTRAINT assessments_status_check CHECK (`status` IN ('DRAFT','PUBLISHED','CLOSED'))");
        DB::statement("ALTER TABLE assessments ADD CONSTRAINT assessments_scoring_policy_check CHECK (`scoring_policy` IN ('BEST','LAST','AVERAGE'))");
        DB::statement("ALTER TABLE attempts ADD CONSTRAINT attempts_status_check CHECK (`status` IN ('IN_PROGRESS','SUBMITTED'))");
        DB::statement("ALTER TABLE attempt_questions ADD CONSTRAINT attempt_questions_type_check CHECK (`type` IN ('MCQ','MSQ','TRUE_FALSE','NUMERIC','SHORT_ANSWER','ORDERING','MATCH'))");
        DB::statement("ALTER TABLE attempt_questions ADD CONSTRAINT attempt_questions_mark_source_check CHECK (`mark_source` IN ('AUTO','MANUAL'))");
        DB::statement("ALTER TABLE attempt_events ADD CONSTRAINT attempt_events_kind_check CHECK (`kind` IN ('BLURRED','FOCUSED','PASTED','COPIED','FULLSCREEN_EXITED','RESUMED'))");
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
        Schema::dropIfExists('attempt_events');
        Schema::dropIfExists('attempt_options');
        Schema::dropIfExists('attempt_questions');
        Schema::dropIfExists('attempts');
        Schema::dropIfExists('assessment_targets');
        Schema::dropIfExists('assessment_questions');
        Schema::dropIfExists('assessment_sections');
        Schema::dropIfExists('assessments');
        Schema::dropIfExists('question_options');
        Schema::dropIfExists('questions');
        Schema::dropIfExists('question_banks');
        Schema::dropIfExists('submission_criterion_marks');
        Schema::dropIfExists('submissions');
        Schema::dropIfExists('rubric_criteria');
        Schema::dropIfExists('assignments');
        Schema::dropIfExists('timetable_entries');
        Schema::dropIfExists('lesson_answers');
        Schema::dropIfExists('lesson_questions');
        Schema::dropIfExists('lesson_notes');
        Schema::dropIfExists('lesson_progress');
        Schema::dropIfExists('invite_codes');
        Schema::dropIfExists('enrollments');
        Schema::dropIfExists('batch_waitlist_entries');
        Schema::dropIfExists('batch_members');
        Schema::dropIfExists('batches');
        Schema::dropIfExists('media_playback');
        Schema::dropIfExists('media_chapters');
        Schema::dropIfExists('media_captions');
        Schema::dropIfExists('media_assets');
        Schema::dropIfExists('course_versions');
        Schema::dropIfExists('lessons');
        Schema::dropIfExists('units');
        Schema::dropIfExists('course_modules');
        Schema::dropIfExists('courses');
        Schema::dropIfExists('categories');
        Schema::dropIfExists('branches');
        Schema::enableForeignKeyConstraints();
    }
};
