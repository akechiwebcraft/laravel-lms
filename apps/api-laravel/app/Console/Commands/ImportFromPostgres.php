<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Copies the phase-1 tables from the old PostgreSQL database (the NestJS API's) into MariaDB,
 * keeping every id and password hash, so existing people sign in with their current password.
 *
 * Safe to run again: rows are upserted by primary key. Sessions are not copied — everyone
 * simply signs in once more.
 *
 *   php artisan akechi:import-postgres
 *   php artisan akechi:import-postgres --only=invoices --only=payments
 */
class ImportFromPostgres extends Command
{
    protected $signature = 'akechi:import-postgres {--only=* : Import just these tables (rows already in MariaDB are upserted)}';

    protected $description = 'Import institutes, people, roles, permissions and the audit log from the old PostgreSQL database';

    /** Parent tables before children; [table, primary key columns] (null = read it from MariaDB). */
    private const TABLES = [
        ['plans', ['key']],
        ['tenants', ['id']],
        ['tenant_domains', ['id']],
        ['users', ['id']],
        ['credentials', ['user_id']],
        ['user_tenant_memberships', ['id']],
        ['permissions', ['key']],
        ['roles', ['id']],
        ['role_permissions', ['role_id', 'permission_key']],
        ['user_roles', ['id']],
        ['user_permission_overrides', ['id']],
        ['permission_versions', ['tenant_id', 'user_id']],
        ['audit_logs', ['id']],
        // Phase 2
        ['branches', null],
        ['categories', null],
        ['courses', null],
        ['course_modules', null],
        ['units', null],
        ['lessons', null],
        ['course_versions', null],
        ['media_assets', null],
        ['media_captions', null],
        ['media_chapters', null],
        ['media_playback', null],
        ['batches', null],
        ['batch_members', null],
        ['batch_waitlist_entries', null],
        ['enrollments', null],
        ['invite_codes', null],
        ['lesson_progress', null],
        ['lesson_notes', null],
        ['lesson_questions', null],
        ['lesson_answers', null],
        ['timetable_entries', null],
        ['assignments', null],
        ['rubric_criteria', null],
        ['rubric_levels', null],
        ['submissions', null],
        ['attachments', null],
        ['submission_criterion_marks', null],
        ['question_banks', null],
        ['questions', null],
        ['question_options', null],
        ['assessments', null],
        ['assessment_sections', null],
        ['assessment_questions', null],
        ['assessment_targets', null],
        ['attempts', null],
        ['attempt_questions', null],
        ['attempt_options', null],
        ['attempt_events', null],
        // Phase 3
        ['grade_scales', null],
        ['grade_scale_bands', null],
        ['grade_categories', null],
        ['grade_category_items', null],
        ['grade_overrides', null],
        ['fee_plans', null],
        ['tax_rates', null],
        ['coupons', null],
        ['scholarships', null],
        ['invoices', null],
        ['invoice_lines', null],
        ['invoice_discounts', null],
        ['payments', null],
        ['credit_notes', null],
        ['pipelines', null],
        ['pipeline_stages', null],
        ['lead_assignment_rules', null],
        ['leads', null],
        ['lead_activities', null],
        ['follow_up_tasks', null],
        ['lead_merges', null],
        ['applications', null],
        ['placement_drives', null],
        ['job_posts', null],
        ['job_applications', null],
        ['interviews', null],
        ['interview_scorecards', null],
        ['scorecard_ratings', null],
        ['staff_profiles', null],
        ['leave_types', null],
        ['leave_balances', null],
        ['leave_requests', null],
        ['staff_attendance', null],
        ['holidays', null],
        ['hr_settings', null],
        // phase 4a
        ['tenant_branding', null],
        ['invitations', null],
        ['password_resets', null],
        ['permission_delegations', null],
        ['notifications', null],
        ['notification_preferences', null],
        ['notification_digests', null],
        ['notification_deliveries', null],
        // phase 4b
        ['live_sessions', null],
        ['attendance_records', null],
        ['attendance_rules', null],
        ['attendance_regularizations', null],
        ['certificate_templates', null],
        ['certificates', null],
        // phase 4c-1
        ['guardian_links', null],
        ['saved_views', null],
        ['export_jobs', null],
        ['report_definitions', null],
        ['report_runs', null],
        ['saved_searches', null],
        // phase 4c-2
        ['user_identities', null],
        ['oauth_handoffs', null],
        ['mfa_secrets', null],
        ['mfa_recovery_codes', null],
        ['data_retention_policies', null],
        ['legal_holds', null],
        ['dsr_requests', null],
        ['ai_generations', null],
        ['ai_usage', null],
        ['site_settings', null],
        ['site_pages', null],
        ['site_posts', null],
        ['feature_flags', null],
        ['feature_flag_overrides', null],
        ['api_keys', null],
        ['webhook_endpoints', null],
        ['webhook_deliveries', null],
        ['learner_risks', null],
        ['risk_interventions', null],
        ['mock_interviews', null],
        ['custom_field_definitions', null],
        ['approval_rules', null],
        ['approval_steps', null],
        ['approval_requests', null],
        ['approval_actions', null],
        ['marketplace_listings', null],
        ['marketplace_imports', null],
    ];

    public function handle(): int
    {
        $pg = DB::connection('pg_import');
        try {
            $pg->select('select 1');
        } catch (\Throwable $e) {
            $this->error('Cannot reach PostgreSQL (PG_* in .env): '.$e->getMessage());

            return self::FAILURE;
        }

        // The source already holds consistent rows; checking foreign keys row by row would only
        // force a perfect table order across ~50 tables.
        Schema::disableForeignKeyConstraints();
        $only = $this->option('only');
        foreach (self::TABLES as [$table, $keys]) {
            if ($only && ! in_array($table, $only, true)) {
                continue;
            }
            $columns = Schema::getColumnListing($table);
            $source = $pg->getSchemaBuilder()->getColumnListing($table);
            $shared = array_values(array_intersect($columns, $source));
            $missing = array_diff($columns, $source);
            if ($missing) {
                $this->warn("{$table}: not in PostgreSQL, left at default: ".implode(', ', $missing));
            }

            $keys ??= $this->primaryKey($table);
            // Postgres arrays (text[]) arrive as "{a,b}" strings; ask Postgres for JSON instead.
            $arrays = collect($pg->select("select column_name from information_schema.columns where table_schema = 'public' and table_name = ? and data_type = 'ARRAY'", [$table]))->pluck('column_name')->all();
            $select = array_map(fn ($c) => in_array($c, $arrays, true) ? DB::raw("array_to_json(\"{$c}\") as \"{$c}\"") : $c, $shared);

            $count = 0;
            $pg->table($table)->select($select)->orderBy($keys[0])->chunk(500, function ($rows) use ($table, $keys, $shared, &$count) {
                $batch = $rows->map(fn ($r) => array_map(fn ($v) => is_bool($v) ? (int) $v : $v, (array) $r))->all();
                $update = array_values(array_diff($shared, $keys));
                // A table made only of its key (role_permissions) has nothing to update.
                $update ? DB::table($table)->upsert($batch, $keys, $update) : DB::table($table)->insertOrIgnore($batch);
                $count += count($batch);
            });

            $this->line(sprintf('  %-28s %6d rows', $table, $count));
        }

        Schema::enableForeignKeyConstraints();
        $this->info('Import finished. Check the audit chain with: GET /audit-logs/verify');

        return self::SUCCESS;
    }

    /** @return list<string> */
    private function primaryKey(string $table): array
    {
        $rows = DB::select("SELECT column_name FROM information_schema.key_column_usage WHERE table_schema = DATABASE() AND table_name = ? AND constraint_name = 'PRIMARY' ORDER BY ordinal_position", [$table]);

        return array_map(fn ($r) => $r->column_name, $rows);
    }
}
