<?php

use App\Http\Controllers\LearnController;
use App\Http\Controllers\MediaController;
use Illuminate\Support\Facades\Route;

// Learning and lesson media (phase 2). Loaded inside the `authed` group of routes/api.php.

Route::get('/catalog', [LearnController::class, 'catalog'])->middleware('perm:course.catalog.view');
Route::get('/catalog/{courseId}', [LearnController::class, 'catalogShow'])->middleware('perm:course.catalog.view');
Route::post('/catalog/{courseId}/enrol', [LearnController::class, 'selfEnrol'])->middleware(['perm:learn.enrollment.self', 'audit:learn.enrollment.self,Enrollment,courseId']);

Route::get('/courses/{courseId}/enrollments', [LearnController::class, 'courseEnrollments'])->middleware('perm:learn.enrollment.view');
Route::post('/courses/{courseId}/enrollments', [LearnController::class, 'enrolByEmail'])->middleware(['perm:learn.enrollment.create', 'audit:learn.enrollment.created,Enrollment']);
Route::post('/courses/{courseId}/enrollments/bulk', [LearnController::class, 'bulkEnrol'])->middleware(['perm:learn.enrollment.create', 'audit:learn.enrollment.bulk,Course,courseId']);
Route::delete('/enrollments/{id}', [LearnController::class, 'removeEnrollment'])->middleware(['perm:learn.enrollment.delete', 'audit:learn.enrollment.removed,Enrollment,id']);
Route::get('/me/enrollments', [LearnController::class, 'myEnrollments'])->middleware('perm:learn.course.access');

Route::get('/learn/courses/{courseId}', [LearnController::class, 'learnerCourse'])->middleware('perm:learn.course.access');
Route::get('/learn/lessons/{lessonId}/content', [LearnController::class, 'learnerLessonContent'])->middleware('perm:learn.lesson.access');
Route::put('/learn/lessons/{lessonId}/progress', [LearnController::class, 'setProgress'])->middleware(['perm:learn.progress.write', 'audit:learn.lesson.progress,Lesson,lessonId']);
Route::post('/learn/progress/sync', [LearnController::class, 'syncProgress'])->middleware(['perm:learn.progress.write', 'audit:learn.progress.synced,Enrollment']);

Route::get('/learn/lessons/{lessonId}/media', [MediaController::class, 'learnerIndex'])->middleware('perm:content.media.play');
Route::get('/learn/media/{mediaId}/captions', [MediaController::class, 'learnerCaptions'])->middleware('perm:content.media.play');
Route::get('/learn/media/{mediaId}/chapters', [MediaController::class, 'learnerChapters'])->middleware('perm:content.media.play');
Route::get('/learn/media/{mediaId}/position', [MediaController::class, 'getPosition'])->middleware('perm:content.media.play');
Route::put('/learn/media/{mediaId}/position', [MediaController::class, 'savePosition'])->middleware('perm:learn.progress.write');
Route::get('/learn/media/{mediaId}/playback-url', [MediaController::class, 'learnerPlaybackUrl'])->middleware('perm:content.media.play');
Route::get('/learn/media/{mediaId}/content', [MediaController::class, 'learnerContent'])->middleware('perm:content.media.play');
Route::get('/learn/captions/{captionId}/content', [MediaController::class, 'captionContent'])->middleware('perm:content.media.play');

Route::get('/lessons/{lessonId}/media', [MediaController::class, 'index'])->middleware('perm:content.media.view');
Route::post('/lessons/{lessonId}/media', [MediaController::class, 'upload'])->middleware(['perm:content.media.upload', 'audit:content.media.uploaded,MediaAsset']);
Route::post('/lessons/{lessonId}/media/external', [MediaController::class, 'external'])->middleware(['perm:content.media.upload', 'audit:content.media.linked,MediaAsset']);
Route::get('/media/{id}/playback-url', [MediaController::class, 'playbackUrl'])->middleware('perm:content.media.view');
Route::get('/media/{id}/content', [MediaController::class, 'content'])->middleware('perm:content.media.view');
Route::patch('/media/{id}', [MediaController::class, 'rename'])->middleware(['perm:content.media.update', 'audit:content.media.updated,MediaAsset,id']);
Route::delete('/media/{id}', [MediaController::class, 'destroy'])->middleware(['perm:content.media.delete', 'audit:content.media.deleted,MediaAsset,id']);
Route::get('/media/{mediaId}/captions', [MediaController::class, 'captions'])->middleware('perm:content.media.view');
Route::get('/media/{mediaId}/chapters', [MediaController::class, 'chapters'])->middleware('perm:content.media.view');

// Phase 4c: caption and chapter authoring.
Route::post('/media/{mediaId}/captions', [MediaController::class, 'uploadCaption'])->middleware(['perm:content.caption.update', 'audit:content.caption.uploaded,MediaCaption']);
Route::get('/captions/{id}/content', [MediaController::class, 'staffCaptionContent'])->middleware('perm:content.media.view');
Route::delete('/captions/{id}', [MediaController::class, 'destroyCaption'])->middleware(['perm:content.caption.update', 'audit:content.caption.deleted,MediaCaption,id']);
Route::post('/media/{mediaId}/chapters', [MediaController::class, 'storeChapter'])->middleware(['perm:content.chapter.update', 'audit:content.chapter.created,MediaChapter']);
Route::delete('/chapters/{id}', [MediaController::class, 'destroyChapter'])->middleware(['perm:content.chapter.update', 'audit:content.chapter.deleted,MediaChapter,id']);
