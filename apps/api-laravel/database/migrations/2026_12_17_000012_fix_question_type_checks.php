<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * 000010 generated the QuestionType CHECK constraints from a schema whose doc comment contains
 * `{{n}}`; the generator read its `}` as the end of the enum, so FILL_BLANK and ESSAY were left
 * out and those questions could not be saved. This restores the full list.
 */
return new class extends Migration
{
    private const TYPES = "'MCQ','MSQ','TRUE_FALSE','NUMERIC','SHORT_ANSWER','ORDERING','MATCH','FILL_BLANK','ESSAY'";

    public function up(): void
    {
        foreach (['questions', 'attempt_questions'] as $table) {
            DB::statement("ALTER TABLE {$table} DROP CONSTRAINT {$table}_type_check");
            DB::statement("ALTER TABLE {$table} ADD CONSTRAINT {$table}_type_check CHECK (`type` IN (".self::TYPES.'))');
        }
    }

    public function down(): void
    {
        // Nothing to undo: the narrower list was a bug, not a decision.
    }
};
