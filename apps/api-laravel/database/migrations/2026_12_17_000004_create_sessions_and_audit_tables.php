<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Sign-in sessions with rotating refresh tokens (only the SHA-256 of a token is stored), and
 * the hash-chained audit log.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sessions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('user_id');
            $table->uuid('tenant_id');
            $table->string('ip', 64)->nullable();
            $table->text('user_agent')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();
            $table->dateTime('last_seen_at', 3)->useCurrent();
            $table->dateTime('expires_at', 3);
            $table->dateTime('revoked_at', 3)->nullable();
            $table->string('revoked_reason', 64)->nullable();

            $table->index(['user_id', 'revoked_at']);
            $table->index('tenant_id');
            $table->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
        });

        Schema::create('refresh_tokens', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('session_id');
            $table->char('token_hash', 64)->unique();
            $table->uuid('family_id');
            $table->dateTime('used_at', 3)->nullable();
            $table->dateTime('expires_at', 3);
            $table->dateTime('created_at', 3)->useCurrent();

            $table->index('family_id');
            $table->foreign('session_id')->references('id')->on('sessions')->cascadeOnDelete();
        });

        Schema::create('audit_logs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id')->nullable();
            $table->uuid('actor_id')->nullable();
            $table->uuid('impersonated_by')->nullable();
            $table->string('action', 120);
            $table->string('entity_type', 80);
            $table->uuid('entity_id')->nullable();
            $table->json('before')->nullable();
            $table->json('after')->nullable();
            $table->string('ip', 64)->nullable();
            $table->text('user_agent')->nullable();
            $table->string('correlation_id', 80)->nullable();
            $table->char('prev_hash', 64)->nullable();
            $table->char('hash', 64);
            $table->dateTime('created_at', 3)->useCurrent();

            $table->index(['tenant_id', 'entity_type', 'entity_id', 'created_at']);
            $table->index(['tenant_id', 'actor_id', 'created_at']);
            $table->index(['tenant_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('audit_logs');
        Schema::dropIfExists('refresh_tokens');
        Schema::dropIfExists('sessions');
    }
};
