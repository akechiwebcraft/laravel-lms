<?php

use App\Http\Controllers\CmsController;
use App\Http\Controllers\ComplianceController;
use App\Http\Controllers\PlatformController;
use Illuminate\Support\Facades\Route;

// Phase 4c-2: the public-website CMS, compliance and platform admin. Loaded inside the `authed`
// group of routes/api.php; the public site and status probe are in the `public` group there.

Route::prefix('cms')->group(function () {
    Route::get('/site', [CmsController::class, 'settings'])->middleware('perm:cms.site.view');
    Route::put('/site', [CmsController::class, 'saveSettings'])->middleware(['perm:cms.site.manage', 'audit:cms.site.updated,SiteSettings']);
    Route::get('/pages', [CmsController::class, 'pages'])->middleware('perm:cms.page.view');
    Route::get('/pages/{id}', [CmsController::class, 'page'])->middleware('perm:cms.page.view');
    Route::post('/pages', [CmsController::class, 'storePage'])->middleware(['perm:cms.page.create', 'audit:cms.page.created,SitePage']);
    Route::put('/pages/{id}', [CmsController::class, 'updatePage'])->middleware(['perm:cms.page.update', 'audit:cms.page.updated,SitePage,id']);
    Route::post('/pages/{id}/publish', [CmsController::class, 'publishPage'])->middleware(['perm:cms.page.publish', 'audit:cms.page.published,SitePage,id']);
    Route::delete('/pages/{id}', [CmsController::class, 'destroyPage'])->middleware(['perm:cms.page.delete', 'audit:cms.page.deleted,SitePage,id']);
    Route::get('/posts', [CmsController::class, 'posts'])->middleware('perm:cms.post.view');
    Route::get('/posts/{id}', [CmsController::class, 'post'])->middleware('perm:cms.post.view');
    Route::post('/posts', [CmsController::class, 'storePost'])->middleware(['perm:cms.post.create', 'audit:cms.post.created,SitePost']);
    Route::put('/posts/{id}', [CmsController::class, 'updatePost'])->middleware(['perm:cms.post.update', 'audit:cms.post.updated,SitePost,id']);
    Route::post('/posts/{id}/publish', [CmsController::class, 'publishPost'])->middleware(['perm:cms.post.publish', 'audit:cms.post.published,SitePost,id']);
    Route::delete('/posts/{id}', [CmsController::class, 'destroyPost'])->middleware(['perm:cms.post.delete', 'audit:cms.post.deleted,SitePost,id']);
    Route::get('/gallery', [CmsController::class, 'gallery'])->middleware('perm:cms.site.view');
    Route::post('/gallery', [CmsController::class, 'addImage'])->middleware(['perm:cms.site.manage', 'audit:cms.gallery.image.added,Attachment']);
    Route::put('/gallery/{id}', [CmsController::class, 'setImageCaption'])->middleware(['perm:cms.site.manage', 'audit:cms.gallery.image.updated,Attachment,id']);
    Route::delete('/gallery/{id}', [CmsController::class, 'removeImage'])->middleware(['perm:cms.site.manage', 'audit:cms.gallery.image.removed,Attachment,id']);
});

Route::prefix('compliance')->group(function () {
    Route::get('/evidence', [ComplianceController::class, 'evidence'])->middleware('perm:audit.compliance.view');
    Route::get('/retention', [ComplianceController::class, 'policies'])->middleware('perm:audit.compliance.view');
    Route::post('/retention', [ComplianceController::class, 'upsertPolicy'])->middleware(['perm:audit.compliance.manage', 'audit:audit.retention.configured,DataRetentionPolicy']);
    Route::post('/retention/apply', [ComplianceController::class, 'applyRetention'])->middleware(['perm:audit.compliance.manage', 'audit:audit.retention.applied,DataRetentionPolicy']);
    Route::delete('/retention/{subject}', [ComplianceController::class, 'deletePolicy'])->middleware(['perm:audit.compliance.manage', 'audit:audit.retention.removed,DataRetentionPolicy']);
    Route::get('/holds', [ComplianceController::class, 'holds'])->middleware('perm:audit.compliance.view');
    Route::post('/holds', [ComplianceController::class, 'placeHold'])->middleware(['perm:audit.compliance.manage', 'audit:audit.hold.placed,LegalHold']);
    Route::post('/holds/{id}/release', [ComplianceController::class, 'releaseHold'])->middleware(['perm:audit.compliance.manage', 'audit:audit.hold.released,LegalHold,id']);
    Route::get('/dsr', [ComplianceController::class, 'requests'])->middleware('perm:audit.compliance.view');
    Route::post('/dsr', [ComplianceController::class, 'createRequest'])->middleware(['perm:audit.compliance.manage', 'audit:audit.dsr.raised,DsrRequest']);
    Route::post('/dsr/{id}/decide', [ComplianceController::class, 'decide'])->middleware(['perm:audit.compliance.manage', 'audit:audit.dsr.decided,DsrRequest,id']);
    Route::get('/dsr/{id}/export', [ComplianceController::class, 'export'])->middleware(['perm:audit.compliance.manage', 'audit:audit.dsr.exported,DsrRequest,id']);
    Route::post('/dsr/{id}/erase', [ComplianceController::class, 'erase'])->middleware(['perm:audit.compliance.manage', 'audit:audit.dsr.erased,DsrRequest,id']);
});

Route::prefix('platform')->group(function () {
    Route::get('/custom-fields', [PlatformController::class, 'fields'])->middleware('perm:platform.fields.view');
    Route::post('/custom-fields', [PlatformController::class, 'createField'])->middleware(['perm:platform.fields.manage', 'audit:platform.field.created,CustomFieldDefinition']);
    Route::put('/custom-fields/{id}', [PlatformController::class, 'updateField'])->middleware(['perm:platform.fields.manage', 'audit:platform.field.updated,CustomFieldDefinition,id']);
    Route::get('/flags', [PlatformController::class, 'flags'])->middleware('perm:platform.flag.view');
    Route::put('/flags/{key}', [PlatformController::class, 'setFlag'])->middleware(['perm:platform.flag.update', 'audit:platform.flag.overridden,FeatureFlagOverride']);
    Route::get('/api-keys', [PlatformController::class, 'apiKeys'])->middleware('perm:platform.apikey.view');
    Route::post('/api-keys', [PlatformController::class, 'createApiKey'])->middleware(['perm:platform.apikey.create', 'audit:platform.apikey.created,ApiKey']);
    Route::delete('/api-keys/{id}', [PlatformController::class, 'revokeApiKey'])->middleware(['perm:platform.apikey.delete', 'audit:platform.apikey.revoked,ApiKey,id']);
    Route::get('/webhooks', [PlatformController::class, 'endpoints'])->middleware('perm:platform.webhook.view');
    Route::post('/webhooks', [PlatformController::class, 'createEndpoint'])->middleware(['perm:platform.webhook.create', 'audit:platform.webhook.created,WebhookEndpoint']);
    Route::put('/webhooks/{id}', [PlatformController::class, 'updateEndpoint'])->middleware(['perm:platform.webhook.update', 'audit:platform.webhook.updated,WebhookEndpoint,id']);
    Route::delete('/webhooks/{id}', [PlatformController::class, 'deleteEndpoint'])->middleware(['perm:platform.webhook.delete', 'audit:platform.webhook.deleted,WebhookEndpoint,id']);
    Route::get('/webhook-deliveries', [PlatformController::class, 'deliveries'])->middleware('perm:platform.webhook.view');
    Route::post('/webhook-deliveries/{id}/retry', [PlatformController::class, 'retryDelivery'])->middleware(['perm:platform.webhook.retry', 'audit:platform.webhook.retried,WebhookDelivery,id']);
    Route::get('/jobs', [PlatformController::class, 'jobs'])->middleware('perm:platform.job.view');
});

// Insight, practice, marketplace and AI drafting.
Route::get('/risk', [\App\Http\Controllers\InsightController::class, 'risks'])->middleware('perm:analytics.risk.view');
Route::post('/risk/{id}/interventions', [\App\Http\Controllers\InsightController::class, 'intervene'])->middleware(['perm:analytics.risk.intervene', 'audit:analytics.risk.intervened,LearnerRisk,id']);
Route::get('/learn/path', [\App\Http\Controllers\InsightController::class, 'path'])->middleware('perm:learn.path.own');
Route::get('/practice/interviews', [\App\Http\Controllers\InsightController::class, 'interviews'])->middleware('perm:ai.interview.practice');
Route::get('/practice/interviews/{id}', [\App\Http\Controllers\InsightController::class, 'interview'])->middleware('perm:ai.interview.practice');
Route::post('/practice/interviews', [\App\Http\Controllers\InsightController::class, 'startInterview'])->middleware(['perm:ai.interview.practice', 'audit:ai.interview.started,MockInterview']);
Route::post('/practice/interviews/{id}/answers', [\App\Http\Controllers\InsightController::class, 'answerInterview'])->middleware(['perm:ai.interview.practice', 'audit:ai.interview.answered,MockInterview,id']);

Route::prefix('marketplace')->group(function () {
    Route::get('/listings', [\App\Http\Controllers\MarketplaceController::class, 'listings'])->middleware('perm:marketplace.listing.view');
    Route::post('/listings', [\App\Http\Controllers\MarketplaceController::class, 'publish'])->middleware(['perm:marketplace.listing.publish', 'audit:marketplace.listing.published,MarketplaceListing']);
    Route::delete('/listings/{id}', [\App\Http\Controllers\MarketplaceController::class, 'withdraw'])->middleware(['perm:marketplace.listing.publish', 'audit:marketplace.listing.withdrawn,MarketplaceListing,id']);
    Route::get('/imports', [\App\Http\Controllers\MarketplaceController::class, 'imports'])->middleware('perm:marketplace.listing.import');
    Route::post('/listings/{id}/import', [\App\Http\Controllers\MarketplaceController::class, 'requestImport'])->middleware(['perm:marketplace.listing.import', 'audit:marketplace.course.imported,MarketplaceImport,id']);
});

Route::prefix('ai')->group(function () {
    Route::get('/status', [\App\Http\Controllers\AiController::class, 'status'])->middleware('perm:self');
    Route::get('/usage', [\App\Http\Controllers\AiController::class, 'usage'])->middleware('perm:ai.usage.view');
    Route::post('/generate/course-outline', [\App\Http\Controllers\AiController::class, 'courseOutline'])->middleware(['perm:ai.generate.course', 'audit:ai.course_outline.generated,AiGeneration']);
    Route::post('/generate/lesson-content', [\App\Http\Controllers\AiController::class, 'lessonContent'])->middleware(['perm:ai.generate.content', 'audit:ai.lesson_content.generated,AiGeneration']);
    Route::post('/generate/questions', [\App\Http\Controllers\AiController::class, 'questions'])->middleware(['perm:ai.generate.question', 'audit:ai.questions.generated,AiGeneration']);
});
