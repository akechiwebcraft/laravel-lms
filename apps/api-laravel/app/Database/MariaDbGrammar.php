<?php

namespace App\Database;

use Illuminate\Database\Query\Grammars\MariaDbGrammar as Base;

/**
 * Keeps milliseconds when a DateTime is bound to a query. Every datetime column is
 * DATETIME(3), as Prisma made them in Postgres; Laravel's default 'Y-m-d H:i:s' dropped the
 * fraction, so two rows written in the same second sorted arbitrarily (which forked the audit
 * chain once — see migration 000013).
 */
class MariaDbGrammar extends Base
{
    public function getDateFormat(): string
    {
        return 'Y-m-d H:i:s.v';
    }
}
