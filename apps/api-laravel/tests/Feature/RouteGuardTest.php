<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Route;
use Tests\TestCase;

/**
 * Deny by default (CLAUDE.md rule 1): every route must be deliberately public, or require a
 * signed-in user AND name a permission. A new route that does neither fails this test.
 */
class RouteGuardTest extends TestCase
{
    public function test_every_route_is_public_or_permission_guarded(): void
    {
        $offenders = [];
        foreach (Route::getRoutes() as $route) {
            if ($route->isFallback || str_starts_with($route->uri(), 'storage/') || $route->uri() === 'up') {
                continue;
            }
            $mw = $route->gatherMiddleware();
            $public = in_array('public', $mw, true);
            $guarded = in_array('authed', $mw, true)
                && count(array_filter($mw, fn ($m) => is_string($m) && str_starts_with($m, 'perm:'))) > 0;
            if ($public === $guarded) {
                $offenders[] = implode('|', $route->methods()).' '.$route->uri();
            }
        }

        $this->assertSame([], $offenders, 'Routes that are neither public nor permission-guarded');
    }

    public function test_unported_paths_answer_501_not_fake_data(): void
    {
        $this->getJson('/v1/invoices')->assertStatus(501)->assertJsonPath('code', 'NOT_IMPLEMENTED');
    }

    public function test_protected_route_without_a_token_is_401_problem_json(): void
    {
        $this->getJson('/v1/users')->assertStatus(401)
            ->assertHeader('Content-Type', 'application/problem+json')
            ->assertJsonPath('detail', 'Sign in to continue');
    }
}
