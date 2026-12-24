<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Authorization: the permission catalogue, roles (tenant_id NULL = system template), the
 * permissions each role grants, role assignments with a scope, per-user overrides and the
 * permission version that invalidates cached grants when any of them change.
 */
return new class extends Migration
{
    private const SCOPES = "'GLOBAL','ORG','TENANT','BRANCH','DEPARTMENT','COURSE','BATCH','RECORD'";

    public function up(): void
    {
        Schema::create('permissions', function (Blueprint $table) {
            $table->string('key')->primary();
            $table->string('module', 64);
            $table->string('resource', 64);
            $table->string('action', 64);
            $table->text('description');
            $table->boolean('is_system')->default(true);
            $table->boolean('sensitive')->default(false);

            $table->index('module');
        });

        Schema::create('roles', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->nullable();
            $table->string('key', 80);
            $table->string('name');
            $table->text('description')->nullable();
            $table->boolean('is_system')->default(false);
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('updated_at', 3)->useCurrent();
            $table->dateTime('deleted_at', 3)->nullable();

            $table->unique(['tenant_id', 'key']);
            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
        });

        Schema::create('role_permissions', function (Blueprint $table) {
            $table->uuid('role_id');
            $table->string('permission_key');

            $table->primary(['role_id', 'permission_key']);
            $table->foreign('role_id')->references('id')->on('roles')->cascadeOnDelete();
            $table->foreign('permission_key')->references('key')->on('permissions')->cascadeOnDelete();
        });

        Schema::create('user_roles', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->uuid('role_id');
            $table->string('scope_type', 16)->default('TENANT');
            $table->uuid('scope_id')->nullable();
            $table->uuid('granted_by')->nullable();
            $table->dateTime('expires_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();

            $table->unique(['tenant_id', 'user_id', 'role_id', 'scope_type', 'scope_id']);
            $table->index(['tenant_id', 'user_id']);
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
            $table->foreign('role_id')->references('id')->on('roles')->cascadeOnDelete();
        });

        Schema::create('user_permission_overrides', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->string('permission_key');
            $table->string('effect', 8);
            $table->string('scope_type', 16)->default('TENANT');
            $table->uuid('scope_id')->nullable();
            $table->text('reason')->nullable();
            $table->uuid('granted_by');
            $table->dateTime('expires_at', 3)->nullable();
            $table->dateTime('created_at', 3)->useCurrent();

            $table->index(['tenant_id', 'user_id']);
        });

        Schema::create('permission_versions', function (Blueprint $table) {
            $table->uuid('tenant_id');
            $table->uuid('user_id');
            $table->integer('version')->default(1);
            $table->dateTime('updated_at', 3)->useCurrent();

            $table->primary(['tenant_id', 'user_id']);
        });

        DB::statement('ALTER TABLE user_roles ADD CONSTRAINT user_roles_scope_check CHECK (scope_type IN ('.self::SCOPES.'))');
        DB::statement('ALTER TABLE user_permission_overrides ADD CONSTRAINT overrides_scope_check CHECK (scope_type IN ('.self::SCOPES.'))');
        DB::statement("ALTER TABLE user_permission_overrides ADD CONSTRAINT overrides_effect_check CHECK (effect IN ('ALLOW','DENY'))");
    }

    public function down(): void
    {
        Schema::dropIfExists('permission_versions');
        Schema::dropIfExists('user_permission_overrides');
        Schema::dropIfExists('user_roles');
        Schema::dropIfExists('role_permissions');
        Schema::dropIfExists('roles');
        Schema::dropIfExists('permissions');
    }
};
