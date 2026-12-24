<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Phase 4c-1
 *
 * Generated from apps/api/prisma/schema.prisma (models: GuardianLink, SavedView, ExportJob, ReportDefinition, ReportRun, SavedSearch), so table and
 * column names, defaults, unique keys, indexes and foreign keys match the NestJS database.
 * Postgres enums become strings with CHECK constraints; String[] and Json become JSON.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('guardian_links', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('guardian_id');
            $table->uuid('learner_id');
            $table->text('relationship')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->uuid('created_by')->nullable();
            $table->unique(['tenant_id', 'guardian_id', 'learner_id']);
            $table->index(['tenant_id', 'guardian_id']);
            $table->index(['tenant_id', 'learner_id']);
        });

        Schema::create('saved_views', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('owner_id');
            $table->string('entity', 191);
            $table->text('name');
            $table->json('filters')->nullable();
            $table->boolean('is_shared')->default(false);
            $table->boolean('is_default')->default(false);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'entity', 'owner_id']);
        });

        Schema::create('export_jobs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('requested_by');
            $table->text('entity');
            $table->json('columns')->nullable();
            $table->json('filters')->nullable();
            $table->uuid('report_id')->nullable();
            $table->string('status', 32)->default('PENDING');
            $table->integer('row_count')->nullable();
            $table->text('storage_key')->nullable();
            $table->text('filename');
            $table->text('error')->nullable();
            $table->dateTime('started_at', 3)->nullable();
            $table->dateTime('finished_at', 3)->nullable();
            $table->dateTime('expires_at', 3);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->index(['tenant_id', 'requested_by', 'created_at']);
            $table->index(['status', 'created_at']);
        });

        Schema::create('report_definitions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->text('name');
            $table->text('description')->nullable();
            $table->text('entity');
            $table->json('columns')->nullable();
            $table->json('filters')->nullable();
            $table->text('group_by')->nullable();
            $table->json('aggregations')->nullable();
            $table->text('sort_column')->nullable();
            $table->text('sort_dir')->default('desc');
            $table->integer('row_limit')->default(1000);
            $table->boolean('is_shared')->default(false);
            $table->uuid('owner_id');
            $table->string('schedule_frequency', 32)->default('NONE');
            $table->json('schedule_recipients')->nullable();
            $table->dateTime('last_run_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'owner_id']);
            $table->index(['tenant_id', 'schedule_frequency']);
        });

        Schema::create('report_runs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('definition_id');
            $table->uuid('run_by')->nullable();
            $table->integer('row_count');
            $table->boolean('truncated')->default(false);
            $table->integer('duration_ms');
            $table->text('format')->default('table');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['tenant_id', 'definition_id', 'created_at']);
        });

        Schema::create('saved_searches', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->text('name');
            $table->text('query');
            $table->string('visibility', 32)->default('PRIVATE');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'user_id', 'deleted_at']);
            $table->index(['tenant_id', 'visibility', 'deleted_at']);
        });

        Schema::table('guardian_links', fn (Blueprint $table) => $table->foreign(['guardian_id'])->references(['id'])->on('users')->cascadeOnDelete());
        Schema::table('guardian_links', fn (Blueprint $table) => $table->foreign(['learner_id'])->references(['id'])->on('users')->cascadeOnDelete());
        Schema::table('report_runs', fn (Blueprint $table) => $table->foreign(['definition_id'])->references(['id'])->on('report_definitions')->cascadeOnDelete());
        DB::statement("ALTER TABLE export_jobs ADD CONSTRAINT export_jobs_status_check CHECK (`status` IN ('PENDING','RUNNING','READY','FAILED','EXPIRED'))");
        DB::statement("ALTER TABLE report_definitions ADD CONSTRAINT report_definitions_schedule_frequency_check CHECK (`schedule_frequency` IN ('NONE','DAILY','WEEKLY','MONTHLY'))");
        DB::statement("ALTER TABLE saved_searches ADD CONSTRAINT saved_searches_visibility_check CHECK (`visibility` IN ('PRIVATE','SHARED'))");
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
        Schema::dropIfExists('saved_searches');
        Schema::dropIfExists('report_runs');
        Schema::dropIfExists('report_definitions');
        Schema::dropIfExists('export_jobs');
        Schema::dropIfExists('saved_views');
        Schema::dropIfExists('guardian_links');
        Schema::enableForeignKeyConstraints();
    }
};
