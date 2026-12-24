<?php

namespace App\Http\Middleware;

use App\Services\AuditService;
use App\Support\AuthContext;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * `audit:<action>,<EntityType>[,<routeParam>]` on a route — the port of the NestJS `@Audit`
 * decorator + AuditInterceptor. After a successful response it appends to the hash-chained
 * audit log: `before` = the request body (for writes), `after` = the response payload, and the
 * entity id from the named route parameter or else the response's `id`.
 * (CLAUDE.md rule 9: every mutation leaves an audit entry.)
 */
class AuditMutation
{
    public function __construct(private AuditService $audit) {}

    public function handle(Request $request, Closure $next, string $action, string $entityType, ?string $idParam = null): Response
    {
        $response = $next($request);

        $auth = $request->attributes->get('auth');
        if (! $auth instanceof AuthContext || ! $response->isSuccessful()) {
            return $response;
        }

        $data = $response instanceof JsonResponse ? $response->getData(true) : null;
        $after = is_array($data) && array_key_exists('data', $data) ? $data['data'] : $data;
        $entityId = $idParam ? $request->route($idParam) : (is_array($after) ? ($after['id'] ?? null) : null);
        $before = in_array($request->method(), ['POST', 'PUT', 'PATCH', 'DELETE'], true) ? $request->json()->all() : null;

        try {
            $this->audit->log(
                $auth->tenantId, $auth->userId, $action, $entityType,
                is_string($entityId) ? $entityId : null,
                before: $before ?: null,
                after: is_array($after) ? $after : null,
                ip: $request->ip(),
                userAgent: $request->userAgent(),
                correlationId: $request->attributes->get('requestId'),
            );
        } catch (Throwable $e) {
            // The change itself succeeded; a failed audit write is logged loudly, not hidden.
            Log::error("Audit write failed for {$action}: ".$e->getMessage());
        }

        return $response;
    }
}
