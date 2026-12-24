<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Gives every request an id (the caller's `X-Request-Id` when sane) and wraps successful JSON
 * in the envelope the NestJS API used: `{ data, meta: { requestId } }`. The web client unwraps
 * `data`, so controllers return plain payloads.
 */
class AssignRequestId
{
    public function handle(Request $request, Closure $next): Response
    {
        $incoming = (string) $request->header('X-Request-Id', '');
        $requestId = $incoming !== '' && strlen($incoming) <= 128 ? $incoming : (string) Str::uuid();
        $request->attributes->set('requestId', $requestId);

        $response = $next($request);
        $response->headers->set('X-Request-Id', $requestId);

        if ($response instanceof JsonResponse && $response->isSuccessful()
            && ! str_contains((string) $response->headers->get('Content-Type'), 'problem+json')) {
            // A controller that returns null (JsonResponse stores it as `{}`) sends no body, with
            // its status kept, exactly as the NestJS envelope does for an undefined result.
            $payload = $response->getData();
            if ($payload === null || $response->getContent() === '{}') {
                return $response->setContent('');
            }
            $response->setData(['data' => $payload, 'meta' => ['requestId' => $requestId]]);
        }

        return $response;
    }
}
