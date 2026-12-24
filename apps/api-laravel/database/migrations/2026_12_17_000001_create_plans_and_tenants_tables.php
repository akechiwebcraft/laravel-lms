<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Plans and tenants (institutes). Mirrors the Prisma models `Plan` and `Tenant` column for
 * column, so the data imported from PostgreSQL keeps its ids and the web app sees the same shapes.
 * Postgres enums become string columns guarded by CHECK constraints (MariaDB 10.11 enforces them).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('plans', function (Blueprint $table) {
            $table->string('key')->primary();
            $table->string('name');
            $table->text('description')->nullable();
            $table->integer('price_minor')->default(0); // money = integer minor units
            $table->char('currency', 3)->default('INR');
            $table->string('interval', 16)->default('MONTHLY');
            $table->integer('max_seats')->nullable();
            $table->integer('max_courses')->nullable();
            $table->unsignedBigInteger('storage_bytes')->nullable();
            $table->integer('ai_tokens_per_month')->nullable();
            $table->boolean('is_public')->default(true);
            $table->integer('sort_order')->default(0);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3)->useCurrent();
        });

        Schema::create('tenants', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('slug')->unique();
            $table->string('name');
            $table->string('status', 16)->default('TRIAL');
            $table->string('plan_key')->default('starter');
            $table->string('locale', 16)->default('en-IN');
            $table->string('timezone', 64)->default('Asia/Kolkata');
            $table->char('currency', 3)->default('INR');
            $table->integer('academic_year_start_month')->default(4);
            $table->text('status_reason')->nullable();
            $table->dateTime('status_changed_at', 3)->nullable();
            $table->boolean('is_demo')->default(false);
            $table->json('custom_fields')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3)->useCurrent();
            $table->dateTime('deleted_at', 3)->nullable();

            $table->foreign('plan_key')->references('key')->on('plans');
            $table->index('status');
        });

        DB::statement("ALTER TABLE tenants ADD CONSTRAINT tenants_status_check CHECK (status IN ('TRIAL','ACTIVE','SUSPENDED','ARCHIVED'))");
        DB::statement("ALTER TABLE plans ADD CONSTRAINT plans_interval_check CHECK (`interval` IN ('MONTHLY','YEARLY'))");
    }

    public function down(): void
    {
        Schema::dropIfExists('tenants');
        Schema::dropIfExists('plans');
    }
};
