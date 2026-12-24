<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * rubric levels and attachments
 *
 * Generated from apps/api/prisma/schema.prisma (models: RubricLevel, Attachment), so table and
 * column names, defaults, unique keys, indexes and foreign keys match the NestJS database.
 * Postgres enums become strings with CHECK constraints; String[] and Json become JSON.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('rubric_levels', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('criterion_id');
            $table->text('label');
            $table->text('description')->nullable();
            $table->integer('marks');
            $table->integer('position')->default(0);
            $table->index(['tenant_id', 'criterion_id', 'position']);
        });

        Schema::create('attachments', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->string('entity_type', 32);
            $table->uuid('entity_id');
            $table->text('filename');
            $table->text('content_type');
            $table->integer('size_bytes');
            $table->text('storage_key')->nullable();
            $table->text('caption')->nullable();
            $table->uuid('uploaded_by');
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('deleted_at', 3)->nullable();
            $table->index(['tenant_id', 'entity_type', 'entity_id', 'deleted_at']);
        });

        Schema::table('rubric_levels', fn (Blueprint $table) => $table->foreign(['criterion_id'])->references(['id'])->on('rubric_criteria')->cascadeOnDelete());
        DB::statement("ALTER TABLE attachments ADD CONSTRAINT attachments_entity_type_check CHECK (`entity_type` IN ('SUBMISSION','APPLICATION','SITE'))");
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
        Schema::dropIfExists('attachments');
        Schema::dropIfExists('rubric_levels');
        Schema::enableForeignKeyConstraints();
    }
};
