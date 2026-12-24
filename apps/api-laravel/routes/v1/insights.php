<?php

use App\Http\Controllers\FamilyController;
use App\Http\Controllers\ReportController;
use App\Http\Controllers\SearchController;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

// Phase 4c-1: analytics dashboard and reports, saved views and exports, guardians and the parent's
// view, search and saved searches, plans. Loaded inside the `authed` group of routes/api.php.

Route::get('/analytics/dashboard', [ReportController::class, 'dashboard'])->middleware('perm:analytics.dashboard.view');
Route::get('/reports/entities', [ReportController::class, 'entities'])->middleware('perm:analytics.report.view');
Route::get('/reports', [ReportController::class, 'index'])->middleware('perm:analytics.report.view');
Route::get('/reports/{id}', [ReportController::class, 'show'])->middleware('perm:analytics.report.view');
Route::post('/reports', [ReportController::class, 'store'])->middleware(['perm:analytics.report.create', 'audit:analytics.report.created,ReportDefinition']);
Route::put('/reports/{id}', [ReportController::class, 'update'])->middleware(['perm:analytics.report.update', 'audit:analytics.report.updated,ReportDefinition,id']);
Route::delete('/reports/{id}', [ReportController::class, 'destroy'])->middleware(['perm:analytics.report.delete', 'audit:analytics.report.deleted,ReportDefinition,id']);
Route::post('/reports/{id}/run', [ReportController::class, 'run'])->middleware(['perm:analytics.report.run', 'audit:analytics.report.ran,ReportDefinition,id']);
Route::get('/reports/{id}/export', [ReportController::class, 'export'])->middleware(['perm:analytics.report.export', 'audit:analytics.report.exported,ReportDefinition,id']);

Route::get('/views', [ReportController::class, 'views'])->middleware('perm:data.view.view');
Route::post('/views', [ReportController::class, 'storeView'])->middleware(['perm:data.view.create', 'audit:data.view.created,SavedView']);
Route::put('/views/{id}', [ReportController::class, 'updateView'])->middleware(['perm:data.view.update', 'audit:data.view.updated,SavedView,id']);
Route::delete('/views/{id}', [ReportController::class, 'destroyView'])->middleware(['perm:data.view.delete', 'audit:data.view.deleted,SavedView,id']);
Route::get('/exports', [ReportController::class, 'exports'])->middleware('perm:data.export.view');
Route::post('/exports', [ReportController::class, 'storeExport'])->middleware(['perm:data.export.create', 'audit:data.export.requested,ExportJob']);
Route::get('/exports/{id}/download', [ReportController::class, 'download'])->middleware(['perm:data.export.view', 'audit:data.export.downloaded,ExportJob,id']);

Route::get('/users/{learnerId}/guardians', [FamilyController::class, 'index'])->middleware('perm:identity.guardian.view');
Route::post('/users/{learnerId}/guardians', [FamilyController::class, 'link'])->middleware(['perm:identity.guardian.manage', 'audit:identity.guardian.linked,GuardianLink,learnerId']);
Route::patch('/guardians/{id}', [FamilyController::class, 'update'])->middleware(['perm:identity.guardian.manage', 'audit:identity.guardian.updated,GuardianLink,id']);
Route::delete('/guardians/{id}', [FamilyController::class, 'unlink'])->middleware(['perm:identity.guardian.manage', 'audit:identity.guardian.unlinked,GuardianLink,id']);
Route::get('/family/children', [FamilyController::class, 'children'])->middleware('perm:learn.progress.view');
Route::get('/family/children/{learnerId}', [FamilyController::class, 'child'])->middleware('perm:learn.progress.view');

Route::get('/search', [SearchController::class, 'search'])->middleware('perm:search.global.query');
Route::get('/search/suggest', [SearchController::class, 'suggest'])->middleware('perm:search.global.query');
Route::post('/search/reindex', [SearchController::class, 'reindex'])->middleware(['perm:search.index.manage', 'audit:search.index.rebuilt,SearchIndex']);
Route::get('/saved-searches', [SearchController::class, 'saved'])->middleware('perm:search.saved.view');
Route::post('/saved-searches', [SearchController::class, 'storeSaved'])->middleware(['perm:search.saved.create', 'audit:search.saved.created,SavedSearch']);
Route::patch('/saved-searches/{id}', [SearchController::class, 'updateSaved'])->middleware(['perm:search.saved.update', 'audit:search.saved.updated,SavedSearch,id']);
Route::delete('/saved-searches/{id}', [SearchController::class, 'destroySaved'])->middleware(['perm:search.saved.delete', 'audit:search.saved.deleted,SavedSearch,id']);

Route::get('/plans', function () {
    return response()->json(DB::table('plans')->where('is_public', true)->orderBy('sort_order')->get()->map(fn ($p) => [
        'key' => $p->key, 'name' => $p->name, 'description' => $p->description, 'priceMinor' => (int) $p->price_minor,
        'currency' => trim($p->currency), 'interval' => $p->interval, 'maxSeats' => $p->max_seats === null ? null : (int) $p->max_seats,
        'maxCourses' => $p->max_courses === null ? null : (int) $p->max_courses, 'storageBytes' => $p->storage_bytes === null ? null : (int) $p->storage_bytes,
        'aiTokensPerMonth' => $p->ai_tokens_per_month === null ? null : (int) $p->ai_tokens_per_month, 'isPublic' => (bool) $p->is_public,
        'sortOrder' => (int) $p->sort_order, 'createdAt' => \App\Support\Iso::from($p->created_at), 'updatedAt' => \App\Support\Iso::from($p->updated_at),
    ])->all());
})->middleware('perm:tenant.usage.view');
