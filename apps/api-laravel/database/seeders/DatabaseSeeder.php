<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

/**
 * php artisan migrate --seed   (or: php artisan db:seed)
 *
 * Reference data first, in every environment. The demo institute only outside production.
 */
class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $this->command?->info('Seeding reference data…');
        $this->call(ReferenceDataSeeder::class);

        if (app()->environment('production')) {
            $this->command?->warn('APP_ENV=production — skipping demo data. Reference data only.');

            return;
        }

        $this->command?->info('Seeding demo data…');
        $this->call(DemoInstituteSeeder::class);
    }
}
