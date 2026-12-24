<?php

namespace App\Http\Middleware;

use App\Services\GrantsService;
use App\Services\TokenService;
use App\Support\ApiProblem;
use App\Support\AuthContext;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/**
 * Verifies the bearer token, checks the session behind it is still live, and attaches an
 * AuthContext (user, tenant, session, permissions) to the request.
 */
class Authenticate
{
    public function __construct(private TokenService $tokens, private GrantsService $grants) {}

    public function handle(Request $request, Closure $next): Response
    {
        $token = $request->bearerToken();
        if (! $token) {
            throw ApiProblem::unauthorized('Sign in to continue');
        }
        $claims = $this->tokens->verifyAccessToken($token);

        $session = DB::table('sessions')->where('id', $claims['sid'])->first(['user_id', 'tenant_id', 'revoked_at', 'expires_at']);
        if (! $session || $session->revoked_at !== null || $session->user_id !== $claims['sub']
            || $session->tenant_id !== $claims['tid'] || now()->greaterThan($session->expires_at)) {
            throw ApiProblem::unauthorized('Session revoked');
        }

        $member = DB::table('user_tenant_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')
            ->where('m.user_id', $claims['sub'])->where('m.tenant_id', $claims['tid'])
            ->where('m.status', 'ACTIVE')->whereNull('m.deleted_at')->where('u.status', 'ACTIVE')->exists();
        if (! $member) {
            throw ApiProblem::unauthorized('This account no longer has access to this institute');
        }

        $resolved = $this->grants->resolve($claims['sub'], $claims['tid']);
        $request->attributes->set('auth', new AuthContext(
            userId: $claims['sub'],
            tenantId: $claims['tid'],
            sessionId: $claims['sid'],
            permissionVersion: $resolved['version'],
            roles: $resolved['roles'],
            grants: $resolved['grants'],
            denies: $resolved['denies'],
        ));

        return $next($request);
    }
}
