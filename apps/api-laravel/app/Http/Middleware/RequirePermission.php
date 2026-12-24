<?php

namespace App\Http\Middleware;

use App\Support\ApiProblem;
use App\Support\AuthContext;
use App\Support\Permission;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * `perm:module.resource.action` on a route. Deny by default: routes/api.php puts every route
 * either behind this or in the explicit public group, and a test fails if one is neither.
 * `perm:self` marks a route any signed-in user may call about themselves (me, sessions…).
 * `perm:a|b` passes when either key is granted (NestJS @RequireAnyPermission).
 */
class RequirePermission
{
    public function handle(Request $request, Closure $next, string ...$keys): Response
    {
        $auth = $request->attributes->get('auth');
        if (! $auth instanceof AuthContext) {
            throw ApiProblem::unauthorized('Sign in to continue');
        }
        foreach ($keys as $key) {
            if ($key === 'self') {
                continue;
            }
            $any = array_filter(explode('|', $key), fn ($k) => Permission::allows($k, $auth->grants, $auth->denies));
            if (! $any) {
                throw new ApiProblem(403, "You do not have permission to do this ({$key}).", 'FORBIDDEN');
            }
        }

        return $next($request);
    }
}
