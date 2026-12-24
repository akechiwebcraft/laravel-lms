<?php

use App\Http\Controllers\AssessmentController;
use App\Http\Controllers\AttemptController;
use App\Http\Controllers\EvaluationController;
use App\Http\Controllers\QuestionBankController;
use Illuminate\Support\Facades\Route;

// Assessments (phase 2b). Loaded inside the `authed` group of routes/api.php.

Route::get('/question-banks', [QuestionBankController::class, 'index'])->middleware('perm:assess.question.view');
Route::get('/question-banks/{id}', [QuestionBankController::class, 'show'])->middleware('perm:assess.question.view');
Route::post('/question-banks', [QuestionBankController::class, 'store'])->middleware(['perm:assess.question.create', 'audit:assess.bank.created,QuestionBank']);
Route::patch('/question-banks/{id}', [QuestionBankController::class, 'update'])->middleware(['perm:assess.question.update', 'audit:assess.bank.updated,QuestionBank,id']);
Route::delete('/question-banks/{id}', [QuestionBankController::class, 'destroy'])->middleware(['perm:assess.question.delete', 'audit:assess.bank.deleted,QuestionBank,id']);
Route::get('/question-banks/{bankId}/questions', [QuestionBankController::class, 'questions'])->middleware('perm:assess.question.view');
Route::post('/question-banks/{bankId}/questions', [QuestionBankController::class, 'storeQuestion'])->middleware(['perm:assess.question.create', 'audit:assess.question.created,Question']);
Route::get('/questions/{id}', [QuestionBankController::class, 'showQuestion'])->middleware('perm:assess.question.view');
Route::patch('/questions/{id}', [QuestionBankController::class, 'updateQuestion'])->middleware(['perm:assess.question.update', 'audit:assess.question.updated,Question,id']);
Route::delete('/questions/{id}', [QuestionBankController::class, 'destroyQuestion'])->middleware(['perm:assess.question.delete', 'audit:assess.question.deleted,Question,id']);

Route::get('/assessments', [AssessmentController::class, 'index'])->middleware('perm:assess.assessment.view');
Route::get('/assessments/{id}', [AssessmentController::class, 'show'])->middleware('perm:assess.assessment.view');
Route::post('/assessments', [AssessmentController::class, 'store'])->middleware(['perm:assess.assessment.create', 'audit:assess.assessment.created,Assessment']);
Route::patch('/assessments/{id}', [AssessmentController::class, 'update'])->middleware(['perm:assess.assessment.update', 'audit:assess.assessment.updated,Assessment,id']);
Route::delete('/assessments/{id}', [AssessmentController::class, 'destroy'])->middleware(['perm:assess.assessment.delete', 'audit:assess.assessment.deleted,Assessment,id']);
Route::post('/assessments/{id}/publish', [AssessmentController::class, 'publish'])->middleware(['perm:assess.assessment.publish', 'audit:assess.assessment.published,Assessment,id']);
Route::post('/assessments/{id}/close', [AssessmentController::class, 'close'])->middleware(['perm:assess.assessment.publish', 'audit:assess.assessment.closed,Assessment,id']);
Route::post('/assessments/{id}/sections', [AssessmentController::class, 'addSection'])->middleware(['perm:assess.assessment.update', 'audit:assess.section.created,AssessmentSection']);
Route::patch('/assessment-sections/{sectionId}', [AssessmentController::class, 'updateSection'])->middleware(['perm:assess.assessment.update', 'audit:assess.section.updated,AssessmentSection,sectionId']);
Route::delete('/assessment-sections/{sectionId}', [AssessmentController::class, 'removeSection'])->middleware(['perm:assess.assessment.update', 'audit:assess.section.deleted,AssessmentSection,sectionId']);
Route::post('/assessment-sections/{sectionId}/questions', [AssessmentController::class, 'addQuestion'])->middleware(['perm:assess.assessment.update', 'audit:assess.paper.question-added,AssessmentQuestion']);
Route::post('/assessment-sections/{sectionId}/questions/reorder', [AssessmentController::class, 'reorderQuestions'])->middleware(['perm:assess.assessment.update', 'audit:assess.paper.question-reordered,AssessmentSection,sectionId']);
Route::post('/assessment-sections/{sectionId}/fill', [AssessmentController::class, 'fill'])->middleware(['perm:assess.assessment.update', 'audit:assess.paper.filled,AssessmentSection,sectionId']);
Route::delete('/paper-questions/{linkId}', [AssessmentController::class, 'removeQuestion'])->middleware(['perm:assess.assessment.update', 'audit:assess.paper.question-removed,AssessmentQuestion,linkId']);
Route::put('/assessments/{id}/targets', [AssessmentController::class, 'setTargets'])->middleware(['perm:assess.assessment.update', 'audit:assess.assessment.targeted,Assessment,id']);

Route::get('/learn/assessments', [AttemptController::class, 'learnerIndex'])->middleware('perm:assess.attempt.own');
Route::post('/assessments/{id}/attempts', [AttemptController::class, 'start'])->middleware(['perm:assess.attempt.create', 'audit:assess.attempt.started,Attempt']);
Route::get('/attempts/{id}', [AttemptController::class, 'show'])->middleware('perm:assess.attempt.own');
Route::put('/attempts/{id}/answers', [AttemptController::class, 'save'])->middleware('perm:assess.attempt.own');
Route::post('/attempts/{id}/submit', [AttemptController::class, 'submit'])->middleware(['perm:assess.attempt.own', 'audit:assess.attempt.submitted,Attempt,id']);
Route::post('/attempts/{id}/events', [AttemptController::class, 'reportEvents'])->middleware('perm:assess.attempt.own');
Route::get('/attempts/{id}/integrity', [AttemptController::class, 'integrity'])->middleware('perm:assess.attempt.integrity');

Route::get('/assessments/{id}/evaluation-queue', [EvaluationController::class, 'queue'])->middleware('perm:assess.attempt.evaluate');
Route::get('/attempts/{id}/evaluation', [EvaluationController::class, 'forMarking'])->middleware('perm:assess.attempt.evaluate');
Route::get('/assessments/{id}/attempts', [EvaluationController::class, 'register'])->middleware('perm:assess.attempt.view');
Route::get('/attempts/{id}/review', [EvaluationController::class, 'review'])->middleware('perm:assess.attempt.view');
Route::post('/attempts/{id}/evaluate', [EvaluationController::class, 'grade'])->middleware(['perm:assess.attempt.evaluate', 'audit:assess.attempt.marked,Attempt,id']);
Route::get('/assessments/{id}/item-analysis', [EvaluationController::class, 'itemAnalysis'])->middleware('perm:assess.result.view');
Route::post('/assessments/{id}/questions/{questionId}/regrade', [EvaluationController::class, 'regrade'])->middleware(['perm:assess.result.regrade', 'audit:assess.result.regraded,Assessment,id']);
Route::post('/assessments/{id}/release-results', [EvaluationController::class, 'release'])->middleware(['perm:assess.result.release', 'audit:assess.result.released,Assessment,id']);
Route::get('/learn/attempts/{id}/result', [EvaluationController::class, 'ownResult'])->middleware('perm:assess.result.view');
Route::get('/learn/assessments/{id}/result', [EvaluationController::class, 'ownAssessmentResult'])->middleware('perm:assess.result.view');
