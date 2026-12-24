<?php

use App\Http\Controllers\AssignmentController;
use Illuminate\Support\Facades\Route;

// Assignments (phase 2). Loaded inside the `authed` group of routes/api.php.

Route::get('/assignments', [AssignmentController::class, 'index'])->middleware('perm:assign.assignment.view');
Route::get('/assignments/{id}', [AssignmentController::class, 'show'])->middleware('perm:assign.assignment.view');
Route::post('/assignments', [AssignmentController::class, 'store'])->middleware(['perm:assign.assignment.create', 'audit:assign.assignment.created,Assignment']);
Route::patch('/assignments/{id}', [AssignmentController::class, 'update'])->middleware(['perm:assign.assignment.update', 'audit:assign.assignment.updated,Assignment,id']);
Route::delete('/assignments/{id}', [AssignmentController::class, 'destroy'])->middleware(['perm:assign.assignment.delete', 'audit:assign.assignment.deleted,Assignment,id']);
Route::post('/assignments/{id}/publish', [AssignmentController::class, 'publish'])->middleware(['perm:assign.assignment.publish', 'audit:assign.assignment.published,Assignment,id']);
Route::post('/assignments/{id}/close', [AssignmentController::class, 'close'])->middleware(['perm:assign.assignment.publish', 'audit:assign.assignment.closed,Assignment,id']);
Route::put('/assignments/{id}/rubric', [AssignmentController::class, 'setRubric'])->middleware(['perm:assign.assignment.update', 'audit:assign.rubric.set,Assignment,id']);
Route::get('/assignments/{id}/submissions', [AssignmentController::class, 'submissions'])->middleware('perm:assign.submission.view');
Route::get('/submissions/{id}/files/{fileId}/content', [AssignmentController::class, 'submissionFile'])->middleware('perm:assign.submission.view');
Route::post('/submissions/{id}/grade', [AssignmentController::class, 'grade'])->middleware(['perm:assign.submission.grade', 'audit:assign.submission.graded,Submission,id']);

Route::get('/learn/assignments', [AssignmentController::class, 'learnerIndex'])->middleware('perm:assign.submission.create');
Route::post('/assignments/{id}/submissions', [AssignmentController::class, 'submit'])->middleware(['perm:assign.submission.create', 'audit:assign.submission.created,Submission']);
Route::post('/learn/assignments/{id}/files', [AssignmentController::class, 'uploadFile'])->middleware(['perm:assign.submission.create', 'audit:assign.submission.file.uploaded,Submission']);
Route::get('/learn/files/{fileId}/content', [AssignmentController::class, 'myFile'])->middleware('perm:assign.submission.create');
Route::delete('/learn/files/{fileId}', [AssignmentController::class, 'removeMyFile'])->middleware(['perm:assign.submission.create', 'audit:assign.submission.file.removed,Attachment,fileId']);
