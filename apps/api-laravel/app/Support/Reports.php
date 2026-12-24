<?php

namespace App\Support;

use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/**
 * The report builder: the entity catalogue of packages/contracts/src/analytics/report.schema.ts and
 * the query engine of modules/analytics/service/report-runner.service.ts, over the query builder.
 * Every query is pinned to one tenant (MariaDB has no RLS to do it for us).
 */
final class Reports
{
    public const ROW_CAP = 5000;

    public const OPERATORS = ['eq', 'ne', 'contains', 'gt', 'gte', 'lt', 'lte', 'is_null', 'not_null'];

    public const AGGREGATES = ['count', 'sum', 'avg', 'min', 'max'];

    /** @return list<array<string, mixed>> */
    public static function entities(): array
    {
        static $entities = null;
        if ($entities !== null) {
            return $entities;
        }
        $col = fn (string $key, string $type, array $o = []) => ['key' => $key, 'labelKey' => "reports.columns.{$key}", 'type' => $type,
            'filterable' => $o['filterable'] ?? false, 'groupable' => $o['groupable'] ?? false] + array_intersect_key($o, array_flip(['aggregatable', 'sensitive', 'enumValues']));
        $enrol = ['ACTIVE', 'COMPLETED', 'CANCELLED'];
        $app = ['SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'INVITED', 'ENROLLED'];
        $source = ['WEB', 'PHONE', 'WALK_IN', 'REFERRAL', 'IMPORT', 'API', 'SOCIAL', 'EVENT', 'OTHER'];
        $method = ['CASH', 'BANK_TRANSFER', 'CARD', 'UPI', 'CHEQUE', 'GATEWAY'];
        $fg = ['filterable' => true, 'groupable' => true];

        return $entities = [
            ['key' => 'enrollments', 'labelKey' => 'reports.entities.enrollments', 'permission' => 'learn.enrollment.view',
                'defaultColumns' => ['learnerName', 'courseTitle', 'status', 'enrolledAt'], 'columns' => [
                    $col('learnerName', 'string', ['sensitive' => true]), $col('learnerEmail', 'string', ['sensitive' => true]),
                    $col('courseTitle', 'string'), $col('status', 'enum', $fg + ['enumValues' => $enrol]),
                    $col('enrolledAt', 'date', ['filterable' => true]), $col('completedAt', 'date', ['filterable' => true]),
                ]],
            ['key' => 'leads', 'labelKey' => 'reports.entities.leads', 'permission' => 'crm.lead.view',
                'defaultColumns' => ['name', 'source', 'stageName', 'createdAt'], 'columns' => [
                    $col('name', 'string', ['sensitive' => true]), $col('email', 'string', ['sensitive' => true]), $col('phone', 'string', ['sensitive' => true]),
                    $col('source', 'enum', $fg + ['enumValues' => $source]), $col('sourceDetail', 'string', ['filterable' => true]),
                    $col('stageName', 'string'), $col('courseTitle', 'string'), $col('createdAt', 'date', ['filterable' => true]),
                    $col('closedAt', 'date', ['filterable' => true]), $col('lostReason', 'string'),
                ]],
            ['key' => 'applications', 'labelKey' => 'reports.entities.applications', 'permission' => 'crm.application.view',
                'defaultColumns' => ['reference', 'applicantName', 'courseTitle', 'status', 'submittedAt'], 'columns' => [
                    $col('reference', 'string', ['filterable' => true]), $col('applicantName', 'string', ['sensitive' => true]),
                    $col('applicantEmail', 'string', ['sensitive' => true]), $col('courseTitle', 'string'),
                    $col('status', 'enum', $fg + ['enumValues' => $app]), $col('submittedAt', 'date', ['filterable' => true]),
                    $col('decidedAt', 'date', ['filterable' => true]),
                ]],
            ['key' => 'payments', 'labelKey' => 'reports.entities.payments', 'permission' => 'finance.invoice.view',
                'defaultColumns' => ['invoiceNumber', 'amountMinor', 'method', 'paidAt'], 'columns' => [
                    $col('invoiceNumber', 'string'), $col('amountMinor', 'money', ['aggregatable' => true]), $col('currency', 'string'),
                    $col('method', 'enum', $fg + ['enumValues' => $method]), $col('reference', 'string', ['filterable' => true]),
                    $col('paidAt', 'date', ['filterable' => true]),
                ]],
            ['key' => 'attempts', 'labelKey' => 'reports.entities.attempts', 'permission' => 'assess.attempt.view',
                'defaultColumns' => ['assessmentTitle', 'attemptNo', 'status', 'submittedAt'], 'columns' => [
                    $col('assessmentTitle', 'string'), $col('attemptNo', 'number', ['filterable' => true, 'aggregatable' => true]),
                    $col('status', 'enum', $fg + ['enumValues' => ['IN_PROGRESS', 'SUBMITTED']]), $col('startedAt', 'date', ['filterable' => true]),
                    $col('submittedAt', 'date', ['filterable' => true]), $col('releasedAt', 'date', ['filterable' => true]),
                    $col('autoSubmitted', 'enum', $fg + ['enumValues' => ['true', 'false']]),
                ]],
            ['key' => 'attendance', 'labelKey' => 'reports.entities.attendance', 'permission' => 'live.attendance.view',
                'defaultColumns' => ['sessionTitle', 'status', 'markedAt'], 'columns' => [
                    $col('sessionTitle', 'string'), $col('status', 'enum', $fg + ['enumValues' => ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED']]),
                    $col('joinedAt', 'date', ['filterable' => true]), $col('markedAt', 'date', ['filterable' => true]), $col('note', 'string'),
                ]],
        ];
    }

    public static function entity(string $key): ?array
    {
        foreach (self::entities() as $e) {
            if ($e['key'] === $key) {
                return $e;
            }
        }

        return null;
    }

    public static function column(array $entity, ?string $key): ?array
    {
        foreach ($entity['columns'] as $c) {
            if ($c['key'] === $key) {
                return $c;
            }
        }

        return null;
    }

    /**
     * Per entity: the base query, the SQL expression behind each output column, and which output
     * columns are the entity's own scalars (filter, sort and group work on those only).
     *
     * @return array{query: Builder, select: array<string, string>, scalars: array<string, string>, money?: string}
     */
    private static function config(string $key, string $tenantId): ?array
    {
        return match ($key) {
            'enrollments' => [
                'query' => DB::table('enrollments as e')->leftJoin('users as u', 'u.id', '=', 'e.user_id')->leftJoin('courses as c', 'c.id', '=', 'e.course_id')
                    ->where('e.tenant_id', $tenantId)->whereNull('e.deleted_at'),
                'select' => ['learnerName' => 'u.name', 'learnerEmail' => 'u.email', 'courseTitle' => 'c.title', 'status' => 'e.status',
                    'enrolledAt' => 'e.enrolled_at', 'completedAt' => 'e.completed_at'],
                'scalars' => ['status' => 'e.status', 'enrolledAt' => 'e.enrolled_at', 'completedAt' => 'e.completed_at'],
            ],
            'leads' => [
                'query' => DB::table('leads as l')->leftJoin('pipeline_stages as s', 's.id', '=', 'l.stage_id')->leftJoin('courses as c', 'c.id', '=', 'l.course_id')
                    ->where('l.tenant_id', $tenantId)->whereNull('l.deleted_at')->whereNull('l.merged_into_id'),
                'select' => ['name' => 'l.name', 'email' => 'l.email', 'phone' => 'l.phone', 'source' => 'l.source', 'sourceDetail' => 'l.source_detail',
                    'stageName' => 's.name', 'courseTitle' => 'c.title', 'createdAt' => 'l.created_at', 'closedAt' => 'l.closed_at', 'lostReason' => 'l.lost_reason'],
                'scalars' => ['source' => 'l.source', 'sourceDetail' => 'l.source_detail', 'createdAt' => 'l.created_at', 'closedAt' => 'l.closed_at'],
            ],
            'applications' => [
                'query' => DB::table('applications as a')->leftJoin('courses as c', 'c.id', '=', 'a.course_id')
                    ->where('a.tenant_id', $tenantId)->whereNull('a.deleted_at'),
                'select' => ['reference' => 'a.reference', 'applicantName' => 'a.applicant_name', 'applicantEmail' => 'a.applicant_email',
                    'courseTitle' => 'c.title', 'status' => 'a.status', 'submittedAt' => 'a.submitted_at', 'decidedAt' => 'a.decided_at'],
                'scalars' => ['reference' => 'a.reference', 'status' => 'a.status', 'submittedAt' => 'a.submitted_at', 'decidedAt' => 'a.decided_at'],
            ],
            'payments' => [
                'query' => DB::table('payments as p')->leftJoin('invoices as i', 'i.id', '=', 'p.invoice_id')->where('p.tenant_id', $tenantId),
                'select' => ['invoiceNumber' => 'i.number', 'amountMinor' => 'p.amount_minor', 'currency' => 'i.currency', 'method' => 'p.method',
                    'reference' => 'p.reference', 'paidAt' => 'p.paid_at'],
                'scalars' => ['amountMinor' => 'p.amount_minor', 'method' => 'p.method', 'reference' => 'p.reference', 'paidAt' => 'p.paid_at'],
            ],
            'attempts' => [
                'query' => DB::table('attempts as t')->leftJoin('assessments as x', 'x.id', '=', 't.assessment_id')->where('t.tenant_id', $tenantId),
                'select' => ['assessmentTitle' => 'x.title', 'attemptNo' => 't.attempt_no', 'status' => 't.status', 'startedAt' => 't.started_at',
                    'submittedAt' => 't.submitted_at', 'releasedAt' => 't.released_at', 'autoSubmitted' => 't.auto_submitted'],
                'scalars' => ['attemptNo' => 't.attempt_no', 'status' => 't.status', 'startedAt' => 't.started_at', 'submittedAt' => 't.submitted_at',
                    'releasedAt' => 't.released_at', 'autoSubmitted' => 't.auto_submitted'],
            ],
            'attendance' => [
                'query' => DB::table('attendance_records as r')->leftJoin('live_sessions as s', 's.id', '=', 'r.session_id')->where('r.tenant_id', $tenantId),
                'select' => ['sessionTitle' => 's.title', 'status' => 'r.status', 'joinedAt' => 'r.joined_at', 'markedAt' => 'r.marked_at', 'note' => 'r.note'],
                'scalars' => ['status' => 'r.status', 'joinedAt' => 'r.joined_at', 'markedAt' => 'r.marked_at'],
            ],
            default => null,
        };
    }

    /**
     * @param  array{entity: string, columns: list<string>, filters: list<array>, groupBy: ?string, aggregations: list<array>, sortColumn: ?string, sortDir: string, rowLimit: int}  $spec
     */
    public static function run(array $spec, string $tenantId): array
    {
        $entity = self::entity($spec['entity']);
        $config = self::config($spec['entity'], $tenantId);
        if (! $entity || ! $config) {
            throw ApiProblem::badRequest('Unknown report subject');
        }
        $query = $config['query'];
        self::applyFilters($query, $spec['filters'] ?? [], $config, $entity);
        $generatedAt = Iso::from(CarbonImmutable::now());

        return $spec['groupBy'] ?? null
            ? self::runGrouped($spec, $config, $entity, $query, $generatedAt, $tenantId)
            : self::runList($spec, $config, $entity, $query, $generatedAt);
    }

    private static function runList(array $spec, array $config, array $entity, Builder $query, string $generatedAt): array
    {
        $limit = min((int) $spec['rowLimit'], self::ROW_CAP);
        if (($spec['sortColumn'] ?? null) && ($field = $config['scalars'][$spec['sortColumn']] ?? null)) {
            // Postgres order: NULLs last ascending, first descending.
            $desc = ($spec['sortDir'] ?? 'desc') !== 'asc';
            $query->orderByRaw("{$field} IS NULL ".($desc ? 'DESC' : 'ASC'))->orderBy($field, $desc ? 'desc' : 'asc');
        }
        $chosen = array_values(array_filter($entity['columns'], fn ($c) => in_array($c['key'], $spec['columns'], true)));
        $rows = $query->limit($limit + 1)->get(array_map(fn ($c) => DB::raw("{$config['select'][$c['key']]} as `{$c['key']}`"), $chosen ?: [$entity['columns'][0]]));
        $truncated = $rows->count() > $limit;
        $page = $rows->take($limit);

        return [
            'columns' => array_map(fn ($c) => ['key' => $c['key'], 'labelKey' => $c['labelKey'], 'type' => $c['type']], $chosen),
            'rows' => $page->map(function ($row) use ($chosen) {
                $cells = [];
                foreach ($chosen as $c) {
                    $cells[$c['key']] = self::cell($row->{$c['key']} ?? null, $c);
                }

                return (object) $cells;
            })->values()->all(),
            'rowCount' => $page->count(),
            'truncated' => $truncated,
            'generatedAt' => $generatedAt,
        ];
    }

    private static function runGrouped(array $spec, array $config, array $entity, Builder $query, string $generatedAt, string $tenantId): array
    {
        $groupKey = $spec['groupBy'];
        $groupField = $config['scalars'][$groupKey] ?? null;
        if (! $groupField) {
            throw ApiProblem::badRequest('This column cannot be grouped');
        }
        $selects = [DB::raw("{$groupField} as g")];
        $measures = [];
        foreach ($spec['aggregations'] as $i => $agg) {
            if ($agg['fn'] === 'count') {
                $selects[] = DB::raw("count(*) as m{$i}");
                $measures[] = ['key' => 'count', 'labelKey' => 'reports.measures.count', 'type' => 'number'];

                continue;
            }
            $field = ($agg['column'] ?? null) ? ($config['scalars'][$agg['column']] ?? null) : null;
            if (! $field) {
                throw ApiProblem::badRequest('That column cannot be measured');
            }
            $column = self::column($entity, $agg['column']);
            if (($column['type'] ?? null) === 'money') {
                self::assertSingleCurrency($spec['entity'], $tenantId);
            }
            if (! in_array($agg['fn'], ['sum', 'avg'], true)) {
                throw ApiProblem::badRequest("\"{$agg['fn']}\" is not available yet");
            }
            $selects[] = DB::raw("{$agg['fn']}({$field}) as m{$i}");
            $measures[] = ['key' => "{$agg['fn']}_{$agg['column']}", 'labelKey' => "reports.measures.{$agg['fn']}", 'type' => ($column['type'] ?? null) === 'money' ? 'money' : 'number'];
        }
        $groupColumn = self::column($entity, $groupKey);
        $grouped = $query->groupBy(DB::raw($groupField))->orderByRaw("{$groupField} IS NULL")->orderBy(DB::raw($groupField))
            ->limit(self::ROW_CAP)->get($selects);
        $rows = $grouped->map(function ($row) use ($spec, $groupKey, $groupColumn) {
            $cells = [$groupKey => self::cell($row->g, $groupColumn ?? ['type' => 'string', 'key' => $groupKey])];
            foreach ($spec['aggregations'] as $i => $agg) {
                $key = $agg['fn'] === 'count' ? 'count' : "{$agg['fn']}_{$agg['column']}";
                $raw = $row->{"m{$i}"};
                $cells[$key] = $raw === null ? null : $raw + 0;
            }

            return (object) $cells;
        })->values()->all();

        return [
            'columns' => [['key' => $groupKey, 'labelKey' => $groupColumn['labelKey'] ?? $groupKey, 'type' => $groupColumn['type'] ?? 'string'], ...$measures],
            'rows' => $rows,
            'rowCount' => count($rows),
            'truncated' => false,
            'generatedAt' => $generatedAt,
        ];
    }

    private static function cell(mixed $value, array $column): string|int|float|null
    {
        if ($value === null) {
            return null;
        }
        if ($column['key'] === 'autoSubmitted') {
            return $value ? 'true' : 'false';
        }

        return match ($column['type']) {
            'date' => Iso::from($value),
            'number', 'money' => $value + 0,
            // Postgres CHAR(3) currency comes back padded from neither database, but trim to be safe.
            default => $column['key'] === 'currency' ? trim((string) $value) : (string) $value,
        };
    }

    private static function assertSingleCurrency(string $entity, string $tenantId): void
    {
        if ($entity !== 'payments') {
            return;
        }
        if (DB::table('invoices')->where('tenant_id', $tenantId)->distinct()->limit(2)->pluck('currency')->count() > 1) {
            throw ApiProblem::badRequest('These payments are in more than one currency. Report them separately rather than as one total.');
        }
    }

    private static function applyFilters(Builder $query, array $filters, array $config, array $entity): void
    {
        // Prisma builds one object keyed by field: a later filter on the same field replaces an
        // earlier one, except that range bounds (gt/gte/lt/lte) accumulate. Mirror that.
        $where = [];
        foreach ($filters as $f) {
            $field = $config['scalars'][$f['column']] ?? null;
            $column = self::column($entity, $f['column']);
            if (! $field || ! $column || ! $column['filterable']) {
                throw ApiProblem::badRequest("\"{$f['column']}\" cannot be filtered on");
            }
            if ($f['op'] === 'is_null' || $f['op'] === 'not_null') {
                $where[$field] = [$f['op'] => true];

                continue;
            }
            $value = self::coerce($f, $column);
            $where[$field] = in_array($f['op'], ['gt', 'gte', 'lt', 'lte'], true)
                ? array_diff_key($where[$field] ?? [], array_flip(['eq', 'ne', 'contains', 'is_null', 'not_null'])) + [$f['op'] => $value]
                : [$f['op'] => $value];
        }
        $ops = ['gt' => '>', 'gte' => '>=', 'lt' => '<', 'lte' => '<='];
        foreach ($where as $field => $conds) {
            foreach ($conds as $op => $value) {
                match ($op) {
                    'is_null' => $query->whereNull(DB::raw($field)),
                    'not_null' => $query->whereNotNull(DB::raw($field)),
                    'eq' => $query->where(DB::raw($field), '=', $value),
                    'ne' => $query->where(DB::raw($field), '<>', $value),
                    'contains' => $query->where(DB::raw($field), 'like', '%'.addcslashes((string) $value, '%_\\').'%'),
                    default => $query->where(DB::raw($field), $ops[$op], $value),
                };
            }
        }
    }

    private static function coerce(array $filter, array $column): string|int|float|bool
    {
        $raw = (string) ($filter['value'] ?? '');
        if ($column['type'] === 'date') {
            try {
                return CarbonImmutable::parse($raw)->utc()->format('Y-m-d H:i:s.v');
            } catch (\Throwable) {
                throw ApiProblem::badRequest("\"{$raw}\" is not a date");
            }
        }
        if ($column['type'] === 'number' || $column['type'] === 'money') {
            if (! is_numeric($raw)) {
                throw ApiProblem::badRequest("\"{$raw}\" is not a number");
            }

            return $raw + 0;
        }
        if (isset($column['enumValues'])) {
            if (! in_array($raw, $column['enumValues'], true)) {
                throw ApiProblem::badRequest("\"{$raw}\" is not one of the values for {$column['key']}");
            }

            return $raw === 'true' || $raw === 'false' ? $raw === 'true' : $raw;
        }

        return $raw;
    }

    /** formatCell + reportToCsv (report.schema.ts): money as major units, everything else as text. */
    public static function toCsv(array $result): string
    {
        $cell = function ($value, string $type) {
            if ($value === null) {
                return '';
            }

            return $type === 'money' && is_numeric($value) ? number_format($value / 100, 2, '.', '') : (string) $value;
        };
        $field = fn (string $v) => preg_match('/[",\r\n]/', $v) ? '"'.str_replace('"', '""', $v).'"' : $v;
        $line = fn (array $cells) => implode(',', array_map($field, $cells));
        $lines = [$line(array_map(fn ($c) => $c['key'], $result['columns']))];
        foreach ($result['rows'] as $row) {
            $lines[] = $line(array_map(fn ($c) => $cell(((array) $row)[$c['key']] ?? null, $c['type']), $result['columns']));
        }

        return implode("\r\n", $lines)."\r\n";
    }

    /** Validate a report definition like writeReportSchema (with its superRefine). */
    public static function validateDefinition(array $input): array
    {
        $errors = [];
        $name = is_string($input['name'] ?? null) ? trim($input['name']) : null;
        if ($name === null || $name === '' || mb_strlen($name) > 120) {
            $errors['name'] = 'Give the report a name of up to 120 characters';
        }
        $description = array_key_exists('description', $input) && $input['description'] !== null ? trim((string) $input['description']) : null;
        if ($description !== null && mb_strlen($description) > 500) {
            $errors['description'] = 'Keep the description under 500 characters';
        }
        $dto = [
            'name' => $name, 'description' => $description, 'entity' => (string) ($input['entity'] ?? ''),
            'columns' => array_values((array) ($input['columns'] ?? [])), 'filters' => array_values((array) ($input['filters'] ?? [])),
            'groupBy' => $input['groupBy'] ?? null, 'aggregations' => array_values((array) ($input['aggregations'] ?? [])),
            'sortColumn' => $input['sortColumn'] ?? null, 'sortDir' => $input['sortDir'] ?? 'desc', 'rowLimit' => $input['rowLimit'] ?? 1000,
            'isShared' => $input['isShared'] ?? false, 'scheduleFrequency' => $input['scheduleFrequency'] ?? 'NONE',
            'scheduleRecipients' => array_values((array) ($input['scheduleRecipients'] ?? [])),
        ];
        if (! in_array($dto['sortDir'], ['asc', 'desc'], true)) {
            $errors['sortDir'] = 'Sort ascending or descending';
        }
        if (! is_int($dto['rowLimit']) || $dto['rowLimit'] < 1 || $dto['rowLimit'] > self::ROW_CAP) {
            $errors['rowLimit'] = 'Return between 1 and '.self::ROW_CAP.' rows';
        }
        if (! is_bool($dto['isShared'])) {
            $errors['isShared'] = 'Expected true or false';
        }
        if (! in_array($dto['scheduleFrequency'], ['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'], true)) {
            $errors['scheduleFrequency'] = 'Unknown schedule';
        }
        if (count($dto['columns']) > 30 || count($dto['filters']) > 10 || count($dto['aggregations']) > 5 || count($dto['scheduleRecipients']) > 10) {
            $errors['columns'] = 'Too many columns, filters, measures or recipients';
        }
        foreach ($dto['scheduleRecipients'] as $i => $email) {
            if (! is_string($email) || ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
                $errors["scheduleRecipients.{$i}"] = 'Enter a valid email address';
            }
        }
        foreach ($dto['filters'] as $i => $f) {
            if (! is_array($f) || ! is_string($f['column'] ?? null) || ! in_array($f['op'] ?? null, self::OPERATORS, true)
                || (isset($f['value']) && (! is_string($f['value']) || mb_strlen($f['value']) > 200))) {
                $errors["filters.{$i}"] = 'Each filter needs a column, an operator and a short value';
            }
        }
        foreach ($dto['aggregations'] as $i => $a) {
            if (! is_array($a) || ! in_array($a['fn'] ?? null, self::AGGREGATES, true)) {
                $errors["aggregations.{$i}"] = 'Unknown measure';
            }
        }
        if ($errors) {
            throw \Illuminate\Validation\ValidationException::withMessages($errors);
        }

        $entity = self::entity($dto['entity']);
        if (! $entity) {
            throw \Illuminate\Validation\ValidationException::withMessages(['entity' => 'Unknown report subject']);
        }
        $known = array_column($entity['columns'], 'key');
        if (! $dto['columns'] && ! $dto['aggregations']) {
            $errors['columns'] = 'Choose at least one column';
        }
        foreach ($dto['columns'] as $i => $key) {
            if (! in_array($key, $known, true)) {
                $errors["columns.{$i}"] = "Unknown column \"{$key}\"";
            }
        }
        foreach ($dto['filters'] as $i => $f) {
            $column = self::column($entity, $f['column']);
            if (! $column || ! $column['filterable']) {
                $errors["filters.{$i}.column"] = "\"{$f['column']}\" cannot be filtered on";

                continue;
            }
            if (! in_array($f['op'], ['is_null', 'not_null'], true) && (($f['value'] ?? '') === '')) {
                $errors["filters.{$i}.value"] = 'Enter a value';
            }
            if ($f['op'] === 'contains' && $column['type'] !== 'string') {
                $errors["filters.{$i}.op"] = '"contains" only applies to text';
            }
        }
        if ($dto['groupBy']) {
            $column = self::column($entity, $dto['groupBy']);
            if (! $column || ! $column['groupable']) {
                $errors['groupBy'] = 'This column cannot be grouped';
            }
            if (! $dto['aggregations']) {
                $errors['aggregations'] = 'A grouped report needs something to measure';
            }
        } elseif ($dto['aggregations']) {
            $errors['groupBy'] = 'Choose what to group by before measuring';
        }
        foreach ($dto['aggregations'] as $i => $a) {
            if ($a['fn'] === 'count') {
                continue;
            }
            $column = isset($a['column']) ? self::column($entity, $a['column']) : null;
            if (! $column || empty($column['aggregatable'])) {
                $errors["aggregations.{$i}.column"] = "\"{$a['fn']}\" needs a numeric column";
            }
        }
        if ($dto['sortColumn'] && ! in_array($dto['sortColumn'], $known, true)) {
            $errors['sortColumn'] = 'Unknown sort column';
        }
        if ($dto['scheduleFrequency'] !== 'NONE' && ! $dto['scheduleRecipients']) {
            $errors['scheduleRecipients'] = 'A scheduled report needs at least one recipient';
        }
        if ($errors) {
            throw \Illuminate\Validation\ValidationException::withMessages($errors);
        }

        return $dto;
    }

    /** isScheduleDue (report.schema.ts): 1, 7 or 30 days after the last run; never run = due now. */
    public static function isScheduleDue(string $frequency, ?CarbonImmutable $lastRunAt, CarbonImmutable $now): bool
    {
        if ($frequency === 'NONE') {
            return false;
        }
        if (! $lastRunAt) {
            return true;
        }
        $days = ['DAILY' => 1, 'WEEKLY' => 7, 'MONTHLY' => 30][$frequency];

        return $lastRunAt->addDays($days)->lessThanOrEqualTo($now);
    }
}
