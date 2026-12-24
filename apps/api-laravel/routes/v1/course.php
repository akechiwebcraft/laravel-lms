<?php

use App\Http\Controllers\CategoryController;
use App\Http\Controllers\CourseController;
use App\Http\Controllers\StructureController;
use Illuminate\Support\Facades\Route;

// Course authoring (phase 2). Loaded inside the `authed` group of routes/api.php.

Route::get('/categories', [CategoryController::class, 'index'])->middleware('perm:course.category.view');
Route::get('/categories/{id}', [CategoryController::class, 'show'])->middleware('perm:course.category.view');
Route::post('/categories', [CategoryController::class, 'store'])->middleware(['perm:course.category.create', 'audit:course.category.created,Category']);
Route::patch('/categories/{id}', [CategoryController::class, 'update'])->middleware(['perm:course.category.update', 'audit:course.category.updated,Category,id']);
Route::delete('/categories/{id}', [CategoryController::class, 'destroy'])->middleware(['perm:course.category.delete', 'audit:course.category.deleted,Category,id']);

Route::get('/courses', [CourseController::class, 'index'])->middleware('perm:course.course.view');
Route::post('/courses', [CourseController::class, 'store'])->middleware(['perm:course.course.create', 'audit:course.course.created,Course']);
Route::get('/courses/{id}', [CourseController::class, 'show'])->middleware('perm:course.course.view');
Route::patch('/courses/{id}', [CourseController::class, 'update'])->middleware(['perm:course.course.update', 'audit:course.course.updated,Course,id']);
Route::delete('/courses/{id}', [CourseController::class, 'destroy'])->middleware(['perm:course.course.delete', 'audit:course.course.deleted,Course,id']);
Route::get('/courses/{id}/versions', [CourseController::class, 'versions'])->middleware('perm:course.course.view');
Route::get('/courses/{id}/versions/{version}', [CourseController::class, 'version'])->middleware('perm:course.course.view')->whereNumber('version');

foreach ([
    'submit' => ['course.course.submit', 'submitted'],
    'approve' => ['course.course.approve', 'approved'],
    'reject' => ['course.course.approve', 'rejected'],
    'publish' => ['course.course.publish', 'published'],
    'unpublish' => ['course.course.publish', 'unpublished'],
    'archive' => ['course.course.archive', 'archived'],
    'restore' => ['course.course.archive', 'restored'],
] as $action => [$permission, $past]) {
    Route::post("/courses/{id}/{$action}", [CourseController::class, 'transition'])
        ->defaults('action', $action)
        ->middleware(["perm:{$permission}", "audit:course.course.{$past},Course,id"]);
}

Route::get('/courses/{courseId}/structure', [StructureController::class, 'show'])->middleware('perm:course.course.view');
Route::post('/courses/{courseId}/structure/apply', [StructureController::class, 'applyOutline'])
    ->middleware(['perm:course.module.create,course.unit.create,course.lesson.create', 'audit:course.outline.applied,Course,courseId']);
Route::post('/courses/{courseId}/modules', [StructureController::class, 'createModule'])->middleware(['perm:course.module.create', 'audit:course.module.created,CourseModule']);
Route::post('/courses/{courseId}/modules/reorder', [StructureController::class, 'reorderModules'])->middleware(['perm:course.module.update', 'audit:course.module.reordered,Course,courseId']);
Route::patch('/modules/{id}', [StructureController::class, 'updateModule'])->middleware(['perm:course.module.update', 'audit:course.module.updated,CourseModule,id']);
Route::delete('/modules/{id}', [StructureController::class, 'deleteModule'])->middleware(['perm:course.module.delete', 'audit:course.module.deleted,CourseModule,id']);
Route::post('/modules/{moduleId}/units', [StructureController::class, 'createUnit'])->middleware(['perm:course.unit.create', 'audit:course.unit.created,Unit']);
Route::post('/modules/{moduleId}/units/reorder', [StructureController::class, 'reorderUnits'])->middleware(['perm:course.unit.update', 'audit:course.unit.reordered,CourseModule,moduleId']);
Route::patch('/units/{id}', [StructureController::class, 'updateUnit'])->middleware(['perm:course.unit.update', 'audit:course.unit.updated,Unit,id']);
Route::delete('/units/{id}', [StructureController::class, 'deleteUnit'])->middleware(['perm:course.unit.delete', 'audit:course.unit.deleted,Unit,id']);
Route::post('/units/{unitId}/lessons', [StructureController::class, 'createLesson'])->middleware(['perm:course.lesson.create', 'audit:course.lesson.created,Lesson']);
Route::post('/units/{unitId}/lessons/reorder', [StructureController::class, 'reorderLessons'])->middleware(['perm:course.lesson.update', 'audit:course.lesson.reordered,Unit,unitId']);
Route::patch('/lessons/{id}', [StructureController::class, 'updateLesson'])->middleware(['perm:course.lesson.update', 'audit:course.lesson.updated,Lesson,id']);
Route::delete('/lessons/{id}', [StructureController::class, 'deleteLesson'])->middleware(['perm:course.lesson.delete', 'audit:course.lesson.deleted,Lesson,id']);
Route::get('/lessons/{id}/content', [StructureController::class, 'lessonContent'])->middleware('perm:course.course.view');
Route::put('/lessons/{id}/content', [StructureController::class, 'updateLessonContent'])->middleware(['perm:course.lesson.update', 'audit:course.lesson.content_updated,Lesson,id']);

// Phase 4c: duplicate, version diff and restore, course analytics.
Route::post('/courses/{id}/duplicate', [CourseController::class, 'duplicate'])->middleware(['perm:course.course.create', 'audit:course.course.duplicated,Course,id']);
Route::get('/courses/{id}/versions/{version}/diff/{against}', [CourseController::class, 'versionDiff'])->middleware('perm:course.course.view')->whereNumber(['version', 'against']);
Route::post('/courses/{id}/versions/{version}/restore', [CourseController::class, 'restoreVersion'])->middleware(['perm:course.course.update', 'audit:course.course.version_restored,Course,id'])->whereNumber('version');
Route::get('/courses/{courseId}/analytics', [CourseController::class, 'analytics'])->middleware('perm:learn.enrollment.view');
