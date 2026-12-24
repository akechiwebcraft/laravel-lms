<?php

use App\Http\Controllers\GradebookController;
use Illuminate\Support\Facades\Route;

// Gradebook and grade scales (phase 3). Loaded inside the `authed` group of routes/api.php.

Route::get('/courses/{courseId}/gradebook', [GradebookController::class, 'forCourse'])->middleware('perm:grade.grade.view');
Route::post('/courses/{courseId}/gradebook/overrides', [GradebookController::class, 'setOverride'])->middleware(['perm:grade.grade.update', 'audit:grade.override.set,Course,courseId']);
Route::put('/courses/{courseId}/gradebook/scheme', [GradebookController::class, 'setScheme'])->middleware(['perm:grade.grade.update', 'audit:grade.scheme.set,Course,courseId']);
Route::put('/courses/{courseId}/gradebook/scale', [GradebookController::class, 'setCourseScale'])->middleware(['perm:grade.grade.update', 'audit:grade.scale.assign,Course,courseId']);
Route::get('/grade-scales', [GradebookController::class, 'scales'])->middleware('perm:grade.grade.view');
Route::post('/grade-scales', [GradebookController::class, 'storeScale'])->middleware(['perm:grade.grade.manage', 'audit:grade.scale.create,GradeScale']);
Route::put('/grade-scales/{scaleId}', [GradebookController::class, 'updateScale'])->middleware(['perm:grade.grade.manage', 'audit:grade.scale.update,GradeScale,scaleId']);
Route::delete('/grade-scales/{scaleId}', [GradebookController::class, 'destroyScale'])->middleware(['perm:grade.grade.manage', 'audit:grade.scale.delete,GradeScale,scaleId']);
Route::get('/learn/grades', [GradebookController::class, 'mine'])->middleware('perm:grade.grade.own');
Route::get('/learn/courses/{courseId}/grades', [GradebookController::class, 'mineForCourse'])->middleware('perm:grade.grade.own');
