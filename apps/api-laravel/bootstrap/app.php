<?php

use App\Http\Middleware\AssignRequestId;
use App\Http\Middleware\AuditMutation;
use App\Http\Middleware\Authenticate;
use App\Http\Middleware\MarkPublic;
use App\Http\Middleware\RequirePermission;
use App\Http\Middleware\ResolveTenant;
use App\Support\ApiProblem;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

/** Build the RFC 9457 problem body the NestJS API sent. */
$problem = function (Request $request, int $status, string $title, ?string $detail, string $code, array $errors = []) {
    $requestId = $request->attributes->get('requestId') ?? (string) Str::uuid();
    $body = array_filter([
        'type' => 'https://docs.akechi.com/errors/'.strtolower(str_replace('_', '-', $code)),
        'title' => $title,
        'status' => $status,
        'detail' => $detail,
        'code' => $code,
        'requestId' => $requestId,
        'errors' => $errors ?: null,
    ], fn ($v) => $v !== null);

    return response()->json($body, $status, ['Content-Type' => 'application/problem+json', 'X-Request-Id' => $requestId]);
};

$titles = [400 => 'Bad request', 401 => 'Unauthorized', 402 => 'Payment required', 403 => 'Forbidden', 404 => 'Not found',
    405 => 'Method not allowed', 409 => 'Conflict', 422 => 'Validation failed', 429 => 'Too many requests', 501 => 'Not implemented'];

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        api: __DIR__.'/../routes/api.php',
        apiPrefix: '', // same paths as the NestJS API: /auth/login, /users…
        commands: __DIR__.'/../routes/console.php',
        then: function () {
            // 10 sign-in attempts a minute per IP + email, on top of the per-account lockout.
            RateLimiter::for('auth', fn (Request $r) => Limit::perMinute(10)->by($r->ip().'|'.strtolower((string) $r->input('email'))));
            RateLimiter::for('public-lead', fn (Request $r) => Limit::perMinute(5)->by(strtolower((string) $r->route('slug')).':'.$r->ip()));
        },
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias([
            'perm' => RequirePermission::class,
            'audit' => AuditMutation::class,
        ]);
        $middleware->prepend(AssignRequestId::class);
        $middleware->group('public', [MarkPublic::class, ResolveTenant::class]);
        $middleware->group('authed', [Authenticate::class]);
    })
    ->withExceptions(function (Exceptions $exceptions) use ($problem, $titles): void {
        $exceptions->render(function (ApiProblem $e, Request $request) use ($problem, $titles) {
            return $problem($request, $e->status, $titles[$e->status] ?? 'Error', $e->detail, $e->problemCode ?: 'ERROR', $e->errors);
        });
        $exceptions->render(function (ValidationException $e, Request $request) use ($problem) {
            $errors = [];
            foreach ($e->errors() as $field => $messages) {
                foreach ($messages as $message) {
                    $errors[] = ['field' => $field, 'message' => $message];
                }
            }

            return $problem($request, 422, 'Validation failed', $errors[0]['message'] ?? 'Check the highlighted fields', 'VALIDATION_FAILED', $errors);
        });
        $exceptions->render(function (ThrottleRequestsException $e, Request $request) use ($problem) {
            return $problem($request, 429, 'Too many requests', 'Too many attempts. Wait a minute and try again.', 'RATE_LIMITED');
        });
        $exceptions->render(function (HttpExceptionInterface $e, Request $request) use ($problem, $titles) {
            $status = $e->getStatusCode();

            return $problem($request, $status, $titles[$status] ?? 'Error', $e->getMessage() ?: null, strtoupper(str_replace(' ', '_', $titles[$status] ?? 'ERROR')));
        });
        // A unique key said no: 409, naming the columns but not the index (as the NestJS filter does).
        $exceptions->render(function (\Illuminate\Database\UniqueConstraintViolationException $e, Request $request) use ($problem) {
            preg_match("/for key '(?:[^.']*\\.)?([^']+)'/", $e->getMessage(), $m);
            $table = $e->getSql() !== "" && preg_match("/^insert into `([^`]+)`|^update `([^`]+)`/", $e->getSql(), $t) ? ($t[1] ?: ($t[2] ?? "")) : "";
            $fields = [];
            if (isset($m[1]) && $table !== "") {
                foreach (\Illuminate\Support\Facades\Schema::getIndexes($table) as $index) {
                    if ($index["name"] === $m[1]) {
                        $fields = array_values(array_diff($index["columns"], ["tenant_id", "deleted_at"]));
                    }
                }
            }

            return $problem($request, 409, "That already exists", $fields ? "A record with this ".implode(" and ", $fields)." already exists." : null, "CONFLICT",
                array_map(fn ($f) => ["field" => $f, "message" => "Already taken"], $fields));
        });
        $exceptions->render(function (\Throwable $e, Request $request) use ($problem) {
            report($e);

            return $problem($request, 500, 'Something went wrong on our side',
                'The failure has been logged. Quote the request id if you contact support.', 'INTERNAL');
        });
    })->create();
