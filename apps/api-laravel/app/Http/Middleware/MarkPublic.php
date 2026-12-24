<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Marks a route as deliberately public (the equivalent of NestJS `@Public()`). Does nothing else. */
class MarkPublic
{
    public function handle(Request $request, Closure $next): Response
    {
        return $next($request);
    }
}
