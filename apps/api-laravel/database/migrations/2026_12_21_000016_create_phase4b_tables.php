<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Phase 4b: live classes, attendance and certificates
 *
 * Generated from apps/api/prisma/schema.prisma (models: LiveSession, AttendanceRecord, AttendanceRule, AttendanceRegularization, CertificateTemplate, Certificate), so table and
 * column names, defaults, unique keys, indexes and foreign keys match the NestJS database.
 * Postgres enums become strings with CHECK constraints; String[] and Json become JSON.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('live_sessions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id');
            $table->uuid('batch_id')->nullable();
            $table->text('title');
            $table->text('description')->nullable();
            $table->string('provider', 32)->default('EXTERNAL');
            $table->text('join_url');
            $table->text('check_in_code')->nullable();
            $table->uuid('host_id')->nullable();
            $table->string('room', 191)->nullable();
            $table->uuid('series_id')->nullable();
            $table->dateTime('starts_at', 3);
            $table->dateTime('ends_at', 3);
            $table->string('status', 32)->default('SCHEDULED');
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'course_id', 'starts_at']);
            $table->index(['tenant_id', 'starts_at']);
            $table->index(['tenant_id', 'host_id', 'starts_at']);
            $table->index(['tenant_id', 'room', 'starts_at']);
            $table->index(['tenant_id', 'series_id']);
        });

        Schema::create('attendance_records', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('session_id');
            $table->uuid('user_id');
            $table->string('status', 32)->nullable();
            $table->text('note')->nullable();
            $table->dateTime('joined_at', 3)->nullable();
            $table->uuid('marked_by')->nullable();
            $table->dateTime('marked_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['session_id', 'user_id']);
            $table->index(['tenant_id', 'user_id']);
        });

        Schema::create('attendance_rules', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('course_id')->unique();
            $table->integer('min_percent');
            $table->boolean('blocks_assessment')->default(false);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->index(['tenant_id', 'course_id']);
        });

        Schema::create('attendance_regularizations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('session_id');
            $table->uuid('user_id');
            $table->string('requested_status', 32);
            $table->text('reason');
            $table->string('status', 32)->default('PENDING');
            $table->uuid('decided_by')->nullable();
            $table->dateTime('decided_at', 3)->nullable();
            $table->text('decision_note')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->index(['tenant_id', 'status', 'created_at']);
            $table->index(['tenant_id', 'session_id']);
            $table->index(['tenant_id', 'user_id']);
        });

        Schema::create('certificate_templates', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->text('name');
            $table->text('title');
            $table->text('body');
            $table->text('signatory_name')->nullable();
            $table->text('signatory_title')->nullable();
            $table->uuid('created_by')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'deleted_at']);
        });

        Schema::create('certificates', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('template_id');
            $table->uuid('course_id');
            $table->uuid('user_id');
            $table->string('code', 191)->unique();
            $table->text('learner_name');
            $table->text('course_title');
            $table->text('title');
            $table->text('body');
            $table->text('signatory_name')->nullable();
            $table->text('signatory_title')->nullable();
            $table->dateTime('issued_at', 3)->useCurrent();
            $table->uuid('issued_by')->nullable();
            $table->dateTime('revoked_at', 3)->nullable();
            $table->text('revoked_reason')->nullable();
            $table->uuid('revoked_by')->nullable();
            $table->index(['tenant_id', 'course_id']);
            $table->index(['tenant_id', 'user_id']);
        });

        Schema::table('attendance_records', fn (Blueprint $table) => $table->foreign(['session_id'])->references(['id'])->on('live_sessions')->cascadeOnDelete());
        Schema::table('attendance_regularizations', fn (Blueprint $table) => $table->foreign(['session_id'])->references(['id'])->on('live_sessions')->cascadeOnDelete());
        Schema::table('certificates', fn (Blueprint $table) => $table->foreign(['template_id'])->references(['id'])->on('certificate_templates')->restrictOnDelete());
        DB::statement("ALTER TABLE live_sessions ADD CONSTRAINT live_sessions_provider_check CHECK (`provider` IN ('EXTERNAL'))");
        DB::statement("ALTER TABLE live_sessions ADD CONSTRAINT live_sessions_status_check CHECK (`status` IN ('SCHEDULED','CANCELLED','ENDED'))");
        DB::statement("ALTER TABLE attendance_records ADD CONSTRAINT attendance_records_status_check CHECK (`status` IN ('PRESENT','LATE','ABSENT','EXCUSED'))");
        DB::statement("ALTER TABLE attendance_regularizations ADD CONSTRAINT attendance_regularizations_requested_status_check CHECK (`requested_status` IN ('PRESENT','LATE','ABSENT','EXCUSED'))");
        DB::statement("ALTER TABLE attendance_regularizations ADD CONSTRAINT attendance_regularizations_status_check CHECK (`status` IN ('PENDING','APPROVED','REJECTED'))");
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
        Schema::dropIfExists('certificates');
        Schema::dropIfExists('certificate_templates');
        Schema::dropIfExists('attendance_regularizations');
        Schema::dropIfExists('attendance_rules');
        Schema::dropIfExists('attendance_records');
        Schema::dropIfExists('live_sessions');
        Schema::enableForeignKeyConstraints();
    }
};
