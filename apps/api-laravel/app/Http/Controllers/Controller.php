<?php

namespace App\Http\Controllers;

use App\Support\ApiProblem;
use App\Support\AuthContext;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

abstract class Controller
{
    protected function auth(Request $request): AuthContext
    {
        return $request->attributes->get('auth');
    }

    /** @return array{ip: ?string, userAgent: ?string} */
    protected function clientContext(Request $request): array
    {
        return ['ip' => $request->ip(), 'userAgent' => $request->userAgent()];
    }

    /**
     * A query on a tenant-owned table, already filtered to the caller's institute (and, by
     * default, to rows that are not soft-deleted). MariaDB has no row-level security, so this
     * filter IS the tenant isolation: every tenant-owned table goes through it (CLAUDE.md rule 3).
     */
    protected function scoped(Request $request, string $table, bool $live = true): Builder
    {
        $q = DB::table($table)->where("{$table}.tenant_id", $this->auth($request)->tenantId);

        return $live ? $q->whereNull("{$table}.deleted_at") : $q;
    }

    /** A live row of the caller's institute, or 404 with the given message. */
    protected function findOr404(Request $request, string $table, string $id, string $message, bool $live = true): object
    {
        $row = $this->scoped($request, $table, $live)->where("{$table}.id", $id)->first();
        if (! $row) {
            throw ApiProblem::notFound($message);
        }

        return $row;
    }
}
