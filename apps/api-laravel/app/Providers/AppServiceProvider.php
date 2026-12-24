<?php

namespace App\Providers;

use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $connection = \Illuminate\Support\Facades\DB::connection();
        if ($connection->getDriverName() === 'mariadb') {
            $connection->setQueryGrammar(new \App\Database\MariaDbGrammar($connection));
        }

        // Every id in a path is a UUID; anything else is a 404 before a query runs.
        foreach (['id', 'courseId', 'moduleId', 'unitId', 'lessonId', 'userId', 'roleId', 'sessionId', 'entityId', 'enrollmentId', 'assignmentId', 'submissionId', 'assessmentId', 'attemptId', 'bankId', 'questionId', 'batchId', 'noteId', 'fileId', 'mediaId', 'captionId', 'sectionId', 'linkId', 'scaleId', 'discountId', 'documentId', 'domainId', 'branchId', 'overrideId', 'delegationId', 'learnerId'] as $param) {
            \Illuminate\Support\Facades\Route::pattern($param, '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}');
        }
    }
}
