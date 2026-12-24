<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Hosts that map to an institute (e.g. `sunrise.localhost`, a custom domain). Sign-in and
 * sign-up resolve the institute from the request's host through this table.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tenant_domains', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->uuid('tenant_id');
            $table->string('host')->unique();
            $table->boolean('is_primary')->default(false);
            $table->dateTime('verified_at', 3)->nullable();
            $table->string('verify_token')->nullable();
            $table->dateTime('created_at', 3)->useCurrent();

            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tenant_domains');
    }
};
