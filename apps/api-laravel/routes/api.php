<?php

use App\Http\Controllers\AuditController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\AuthzController;
use App\Http\Controllers\TenantController;
use App\Http\Controllers\UserController;
use App\Support\ApiProblem;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

/*
| Deny by default. Every route is in exactly one of two groups:
|   - `public`  — reachable without signing in (each one listed on purpose);
|   - `authed`  — needs a valid session AND a `perm:` key (`perm:self` = any signed-in user,
|                 about their own account).
| tests/Feature/RouteGuardTest.php fails if a route is in neither.
*/

// Like the NestJS API: /health sits outside the /v1 prefix, everything else is under it.
// Liveness answers without touching the database; readiness checks it. PHP keeps no long-lived
// process, so `uptime` is the age of the PHP worker that served the request.
Route::middleware('public')->get('/health', fn () => ['status' => 'ok', 'uptime' => (int) round(microtime(true) - ($_SERVER['REQUEST_TIME_FLOAT'] ?? microtime(true)))]);
Route::middleware('public')->get('/health/ready', function () {
    try {
        DB::select('select 1');
        $checks = ['database' => 'ok'];
    } catch (\Throwable $e) {
        $checks = ['database' => 'down: '.$e->getMessage()];
    }

    return ['status' => $checks['database'] === 'ok' ? 'ok' : 'down', 'checks' => $checks];
});

Route::prefix('v1')->group(function () {

Route::middleware('public')->group(function () {
    Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:auth');
    Route::post('/auth/select-tenant', [AuthController::class, 'selectTenant'])->middleware('throttle:auth');
    Route::post('/auth/refresh', [AuthController::class, 'refresh']);
    Route::get('/auth/registerable-roles', [AuthController::class, 'registerableRoles']);
    Route::post('/auth/register', [AuthController::class, 'register'])->middleware('throttle:auth');
    Route::get('/auth/oauth/providers', [AuthController::class, 'oauthProviders']);
    Route::post('/auth/oauth/exchange', [AuthController::class, 'oauthExchange'])->middleware('throttle:auth');
    Route::get('/auth/oauth/{provider}', [AuthController::class, 'oauthRedirect'])->whereIn('provider', ['google', 'microsoft', 'github']);
    Route::get('/auth/oauth/{provider}/callback', [AuthController::class, 'oauthCallback'])->whereIn('provider', ['google', 'microsoft', 'github']);
    Route::post('/auth/mfa/verify', [AuthController::class, 'mfaVerify'])->middleware('throttle:auth');

    // Phase 4c-2: the institute's public website and the platform status probe.
    Route::get('/public/status', [\App\Http\Controllers\PlatformController::class, 'status']);
    Route::prefix('/public/institutes/{slug}/site')->group(function () {
        Route::get('/', [\App\Http\Controllers\CmsController::class, 'publicSite']);
        Route::get('/sitemap', [\App\Http\Controllers\CmsController::class, 'sitemap']);
        Route::get('/pages/{pageSlug}', [\App\Http\Controllers\CmsController::class, 'publicPage']);
        Route::get('/posts', [\App\Http\Controllers\CmsController::class, 'publicPosts']);
        Route::get('/posts/{postSlug}', [\App\Http\Controllers\CmsController::class, 'publicPost']);
        Route::get('/gallery/{imageId}', [\App\Http\Controllers\CmsController::class, 'galleryImage'])->whereUuid('imageId');
    });
    Route::post('/auth/forgot-password', [AuthController::class, 'forgotPassword'])->middleware('throttle:auth');
    Route::post('/auth/reset-password', [AuthController::class, 'resetPassword'])->middleware('throttle:auth');
    Route::post('/auth/invitations/lookup', [AuthController::class, 'lookupInvitation'])->middleware('throttle:auth');
    Route::post('/auth/invitations/accept', [AuthController::class, 'acceptInvitation'])->middleware('throttle:auth');
    Route::get('/certificates/verify/{code}', [\App\Http\Controllers\CertificateController::class, 'verify']);
    // The public enquiry form: 5 a minute per institute and address, on top of nothing else.
    Route::post('/public/institutes/{slug}/enquiries', [\App\Http\Controllers\CrmController::class, 'publicEnquiry'])->middleware('throttle:public-lead');
});

Route::middleware('authed')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me'])->middleware('perm:self');
    Route::post('/auth/logout', [AuthController::class, 'logout'])->middleware('perm:self');
    Route::post('/auth/logout-all', [AuthController::class, 'logoutAll'])->middleware('perm:self');
    Route::post('/auth/switch-tenant', [AuthController::class, 'switchTenant'])->middleware('perm:self');
    Route::get('/auth/sessions', [AuthController::class, 'sessions'])->middleware('perm:self');
    Route::post('/auth/mfa/enrol', [AuthController::class, 'mfaEnrol'])->middleware(['perm:self', 'audit:auth.mfa.enrol_started,User']);
    Route::post('/auth/mfa/confirm', [AuthController::class, 'mfaConfirm'])->middleware(['perm:self', 'audit:auth.mfa.enabled,User']);
    Route::delete('/auth/mfa', [AuthController::class, 'mfaDisable'])->middleware(['perm:self', 'audit:auth.mfa.disabled,User']);
    Route::delete('/auth/sessions/{sessionId}', [AuthController::class, 'revokeSession'])->middleware('perm:self')->whereUuid('sessionId');

    Route::get('/tenants/current', [TenantController::class, 'current'])->middleware('perm:tenant.tenant.view');

    Route::get('/users', [UserController::class, 'index'])->middleware('perm:identity.user.view');
    Route::get('/users/{userId}', [UserController::class, 'show'])->middleware('perm:identity.user.view')->whereUuid('userId');

    Route::get('/authz/permissions', [AuthzController::class, 'permissions'])->middleware('perm:authz.permission.view');
    Route::get('/authz/roles', [AuthzController::class, 'roles'])->middleware('perm:authz.role.view');
    Route::get('/authz/roles/{roleId}', [AuthzController::class, 'role'])->middleware('perm:authz.role.view')->whereUuid('roleId');

    Route::get('/audit-logs', [AuditController::class, 'index'])->middleware('perm:audit.log.view');
    Route::get('/audit-logs/verify', [AuditController::class, 'verify'])->middleware('perm:audit.log.view');
    Route::get('/audit-logs/export', [AuditController::class, 'export'])->middleware(['perm:audit.log.export', 'audit:audit.log.exported,AuditLog']);
    Route::get('/audit-logs/{id}/restore', [AuditController::class, 'previewRestore'])->middleware('perm:audit.log.restore')->whereUuid('id');
    Route::post('/audit-logs/{id}/restore', [AuditController::class, 'applyRestore'])->middleware('perm:audit.log.restore')->whereUuid('id');
    require __DIR__.'/v1/course.php';
    require __DIR__.'/v1/learn.php';
    require __DIR__.'/v1/assign.php';
    require __DIR__.'/v1/assess.php';
    require __DIR__.'/v1/grade.php';
    require __DIR__.'/v1/finance.php';
    require __DIR__.'/v1/hr.php';
    require __DIR__.'/v1/crm.php';
    require __DIR__.'/v1/placement.php';
    require __DIR__.'/v1/admin.php';
    require __DIR__.'/v1/live.php';
    require __DIR__.'/v1/insights.php';
    require __DIR__.'/v1/platform.php';

    Route::get('/audit-logs/{entityType}/{entityId}/history', [AuditController::class, 'history'])->middleware('perm:audit.log.view')->whereUuid('entityId');
});

});

/*
| Everything the NestJS API served that is not ported yet answers 501, honestly, instead of a
| misleading 404 or fake data. The dashboard already treats a failed widget as "no data".
*/
Route::fallback(function () {
    throw new ApiProblem(501, 'This part of Akechi has not been moved to the Laravel backend yet.', 'NOT_IMPLEMENTED');
});
