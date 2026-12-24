<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Phase 4a: notifications, invitations, password resets, branding and delegations
 *
 * Generated from apps/api/prisma/schema.prisma (models: TenantBranding, Invitation, PasswordReset, PermissionDelegation, Notification, NotificationPreference, NotificationDigest, NotificationDelivery), so table and
 * column names, defaults, unique keys, indexes and foreign keys match the NestJS database.
 * Postgres enums become strings with CHECK constraints; String[] and Json become JSON.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tenant_branding', function (Blueprint $table) {
            $table->uuid('tenant_id')->primary();
            $table->text('logo_url')->nullable();
            $table->text('favicon_url')->nullable();
            $table->text('brand_color')->default('#5B5BD6');
            $table->text('accent_color')->default('#12A594');
            $table->integer('radius')->default(10);
            $table->text('login_copy')->nullable();
            $table->dateTime('updated_at', 3);
        });

        Schema::create('invitations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->string('email', 191);
            $table->text('role_key');
            $table->uuid('invited_by');
            $table->string('token_hash', 191)->unique();
            $table->dateTime('expires_at', 3);
            $table->dateTime('accepted_at', 3)->nullable();
            $table->dateTime('revoked_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['tenant_id', 'email']);
        });

        Schema::create('password_resets', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('user_id');
            $table->string('token_hash', 191)->unique();
            $table->dateTime('expires_at', 3);
            $table->dateTime('used_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['user_id']);
        });

        Schema::create('permission_delegations', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('delegator_id');
            $table->uuid('delegate_id');
            $table->text('reason')->nullable();
            $table->dateTime('starts_at', 3)->useCurrent();
            $table->dateTime('ends_at', 3);
            $table->dateTime('revoked_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['tenant_id', 'delegate_id']);
            $table->index(['tenant_id', 'delegator_id']);
        });

        Schema::create('notifications', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->text('kind');
            $table->text('title');
            $table->text('body')->nullable();
            $table->json('params')->nullable();
            $table->text('link')->nullable();
            $table->dateTime('read_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->index(['tenant_id', 'user_id', 'read_at', 'created_at']);
        });

        Schema::create('notification_preferences', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->string('kind', 191);
            $table->string('channel', 32);
            $table->boolean('enabled');
            $table->dateTime('updated_at', 3);
            $table->unique(['tenant_id', 'user_id', 'kind', 'channel']);
        });

        Schema::create('notification_digests', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->string('frequency', 32);
            $table->dateTime('last_sent_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3);
            $table->unique(['tenant_id', 'user_id']);
        });

        Schema::create('notification_deliveries', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->text('kind');
            $table->string('channel', 32);
            $table->string('status', 32)->default('PENDING');
            $table->text('to');
            $table->text('subject');
            $table->text('body')->nullable();
            $table->json('params')->nullable();
            $table->text('link')->nullable();
            $table->integer('attempts')->default(0);
            $table->text('last_error')->nullable();
            $table->dateTime('next_attempt_at', 3)->useCurrent();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('sent_at', 3)->nullable();
            $table->index(['status', 'next_attempt_at']);
            $table->index(['tenant_id', 'user_id', 'created_at']);
        });

        Schema::table('tenant_branding', fn (Blueprint $table) => $table->foreign(['tenant_id'])->references(['id'])->on('tenants')->cascadeOnDelete());
        Schema::table('invitations', fn (Blueprint $table) => $table->foreign(['tenant_id'])->references(['id'])->on('tenants')->cascadeOnDelete());
        Schema::table('password_resets', fn (Blueprint $table) => $table->foreign(['user_id'])->references(['id'])->on('users')->cascadeOnDelete());
        DB::statement("ALTER TABLE notification_preferences ADD CONSTRAINT notification_preferences_channel_check CHECK (`channel` IN ('IN_APP','EMAIL'))");
        DB::statement("ALTER TABLE notification_digests ADD CONSTRAINT notification_digests_frequency_check CHECK (`frequency` IN ('IMMEDIATE','DAILY','WEEKLY'))");
        DB::statement("ALTER TABLE notification_deliveries ADD CONSTRAINT notification_deliveries_channel_check CHECK (`channel` IN ('IN_APP','EMAIL'))");
        DB::statement("ALTER TABLE notification_deliveries ADD CONSTRAINT notification_deliveries_status_check CHECK (`status` IN ('PENDING','SENT','FAILED'))");
    }

    public function down(): void
    {
        Schema::disableForeignKeyConstraints();
        Schema::dropIfExists('notification_deliveries');
        Schema::dropIfExists('notification_digests');
        Schema::dropIfExists('notification_preferences');
        Schema::dropIfExists('notifications');
        Schema::dropIfExists('permission_delegations');
        Schema::dropIfExists('password_resets');
        Schema::dropIfExists('invitations');
        Schema::dropIfExists('tenant_branding');
        Schema::enableForeignKeyConstraints();
    }
};
