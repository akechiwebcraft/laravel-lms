<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// The NestJS worker's outbox relay: run `php artisan schedule:work` (or a Windows scheduled task
// calling `php artisan schedule:run` every minute) to send notification emails.
\Illuminate\Support\Facades\Schedule::command('akechi:deliver-notifications')->everyMinute()->withoutOverlapping();

// Phase 4c-1: background CSV exports and scheduled report e-mails (the NestJS worker's jobs).
\Illuminate\Support\Facades\Schedule::command('akechi:run-exports')->everyMinute()->withoutOverlapping();
\Illuminate\Support\Facades\Schedule::command('akechi:run-reports')->everyFiveMinutes()->withoutOverlapping();

// Phase 4c-2: outbound webhooks (the NestJS worker's relay).
\Illuminate\Support\Facades\Schedule::command('akechi:relay-webhooks')->everyMinute()->withoutOverlapping();
\Illuminate\Support\Facades\Schedule::command('akechi:run-imports')->everyMinute()->withoutOverlapping();
\Illuminate\Support\Facades\Schedule::command('akechi:risk-pass')->hourly()->withoutOverlapping();
