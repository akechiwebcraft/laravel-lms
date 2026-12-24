<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Identity: users, their password credential (kept in its own table, as in the Prisma schema,
 * so a user row can be read without ever loading the hash) and tenant memberships.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('users', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('email')->unique();
            $table->string('phone', 32)->nullable()->unique(); // E.164, e.g. +918502854812
            $table->string('name');
            $table->text('avatar_url')->nullable();
            $table->string('locale', 16)->default('en-IN');
            $table->dateTime('email_verified_at', 3)->nullable();
            $table->dateTime('phone_verified_at', 3)->nullable();
            $table->boolean('mfa_enabled')->default(false);
            $table->string('status', 16)->default('ACTIVE');
            $table->json('custom_fields')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3)->useCurrent();
            $table->dateTime('deleted_at', 3)->nullable();

            $table->index('status');
        });

        Schema::create('credentials', function (Blueprint $table) {
            $table->uuid('user_id')->primary();
            $table->string('password_hash');
            $table->string('algorithm', 32)->default('argon2id');
            $table->integer('failed_count')->default(0);
            $table->dateTime('locked_until', 3)->nullable();
            $table->dateTime('last_changed_at', 3)->useCurrent();

            $table->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
        });

        Schema::create('user_tenant_memberships', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->uuid('branch_id')->nullable();
            $table->string('status', 16)->default('ACTIVE');
            $table->dateTime('joined_at', 3)->useCurrent();
            $table->dateTime('deleted_at', 3)->nullable();

            $table->unique(['tenant_id', 'user_id']);
            $table->index('user_id');
            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
        });

        DB::statement("ALTER TABLE users ADD CONSTRAINT users_status_check CHECK (status IN ('ACTIVE','INVITED','SUSPENDED','DEACTIVATED'))");
        DB::statement("ALTER TABLE user_tenant_memberships ADD CONSTRAINT memberships_status_check CHECK (status IN ('ACTIVE','SUSPENDED'))");
    }

    public function down(): void
    {
        Schema::dropIfExists('user_tenant_memberships');
        Schema::dropIfExists('credentials');
        Schema::dropIfExists('users');
    }
};
