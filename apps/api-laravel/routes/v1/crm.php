<?php

use App\Http\Controllers\CrmController;
use Illuminate\Support\Facades\Route;

// Admissions CRM (phase 3). Loaded inside the `authed` group; the public enquiry form is in routes/api.php.

Route::get('/crm/pipelines', [CrmController::class, 'pipelines'])->middleware('perm:crm.pipeline.view');
Route::get('/crm/pipelines/{id}/summary', [CrmController::class, 'summary'])->middleware('perm:crm.lead.view');
Route::post('/crm/pipelines', [CrmController::class, 'storePipeline'])->middleware(['perm:crm.pipeline.manage', 'audit:crm.pipeline.created,Pipeline']);
Route::put('/crm/pipelines/{id}', [CrmController::class, 'updatePipeline'])->middleware(['perm:crm.pipeline.manage', 'audit:crm.pipeline.updated,Pipeline,id']);

Route::get('/crm/leads', [CrmController::class, 'leads'])->middleware('perm:crm.lead.view');
Route::get('/crm/leads/export', [CrmController::class, 'export'])->middleware(['perm:crm.lead.export', 'audit:crm.lead.exported,Lead']);
Route::get('/crm/leads/{id}', [CrmController::class, 'showLead'])->middleware('perm:crm.lead.view');
Route::post('/crm/leads', [CrmController::class, 'storeLead'])->middleware(['perm:crm.lead.create', 'audit:crm.lead.created,Lead']);
Route::patch('/crm/leads/{id}', [CrmController::class, 'updateLead'])->middleware(['perm:crm.lead.update', 'audit:crm.lead.updated,Lead,id']);
Route::post('/crm/leads/{id}/move', [CrmController::class, 'move'])->middleware(['perm:crm.lead.update', 'audit:crm.lead.moved,Lead,id']);
Route::post('/crm/leads/{id}/assign', [CrmController::class, 'assign'])->middleware(['perm:crm.lead.assign', 'audit:crm.lead.assigned,Lead,id']);
Route::delete('/crm/leads/{id}', [CrmController::class, 'destroyLead'])->middleware(['perm:crm.lead.delete', 'audit:crm.lead.deleted,Lead,id']);
// The acting key (assign / update / delete) is checked inside, per the chosen action.
Route::post('/crm/leads/bulk', [CrmController::class, 'bulk'])->middleware(['perm:crm.lead.view', 'audit:crm.lead.bulk,Lead']);
Route::post('/crm/leads/merge', [CrmController::class, 'merge'])->middleware(['perm:crm.lead.merge', 'audit:crm.lead.merged,Lead']);
Route::post('/crm/leads/import', [CrmController::class, 'import'])->middleware(['perm:crm.lead.import', 'audit:crm.lead.imported,Lead']);
Route::post('/crm/leads/{id}/activities', [CrmController::class, 'logActivity'])->middleware(['perm:crm.activity.create', 'audit:crm.activity.logged,Lead,id']);

Route::get('/crm/tasks', [CrmController::class, 'tasks'])->middleware('perm:crm.task.view');
Route::post('/crm/leads/{id}/tasks', [CrmController::class, 'storeTask'])->middleware(['perm:crm.task.create', 'audit:crm.task.created,FollowUpTask,id']);
Route::patch('/crm/tasks/{id}', [CrmController::class, 'updateTask'])->middleware(['perm:crm.task.update', 'audit:crm.task.updated,FollowUpTask,id']);

Route::get('/crm/assignment-rules', [CrmController::class, 'rules'])->middleware('perm:crm.lead.assign');
Route::post('/crm/assignment-rules', [CrmController::class, 'storeRule'])->middleware(['perm:crm.lead.assign', 'audit:crm.rule.created,LeadAssignmentRule']);
Route::put('/crm/assignment-rules/{id}', [CrmController::class, 'updateRule'])->middleware(['perm:crm.lead.assign', 'audit:crm.rule.updated,LeadAssignmentRule,id']);
Route::delete('/crm/assignment-rules/{id}', [CrmController::class, 'destroyRule'])->middleware(['perm:crm.lead.assign', 'audit:crm.rule.deleted,LeadAssignmentRule,id']);

Route::get('/crm/applications', [CrmController::class, 'applications'])->middleware('perm:crm.application.view');
Route::get('/crm/applications/{id}', [CrmController::class, 'showApplication'])->middleware('perm:crm.application.view');
Route::post('/crm/applications', [CrmController::class, 'storeApplication'])->middleware(['perm:crm.application.create', 'audit:crm.application.created,Application']);
Route::post('/crm/applications/{id}/decision', [CrmController::class, 'decideApplication'])->middleware(['perm:crm.application.decide', 'audit:crm.application.decided,Application,id']);
Route::post('/crm/applications/{id}/convert', [CrmController::class, 'convert'])->middleware(['perm:crm.application.convert', 'audit:crm.application.converted,Application,id']);
Route::post('/crm/applications/{id}/documents', [CrmController::class, 'addDocument'])->middleware(['perm:crm.application.update', 'audit:crm.application.document.added,Application,id']);
Route::get('/crm/applications/{id}/documents/{documentId}/content', [CrmController::class, 'documentContent'])->middleware('perm:crm.application.view');
Route::delete('/crm/applications/{id}/documents/{documentId}', [CrmController::class, 'removeDocument'])->middleware(['perm:crm.application.update', 'audit:crm.application.document.removed,Application,id']);
