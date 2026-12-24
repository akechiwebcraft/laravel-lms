<?php

use App\Http\Controllers\PlacementController;
use Illuminate\Support\Facades\Route;

// Placements and interviews (phase 3). Loaded inside the `authed` group.

Route::get('/placement/drives', [PlacementController::class, 'drives'])->middleware('perm:placement.drive.view');
Route::post('/placement/drives', [PlacementController::class, 'storeDrive'])->middleware(['perm:placement.drive.manage', 'audit:placement.drive.created,PlacementDrive']);
Route::put('/placement/drives/{id}', [PlacementController::class, 'updateDrive'])->middleware(['perm:placement.drive.manage', 'audit:placement.drive.updated,PlacementDrive,id']);
Route::delete('/placement/drives/{id}', [PlacementController::class, 'destroyDrive'])->middleware(['perm:placement.drive.manage', 'audit:placement.drive.deleted,PlacementDrive,id']);

Route::get('/placement/jobs', [PlacementController::class, 'jobs'])->middleware('perm:placement.job.view');
Route::get('/placement/jobs/{id}', [PlacementController::class, 'job'])->middleware('perm:placement.job.view');
Route::post('/placement/jobs', [PlacementController::class, 'storeJob'])->middleware(['perm:placement.job.create', 'audit:placement.job.created,JobPost']);
Route::put('/placement/jobs/{id}', [PlacementController::class, 'updateJob'])->middleware(['perm:placement.job.update', 'audit:placement.job.updated,JobPost,id']);
Route::post('/placement/jobs/{id}/status', [PlacementController::class, 'setJobStatus'])->middleware(['perm:placement.job.update', 'audit:placement.job.status_changed,JobPost,id']);
Route::delete('/placement/jobs/{id}', [PlacementController::class, 'destroyJob'])->middleware(['perm:placement.job.delete', 'audit:placement.job.deleted,JobPost,id']);
Route::post('/placement/jobs/{id}/apply', [PlacementController::class, 'apply'])->middleware(['perm:placement.application.apply', 'audit:placement.application.created,JobApplication,id']);

Route::get('/placement/applications', [PlacementController::class, 'applications'])->middleware('perm:placement.application.own');
Route::post('/placement/applications/{id}/stage', [PlacementController::class, 'moveApplication'])->middleware(['perm:placement.application.update', 'audit:placement.application.moved,JobApplication,id']);
Route::get('/placement/funnel', [PlacementController::class, 'funnel'])->middleware('perm:placement.report.view');

Route::get('/interviews', [PlacementController::class, 'interviews'])->middleware('perm:interview.interview.view');
Route::get('/interviews/{id}', [PlacementController::class, 'interview'])->middleware('perm:interview.interview.view');
Route::post('/interviews', [PlacementController::class, 'schedule'])->middleware(['perm:interview.interview.schedule', 'audit:interview.interview.scheduled,Interview']);
Route::put('/interviews/{id}', [PlacementController::class, 'updateInterview'])->middleware(['perm:interview.interview.update', 'audit:interview.interview.updated,Interview,id']);
Route::post('/interviews/{id}/status', [PlacementController::class, 'setInterviewStatus'])->middleware(['perm:interview.interview.update', 'audit:interview.interview.status_changed,Interview,id']);
Route::delete('/interviews/{id}', [PlacementController::class, 'cancelInterview'])->middleware(['perm:interview.interview.update', 'audit:interview.interview.cancelled,Interview,id']);
Route::post('/interviews/{id}/scorecard', [PlacementController::class, 'submitScorecard'])->middleware(['perm:interview.scorecard.submit', 'audit:interview.scorecard.submitted,Interview,id']);
