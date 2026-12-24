<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Works out which institute an unauthenticated request (sign-in, sign-up) is for, from the
 * `X-Tenant-Id` header or the host (`X-Forwarded-Host` from the web BFF, else Host) matched
 * against verified rows in `tenant_domains`. Only a *hint* for public routes: an authenticated
 * request always takes its tenant from the access token.
 */
class ResolveTenant
{
    public function handle(Request $request, Closure $next): Response
    {
        $request->attributes->set('resolvedTenantId', $this->resolve($request));

        return $next($request);
    }

    private function resolve(Request $request): ?string
    {
        $header = (string) $request->header('X-Tenant-Id', '');
        if ($header !== '' && Str::isUuid($header)) {
            return $header;
        }

        $forwarded = (string) $request->header('X-Forwarded-Host', '');
        $raw = $forwarded !== '' ? trim(explode(',', $forwarded)[0]) : $request->getHost();
        $host = strtolower(explode(':', $raw)[0]);
        if ($host === '') {
            return null;
        }

        return Cache::remember("tenant-host:{$host}", 60, fn () => DB::table('tenant_domains as d')
            ->join('tenants as t', 't.id', '=', 'd.tenant_id')
            ->where('d.host', $host)->whereNotNull('d.verified_at')
            ->whereNotIn('t.status', ['SUSPENDED', 'ARCHIVED'])->whereNull('t.deleted_at')
            ->value('d.tenant_id'));
    }
}
