<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\AuthzController;
use App\Http\Controllers\NotificationController;
use App\Http\Controllers\TenantController;
use App\Http\Controllers\UserController;
use Illuminate\Support\Facades\Route;

// Phase 4a: account, notifications, institute settings, people, roles and invitations.
// Loaded inside the `authed` group; the public account routes are in routes/api.php.

Route::post('/auth/change-password', [AuthController::class, 'changePassword'])->middleware(['perm:self', 'audit:auth.password.changed,User']);
Route::patch('/auth/locale', [AuthController::class, 'updateLocale'])->middleware(['perm:self', 'audit:auth.locale.updated,User']);

Route::get('/notifications', [NotificationController::class, 'index'])->middleware('perm:self');
Route::get('/notifications/unread-count', [NotificationController::class, 'unreadCount'])->middleware('perm:self');
Route::get('/notifications/preferences', [NotificationController::class, 'preferences'])->middleware('perm:self');
Route::put('/notifications/preferences', [NotificationController::class, 'updatePreference'])->middleware('perm:self');
Route::put('/notifications/preferences/digest', [NotificationController::class, 'updateDigest'])->middleware('perm:self');
Route::get('/notifications/deliveries', [NotificationController::class, 'deliveries'])->middleware('perm:notification.delivery.view');
Route::post('/notifications/deliveries/{id}/retry', [NotificationController::class, 'retryDelivery'])->middleware(['perm:notification.delivery.retry', 'audit:notification.delivery.retried,NotificationDelivery,id']);
Route::post('/notifications/read-all', [NotificationController::class, 'markAllRead'])->middleware('perm:self');
Route::post('/notifications/{id}/read', [NotificationController::class, 'markRead'])->middleware('perm:self');

Route::patch('/tenants/current', [TenantController::class, 'update'])->middleware(['perm:tenant.tenant.update', 'audit:tenant.tenant.updated,Tenant']);
Route::get('/tenants/current/settings', [TenantController::class, 'settings'])->middleware('perm:tenant.settings.view');
Route::patch('/tenants/current/settings', [TenantController::class, 'updateSettings'])->middleware(['perm:tenant.settings.update', 'audit:tenant.settings.updated,Tenant']);
Route::get('/tenants/current/usage', [TenantController::class, 'usage'])->middleware('perm:tenant.usage.view');
Route::post('/tenants/current/status', [TenantController::class, 'changeStatus'])->middleware(['perm:tenant.tenant.manage', 'audit:tenant.tenant.status_changed,Tenant']);
Route::get('/tenants/current/branding', [TenantController::class, 'branding'])->middleware('perm:tenant.branding.view');
Route::patch('/tenants/current/branding', [TenantController::class, 'updateBranding'])->middleware(['perm:tenant.branding.update', 'audit:tenant.branding.updated,TenantBranding']);
Route::get('/tenants/current/domains', [TenantController::class, 'domains'])->middleware('perm:tenant.domain.manage');
Route::post('/tenants/current/domains', [TenantController::class, 'addDomain'])->middleware(['perm:tenant.domain.manage', 'audit:tenant.domain.added,TenantDomain']);
Route::delete('/tenants/current/domains/{domainId}', [TenantController::class, 'removeDomain'])->middleware(['perm:tenant.domain.manage', 'audit:tenant.domain.removed,TenantDomain,domainId']);
Route::get('/tenants/current/branches', [TenantController::class, 'branches'])->middleware('perm:tenant.branch.view');
Route::post('/tenants/current/branches', [TenantController::class, 'storeBranch'])->middleware(['perm:tenant.branch.create', 'audit:tenant.branch.created,Branch']);
Route::patch('/tenants/current/branches/{branchId}', [TenantController::class, 'updateBranch'])->middleware(['perm:tenant.branch.update', 'audit:tenant.branch.updated,Branch,branchId']);
Route::delete('/tenants/current/branches/{branchId}', [TenantController::class, 'deleteBranch'])->middleware(['perm:tenant.branch.delete', 'audit:tenant.branch.deleted,Branch,branchId']);

Route::get('/users/students', [UserController::class, 'learners'])->middleware('perm:identity.user.view');
Route::get('/users/teachers', [UserController::class, 'teachers'])->middleware('perm:identity.user.view');
Route::get('/users/export', [UserController::class, 'export'])->middleware(['perm:identity.user.export', 'audit:identity.user.exported,User']);
Route::post('/users', [UserController::class, 'store'])->middleware(['perm:identity.user.create', 'audit:identity.user.invited,User']);
Route::post('/users/import', [UserController::class, 'import'])->middleware(['perm:identity.user.import', 'audit:identity.user.imported,User']);
Route::patch('/users/{userId}', [UserController::class, 'update'])->middleware(['perm:identity.user.update', 'audit:identity.user.updated,User,userId']);
Route::delete('/users/{userId}', [UserController::class, 'destroy'])->middleware(['perm:identity.user.delete', 'audit:identity.user.removed,User,userId']);
Route::post('/users/{userId}/impersonate', [UserController::class, 'impersonate'])->middleware(['perm:identity.user.impersonate', 'audit:identity.user.impersonated,User,userId']);
Route::get('/users/{userId}/sessions', [UserController::class, 'sessions'])->middleware('perm:identity.session.view');
Route::delete('/users/{userId}/sessions/{sessionId}', [UserController::class, 'revokeSession'])->middleware(['perm:identity.session.delete', 'audit:identity.session.revoked,Session,sessionId']);

Route::get('/invitations', [AuthController::class, 'invitations'])->middleware('perm:identity.invitation.view');
Route::post('/invitations', [AuthController::class, 'invite'])->middleware(['perm:identity.invitation.create', 'audit:identity.invitation.created,Invitation']);
Route::delete('/invitations/{id}', [AuthController::class, 'revokeInvitation'])->middleware(['perm:identity.invitation.delete', 'audit:identity.invitation.revoked,Invitation,id']);

Route::post('/authz/roles', [AuthzController::class, 'storeRole'])->middleware(['perm:authz.role.create', 'audit:authz.role.created,Role']);
Route::post('/authz/roles/from-template', [AuthzController::class, 'fromTemplate'])->middleware(['perm:authz.role.create', 'audit:authz.role.created,Role']);
Route::post('/authz/roles/{roleId}/clone', [AuthzController::class, 'cloneRole'])->middleware(['perm:authz.role.create', 'audit:authz.role.cloned,Role,roleId']);
Route::patch('/authz/roles/{roleId}', [AuthzController::class, 'updateRole'])->middleware(['perm:authz.role.update', 'audit:authz.role.updated,Role,roleId']);
Route::delete('/authz/roles/{roleId}', [AuthzController::class, 'destroyRole'])->middleware(['perm:authz.role.delete', 'audit:authz.role.deleted,Role,roleId']);
Route::get('/authz/assignments', [AuthzController::class, 'assignments'])->middleware('perm:authz.assignment.view');
Route::post('/authz/assignments', [AuthzController::class, 'assign'])->middleware(['perm:authz.assignment.create', 'audit:authz.assignment.created,UserRole']);
Route::delete('/authz/assignments/{assignmentId}', [AuthzController::class, 'revokeAssignment'])->middleware(['perm:authz.assignment.delete', 'audit:authz.assignment.revoked,UserRole,assignmentId']);
Route::get('/authz/overrides', [AuthzController::class, 'overrides'])->middleware('perm:authz.override.view');
Route::post('/authz/overrides', [AuthzController::class, 'storeOverride'])->middleware(['perm:authz.override.create', 'audit:authz.override.created,UserPermissionOverride']);
Route::delete('/authz/overrides/{overrideId}', [AuthzController::class, 'destroyOverride'])->middleware(['perm:authz.override.delete', 'audit:authz.override.deleted,UserPermissionOverride,overrideId']);
Route::get('/authz/review/{userId}', [AuthzController::class, 'review'])->middleware('perm:authz.review.view');
Route::get('/authz/delegations', [AuthzController::class, 'delegations'])->middleware('perm:authz.delegation.create');
Route::post('/authz/delegations', [AuthzController::class, 'storeDelegation'])->middleware(['perm:authz.delegation.create', 'audit:authz.delegation.created,PermissionDelegation']);
Route::delete('/authz/delegations/{delegationId}', [AuthzController::class, 'revokeDelegation'])->middleware(['perm:authz.delegation.create', 'audit:authz.delegation.revoked,PermissionDelegation,delegationId']);
