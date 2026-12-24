<?php

use App\Http\Controllers\BatchController;
use App\Http\Controllers\CertificateController;
use App\Http\Controllers\LearnController;
use App\Http\Controllers\LiveController;
use App\Http\Controllers\NoteQaController;
use Illuminate\Support\Facades\Route;

// Phase 4b: batches and timetable, invite codes, notes, Q&A, live classes and attendance, certificates.
// Loaded inside the `authed` group; certificate verification is public in routes/api.php.

Route::get('/courses/{courseId}/batches', [BatchController::class, 'index'])->middleware('perm:learn.batch.view');
Route::post('/courses/{courseId}/batches', [BatchController::class, 'store'])->middleware(['perm:learn.batch.create', 'audit:learn.batch.created,Batch']);
Route::patch('/batches/{id}', [BatchController::class, 'update'])->middleware(['perm:learn.batch.update', 'audit:learn.batch.updated,Batch,id']);
Route::delete('/batches/{id}', [BatchController::class, 'destroy'])->middleware(['perm:learn.batch.delete', 'audit:learn.batch.deleted,Batch,id']);
Route::post('/batches/{id}/members', [BatchController::class, 'assign'])->middleware(['perm:learn.batch.assign', 'audit:learn.batch.member_added,Batch,id']);
Route::delete('/batches/{id}/members/{enrollmentId}', [BatchController::class, 'unassign'])->middleware(['perm:learn.batch.assign', 'audit:learn.batch.member_removed,Batch,id']);
Route::post('/batches/{id}/transfer', [BatchController::class, 'transfer'])->middleware(['perm:learn.batch.assign', 'audit:learn.batch.member_transferred,Batch,id']);
Route::post('/batches/{id}/waitlist', [BatchController::class, 'waitlist'])->middleware(['perm:learn.batch.assign', 'audit:learn.batch.waitlisted,Batch,id']);
Route::delete('/batches/{id}/waitlist/{enrollmentId}', [BatchController::class, 'removeWaitlist'])->middleware(['perm:learn.batch.assign', 'audit:learn.batch.waitlist_removed,Batch,id']);
Route::post('/batches/{id}/waitlist/{enrollmentId}/promote', [BatchController::class, 'promote'])->middleware(['perm:learn.batch.assign', 'audit:learn.batch.waitlist_promoted,Batch,id']);
Route::post('/batches/{batchId}/timetable', [BatchController::class, 'storeEntry'])->middleware(['perm:learn.batch.update', 'audit:learn.timetable.created,Batch,batchId']);
Route::delete('/timetable/{id}', [BatchController::class, 'destroyEntry'])->middleware(['perm:learn.batch.update', 'audit:learn.timetable.deleted,TimetableEntry,id']);
Route::get('/learn/courses/{courseId}/timetable', [BatchController::class, 'learnerSchedule'])->middleware('perm:learn.course.access');

Route::get('/courses/{courseId}/invites', [LearnController::class, 'invites'])->middleware('perm:learn.invite.view');
Route::post('/courses/{courseId}/invites', [LearnController::class, 'createInvite'])->middleware(['perm:learn.invite.create', 'audit:learn.invite.created,InviteCode']);
Route::delete('/invites/{id}', [LearnController::class, 'revokeInvite'])->middleware(['perm:learn.invite.delete', 'audit:learn.invite.revoked,InviteCode,id']);
Route::post('/invites/redeem', [LearnController::class, 'redeemInvite'])->middleware(['perm:learn.enrollment.self', 'audit:learn.enrollment.self,Enrollment']);

Route::get('/learn/lessons/{lessonId}/notes', [NoteQaController::class, 'notes'])->middleware('perm:learn.note.view');
Route::get('/learn/courses/{courseId}/notes/export', [NoteQaController::class, 'exportNotes'])->middleware('perm:learn.note.view');
Route::post('/learn/lessons/{lessonId}/notes', [NoteQaController::class, 'storeNote'])->middleware(['perm:learn.note.create', 'audit:learn.note.created,LessonNote']);
Route::patch('/learn/notes/{id}', [NoteQaController::class, 'updateNote'])->middleware(['perm:learn.note.update', 'audit:learn.note.updated,LessonNote,id']);
Route::delete('/learn/notes/{id}', [NoteQaController::class, 'destroyNote'])->middleware(['perm:learn.note.delete', 'audit:learn.note.deleted,LessonNote,id']);

Route::get('/learn/lessons/{lessonId}/questions', [NoteQaController::class, 'thread'])->middleware('perm:learn.qa.view');
Route::get('/learn/qa/questions', [NoteQaController::class, 'inbox'])->middleware('perm:learn.qa.moderate');
Route::post('/learn/lessons/{lessonId}/questions', [NoteQaController::class, 'ask'])->middleware(['perm:learn.qa.ask', 'audit:learn.qa.asked,LessonQuestion']);
Route::post('/learn/questions/{id}/answers', [NoteQaController::class, 'answer'])->middleware(['perm:learn.qa.answer', 'audit:learn.qa.answered,LessonQuestion,id']);
Route::post('/learn/questions/{id}/resolve', [NoteQaController::class, 'resolve'])->middleware(['perm:learn.qa.ask|learn.qa.moderate', 'audit:learn.qa.resolved,LessonQuestion,id']);
Route::delete('/learn/questions/{id}', [NoteQaController::class, 'destroyQuestion'])->middleware(['perm:learn.qa.ask|learn.qa.moderate', 'audit:learn.qa.question.deleted,LessonQuestion,id']);
Route::delete('/learn/answers/{id}', [NoteQaController::class, 'destroyAnswer'])->middleware(['perm:learn.qa.answer|learn.qa.moderate', 'audit:learn.qa.answer.deleted,LessonAnswer,id']);

Route::get('/live/sessions', [LiveController::class, 'index'])->middleware('perm:live.session.view');
Route::get('/live/sessions/{id}', [LiveController::class, 'show'])->middleware('perm:live.session.view');
Route::post('/live/sessions', [LiveController::class, 'store'])->middleware(['perm:live.session.create', 'audit:live.session.created,LiveSession']);
Route::patch('/live/sessions/{id}', [LiveController::class, 'update'])->middleware(['perm:live.session.update', 'audit:live.session.updated,LiveSession,id']);
Route::post('/live/sessions/{id}/cancel', [LiveController::class, 'cancel'])->middleware(['perm:live.session.update', 'audit:live.session.cancelled,LiveSession,id']);
Route::post('/live/sessions/{id}/cancel-series', [LiveController::class, 'cancelSeries'])->middleware(['perm:live.session.update', 'audit:live.session.series_cancelled,LiveSession,id']);
Route::delete('/live/sessions/{id}', [LiveController::class, 'destroy'])->middleware(['perm:live.session.delete', 'audit:live.session.deleted,LiveSession,id']);
Route::get('/live/sessions/{id}/attendance', [LiveController::class, 'sheet'])->middleware('perm:live.attendance.view');
Route::post('/live/sessions/{id}/attendance', [LiveController::class, 'mark'])->middleware(['perm:live.attendance.update', 'audit:live.attendance.marked,LiveSession,id']);
Route::put('/live/sessions/{id}/check-in-code', [LiveController::class, 'setCheckInCode'])->middleware(['perm:live.attendance.update', 'audit:live.attendance.code_set,LiveSession,id']);
Route::post('/live/sessions/{id}/check-in', [LiveController::class, 'checkIn'])->middleware(['perm:live.session.join', 'audit:live.attendance.self_checked_in,LiveSession,id']);
Route::post('/live/sessions/{id}/regularizations', [LiveController::class, 'requestRegularization'])->middleware(['perm:live.regularization.request', 'audit:live.regularization.requested,LiveSession,id']);
Route::post('/live/sessions/{id}/join', [LiveController::class, 'join'])->middleware(['perm:live.session.join', 'audit:live.session.joined,LiveSession,id']);
Route::get('/courses/{courseId}/attendance', [LiveController::class, 'register'])->middleware('perm:live.attendance.view');
Route::put('/courses/{courseId}/attendance/rule', [LiveController::class, 'setRule'])->middleware(['perm:live.attendance.manage', 'audit:live.attendance.rule_set,Course,courseId']);
Route::delete('/courses/{courseId}/attendance/rule', [LiveController::class, 'clearRule'])->middleware(['perm:live.attendance.manage', 'audit:live.attendance.rule_cleared,Course,courseId']);
Route::get('/live/regularizations', [LiveController::class, 'regularizations'])->middleware('perm:live.attendance.view');
Route::post('/live/regularizations/{id}/decide', [LiveController::class, 'decide'])->middleware(['perm:live.regularization.decide', 'audit:live.regularization.decided,AttendanceRegularization,id']);
Route::get('/learn/regularizations', [LiveController::class, 'myRegularizations'])->middleware('perm:live.regularization.request');
Route::get('/learn/live', [LiveController::class, 'learnerList'])->middleware('perm:live.session.join');

Route::get('/certificate-templates', [CertificateController::class, 'templates'])->middleware('perm:cert.template.view');
Route::post('/certificate-templates', [CertificateController::class, 'storeTemplate'])->middleware(['perm:cert.template.manage', 'audit:cert.template.created,CertificateTemplate']);
Route::patch('/certificate-templates/{id}', [CertificateController::class, 'updateTemplate'])->middleware(['perm:cert.template.manage', 'audit:cert.template.updated,CertificateTemplate,id']);
Route::delete('/certificate-templates/{id}', [CertificateController::class, 'destroyTemplate'])->middleware(['perm:cert.template.manage', 'audit:cert.template.deleted,CertificateTemplate,id']);
Route::get('/certificates', [CertificateController::class, 'index'])->middleware('perm:cert.certificate.view');
Route::post('/certificates', [CertificateController::class, 'issue'])->middleware(['perm:cert.certificate.issue', 'audit:cert.certificate.issued,Certificate']);
Route::post('/certificates/{id}/revoke', [CertificateController::class, 'revoke'])->middleware(['perm:cert.certificate.revoke', 'audit:cert.certificate.revoked,Certificate,id']);
Route::get('/learn/certificates', [CertificateController::class, 'mine'])->middleware('perm:cert.certificate.own');
