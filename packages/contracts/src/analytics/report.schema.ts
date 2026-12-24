import { z } from 'zod';
import { toCsv } from '../common/csv';

/**
 * Analytics and the report builder (E20, FR-ANA-1/2).
 *
 * The registry below is the whole design. A report builder that let a user name a table and a
 * column would be a permission bypass with a friendly face: every module in this product spends
 * effort deciding who may read what, and one generic `SELECT` would walk around all of it. So
 * **what can be reported is a closed list**, declared here, and every entity carries the
 * permission key that already governs reading it elsewhere. Running a report requires
 * `analytics.report.run` *and* the entity's own view key — the second is checked against
 * resolved grants in the service, not merely on the route, because a shared report is run by
 * someone other than its author.
 *
 * The same registry drives the builder UI, so a column the API refuses to filter on is a column
 * the interface never offers.
 */

export const REPORT_COLUMN_TYPES = ['string', 'number', 'money', 'date', 'enum'] as const;
export const reportColumnTypeSchema = z.enum(REPORT_COLUMN_TYPES);
export type ReportColumnType = z.infer<typeof reportColumnTypeSchema>;

export interface ReportColumnDefinition {
  key: string;
  /** i18n key under `reports.columns`; the API never sends English. */
  labelKey: string;
  type: ReportColumnType;
  /**
   * Filtering and grouping are restricted to scalar columns on the entity's own table. A column
   * read across a relation (a course title, a learner's name) can be displayed but not filtered:
   * pushing that into the database means join predicates the runner cannot bound, and doing it
   * in memory would filter only the rows that survived the row cap — a filter that silently
   * applies to part of the data is worse than no filter.
   */
  filterable: boolean;
  groupable: boolean;
  /** Numeric or money columns a grouped report may sum or average. */
  aggregatable?: boolean;
  /** Personal data. Marked so an institute can see what a report discloses before sharing it. */
  sensitive?: boolean;
  enumValues?: readonly string[];
}

export interface ReportEntityDefinition {
  key: string;
  labelKey: string;
  /** The key that already governs reading these records anywhere else in the product. */
  permission: string;
  /** Shown when a report is created with no column choice yet. */
  defaultColumns: readonly string[];
  columns: readonly ReportColumnDefinition[];
}

function col(
  key: string,
  type: ReportColumnType,
  opts: Partial<Omit<ReportColumnDefinition, 'key' | 'type'>> = {},
): ReportColumnDefinition {
  return {
    key,
    labelKey: `reports.columns.${key}`,
    type,
    filterable: opts.filterable ?? false,
    groupable: opts.groupable ?? false,
    ...(opts.aggregatable === undefined ? {} : { aggregatable: opts.aggregatable }),
    ...(opts.sensitive === undefined ? {} : { sensitive: opts.sensitive }),
    ...(opts.enumValues === undefined ? {} : { enumValues: opts.enumValues }),
  };
}

const ENROLLMENT_STATUS = ['ACTIVE', 'COMPLETED', 'CANCELLED'] as const;
const APPLICATION_STATUS = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
  'INVITED',
  'ENROLLED',
] as const;
const LEAD_SOURCE = [
  'WEB',
  'PHONE',
  'WALK_IN',
  'REFERRAL',
  'IMPORT',
  'API',
  'SOCIAL',
  'EVENT',
  'OTHER',
] as const;
const ATTEMPT_STATUS = ['IN_PROGRESS', 'SUBMITTED'] as const;
const ATTENDANCE_STATUS = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'] as const;
const PAYMENT_METHOD = ['CASH', 'BANK_TRANSFER', 'CARD', 'UPI', 'CHEQUE', 'GATEWAY'] as const;

export const REPORT_ENTITIES: readonly ReportEntityDefinition[] = [
  {
    key: 'enrollments',
    labelKey: 'reports.entities.enrollments',
    permission: 'learn.enrollment.view',
    defaultColumns: ['learnerName', 'courseTitle', 'status', 'enrolledAt'],
    columns: [
      col('learnerName', 'string', { sensitive: true }),
      col('learnerEmail', 'string', { sensitive: true }),
      col('courseTitle', 'string'),
      col('status', 'enum', { filterable: true, groupable: true, enumValues: ENROLLMENT_STATUS }),
      col('enrolledAt', 'date', { filterable: true }),
      col('completedAt', 'date', { filterable: true }),
    ],
  },
  {
    key: 'leads',
    labelKey: 'reports.entities.leads',
    permission: 'crm.lead.view',
    defaultColumns: ['name', 'source', 'stageName', 'createdAt'],
    columns: [
      col('name', 'string', { sensitive: true }),
      col('email', 'string', { sensitive: true }),
      col('phone', 'string', { sensitive: true }),
      col('source', 'enum', { filterable: true, groupable: true, enumValues: LEAD_SOURCE }),
      col('sourceDetail', 'string', { filterable: true }),
      col('stageName', 'string'),
      col('courseTitle', 'string'),
      col('createdAt', 'date', { filterable: true }),
      col('closedAt', 'date', { filterable: true }),
      col('lostReason', 'string'),
    ],
  },
  {
    key: 'applications',
    labelKey: 'reports.entities.applications',
    permission: 'crm.application.view',
    defaultColumns: ['reference', 'applicantName', 'courseTitle', 'status', 'submittedAt'],
    columns: [
      col('reference', 'string', { filterable: true }),
      col('applicantName', 'string', { sensitive: true }),
      col('applicantEmail', 'string', { sensitive: true }),
      col('courseTitle', 'string'),
      col('status', 'enum', { filterable: true, groupable: true, enumValues: APPLICATION_STATUS }),
      col('submittedAt', 'date', { filterable: true }),
      col('decidedAt', 'date', { filterable: true }),
    ],
  },
  {
    key: 'payments',
    labelKey: 'reports.entities.payments',
    /**
     * Payments rather than invoices, deliberately. An invoice total *is* the sum of its lines
     * (E18) — recomputing it here would be a second implementation of money, and the two would
     * disagree the first time a discount rule changed. A payment carries its own amount, so
     * reporting it invents nothing.
     */
    permission: 'finance.invoice.view',
    defaultColumns: ['invoiceNumber', 'amountMinor', 'method', 'paidAt'],
    columns: [
      col('invoiceNumber', 'string'),
      col('amountMinor', 'money', { aggregatable: true }),
      // Display only: the currency lives on the invoice, not the payment, so it is read across a
      // relation and the rule above applies. It also means a total could silently mix currencies,
      // so the runner refuses to sum this column for an institute that bills in more than one —
      // an answer of "0.1 + 0.2" across two currencies is not a number, it is a mistake.
      col('currency', 'string'),
      col('method', 'enum', { filterable: true, groupable: true, enumValues: PAYMENT_METHOD }),
      col('reference', 'string', { filterable: true }),
      col('paidAt', 'date', { filterable: true }),
    ],
  },
  {
    key: 'attempts',
    labelKey: 'reports.entities.attempts',
    permission: 'assess.attempt.view',
    defaultColumns: ['assessmentTitle', 'attemptNo', 'status', 'submittedAt'],
    columns: [
      col('assessmentTitle', 'string'),
      col('attemptNo', 'number', { filterable: true, aggregatable: true }),
      col('status', 'enum', { filterable: true, groupable: true, enumValues: ATTEMPT_STATUS }),
      col('startedAt', 'date', { filterable: true }),
      col('submittedAt', 'date', { filterable: true }),
      col('releasedAt', 'date', { filterable: true }),
      col('autoSubmitted', 'enum', { filterable: true, groupable: true, enumValues: ['true', 'false'] }),
    ],
  },
  {
    key: 'attendance',
    labelKey: 'reports.entities.attendance',
    permission: 'live.attendance.view',
    defaultColumns: ['sessionTitle', 'status', 'markedAt'],
    columns: [
      col('sessionTitle', 'string'),
      col('status', 'enum', { filterable: true, groupable: true, enumValues: ATTENDANCE_STATUS }),
      col('joinedAt', 'date', { filterable: true }),
      col('markedAt', 'date', { filterable: true }),
      col('note', 'string'),
    ],
  },
] as const;

const ENTITY_BY_KEY = new Map(REPORT_ENTITIES.map((entity) => [entity.key, entity]));

export function reportEntity(key: string): ReportEntityDefinition | undefined {
  return ENTITY_BY_KEY.get(key);
}

export function reportColumn(entityKey: string, columnKey: string): ReportColumnDefinition | undefined {
  return reportEntity(entityKey)?.columns.find((c) => c.key === columnKey);
}

export const REPORT_ENTITY_KEYS = REPORT_ENTITIES.map((entity) => entity.key);

// ---- filters, sorting, aggregation ----

/**
 * `is_null` / `not_null` are separate operators rather than `eq: null`, because a filter whose
 * value is missing must be a mistake the builder catches, not an accidental null test.
 */
export const REPORT_OPERATORS = [
  'eq',
  'ne',
  'contains',
  'gt',
  'gte',
  'lt',
  'lte',
  'is_null',
  'not_null',
] as const;
export const reportOperatorSchema = z.enum(REPORT_OPERATORS);
export type ReportOperator = z.infer<typeof reportOperatorSchema>;

export const reportFilterSchema = z.object({
  column: z.string().min(1),
  op: reportOperatorSchema,
  /** Absent for the null tests; a string everywhere else, parsed by the runner against the type. */
  value: z.string().max(200).optional(),
});
export type ReportFilter = z.infer<typeof reportFilterSchema>;

export const REPORT_AGGREGATES = ['count', 'sum', 'avg', 'min', 'max'] as const;
export const reportAggregateSchema = z.enum(REPORT_AGGREGATES);
export type ReportAggregate = z.infer<typeof reportAggregateSchema>;

export const reportAggregationSchema = z.object({
  fn: reportAggregateSchema,
  /** `count` counts rows and takes no column; every other function needs an aggregatable one. */
  column: z.string().min(1).optional(),
});
export type ReportAggregation = z.infer<typeof reportAggregationSchema>;

export const REPORT_ROW_CAP = 5000;

export const reportScheduleFrequencySchema = z.enum(['NONE', 'DAILY', 'WEEKLY', 'MONTHLY']);
export type ReportScheduleFrequency = z.infer<typeof reportScheduleFrequencySchema>;

const baseReportSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullish(),
  entity: z.string().min(1),
  columns: z.array(z.string().min(1)).max(30),
  filters: z.array(reportFilterSchema).max(10).default([]),
  groupBy: z.string().min(1).nullish(),
  aggregations: z.array(reportAggregationSchema).max(5).default([]),
  sortColumn: z.string().min(1).nullish(),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
  rowLimit: z.number().int().min(1).max(REPORT_ROW_CAP).default(1000),
  /**
   * A shared report is a shared *question*, never a shared answer — exactly the rule saved
   * searches follow (E10.5). Every run re-applies the reader's own permissions, so sharing one
   * cannot disclose a row the reader could not have fetched themselves.
   */
  isShared: z.boolean().default(false),
  scheduleFrequency: reportScheduleFrequencySchema.default('NONE'),
  /** Where a scheduled run is emailed. Empty with a frequency set is refused below. */
  scheduleRecipients: z.array(z.string().email()).max(10).default([]),
});

/**
 * Everything the registry can decide is decided here, so a malformed report is a 400 from the
 * pipe rather than a query the runner has to defend against.
 */
export const writeReportSchema = baseReportSchema.superRefine((value, ctx) => {
  const entity = reportEntity(value.entity);
  if (!entity) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['entity'], message: 'Unknown report subject' });
    return;
  }

  const known = new Set(entity.columns.map((c) => c.key));
  if (value.columns.length === 0 && value.aggregations.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['columns'], message: 'Choose at least one column' });
  }
  for (const [index, key] of value.columns.entries()) {
    if (!known.has(key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['columns', index],
        message: `Unknown column "${key}"`,
      });
    }
  }

  for (const [index, filter] of value.filters.entries()) {
    const column = entity.columns.find((c) => c.key === filter.column);
    if (!column || !column.filterable) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['filters', index, 'column'],
        message: `"${filter.column}" cannot be filtered on`,
      });
      continue;
    }
    const needsValue = filter.op !== 'is_null' && filter.op !== 'not_null';
    if (needsValue && (filter.value === undefined || filter.value === '')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['filters', index, 'value'],
        message: 'Enter a value',
      });
    }
    if (filter.op === 'contains' && column.type !== 'string') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['filters', index, 'op'],
        message: '"contains" only applies to text',
      });
    }
  }

  if (value.groupBy) {
    const column = entity.columns.find((c) => c.key === value.groupBy);
    if (!column || !column.groupable) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['groupBy'],
        message: 'This column cannot be grouped',
      });
    }
    if (value.aggregations.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['aggregations'],
        // A grouped report with nothing measured is a list of distinct values pretending to be
        // an analysis; the builder asks for the measure rather than inventing a row count.
        message: 'A grouped report needs something to measure',
      });
    }
  } else if (value.aggregations.length > 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['groupBy'],
      message: 'Choose what to group by before measuring',
    });
  }

  for (const [index, agg] of value.aggregations.entries()) {
    if (agg.fn === 'count') continue;
    const column = agg.column ? entity.columns.find((c) => c.key === agg.column) : undefined;
    if (!column || !column.aggregatable) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['aggregations', index, 'column'],
        message: `"${agg.fn}" needs a numeric column`,
      });
    }
  }

  if (value.sortColumn && !known.has(value.sortColumn)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sortColumn'], message: 'Unknown sort column' });
  }

  if (value.scheduleFrequency !== 'NONE' && value.scheduleRecipients.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['scheduleRecipients'],
      message: 'A scheduled report needs at least one recipient',
    });
  }
});
export type WriteReportDto = z.infer<typeof writeReportSchema>;

export const reportDefinitionSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  entity: z.string(),
  columns: z.array(z.string()),
  filters: z.array(reportFilterSchema),
  groupBy: z.string().nullable(),
  aggregations: z.array(reportAggregationSchema),
  sortColumn: z.string().nullable(),
  sortDir: z.enum(['asc', 'desc']),
  rowLimit: z.number().int(),
  isShared: z.boolean(),
  ownerId: z.string().uuid(),
  ownerName: z.string().nullable(),
  /** False when the report is someone else's — the UI hides the edit affordances. */
  isOwn: z.boolean(),
  /** False when the reader lacks the entity's own view key; the run button is not offered. */
  canRun: z.boolean(),
  scheduleFrequency: reportScheduleFrequencySchema,
  scheduleRecipients: z.array(z.string()),
  lastRunAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type ReportDefinitionDto = z.infer<typeof reportDefinitionSchema>;

export const reportListSchema = z.object({ items: z.array(reportDefinitionSchema) });
export type ReportList = z.infer<typeof reportListSchema>;

export const reportResultColumnSchema = z.object({
  key: z.string(),
  labelKey: z.string(),
  type: reportColumnTypeSchema,
});

export const reportResultSchema = z.object({
  columns: z.array(reportResultColumnSchema),
  /** Cells are strings, numbers or null — never objects. A report is a table. */
  rows: z.array(z.record(z.union([z.string(), z.number(), z.null()]))),
  rowCount: z.number().int().nonnegative(),
  /** True when the row cap cut the list short, so the reader is never shown a partial total. */
  truncated: z.boolean(),
  generatedAt: z.string().datetime(),
});
export type ReportResult = z.infer<typeof reportResultSchema>;

/** The registry, trimmed to the entities the caller may actually read. */
export const reportEntityOptionSchema = z.object({
  key: z.string(),
  labelKey: z.string(),
  defaultColumns: z.array(z.string()),
  columns: z.array(
    z.object({
      key: z.string(),
      labelKey: z.string(),
      type: reportColumnTypeSchema,
      filterable: z.boolean(),
      groupable: z.boolean(),
      aggregatable: z.boolean(),
      sensitive: z.boolean(),
      enumValues: z.array(z.string()),
    }),
  ),
});
export const reportEntityOptionsSchema = z.object({ items: z.array(reportEntityOptionSchema) });
export type ReportEntityOptions = z.infer<typeof reportEntityOptionsSchema>;

// ---- dashboard widgets (FR-ANA-1) ----

/**
 * Widgets each declare a permission and the server sends only the ones the caller holds, so a
 * hidden widget is absent from the payload rather than blanked in the grid. That is the
 * difference between "you may not see this" and "there is nothing here", and only the first is
 * true — the numbers exist, this reader simply has no right to them.
 */
export const dashboardWidgetSchema = z.object({
  key: z.string(),
  labelKey: z.string(),
  kind: z.enum(['metric', 'percent', 'money']),
  value: z.number().nullable(),
  currency: z.string().nullable(),
  /** Where clicking the widget goes, when the module behind it has a screen. */
  href: z.string().nullable(),
  /** i18n key for the one line under the number, e.g. "of enquiries that closed". */
  captionKey: z.string().nullable(),
});
export type DashboardWidget = z.infer<typeof dashboardWidgetSchema>;

export const dashboardSchema = z.object({ widgets: z.array(dashboardWidgetSchema) });
export type AnalyticsDashboard = z.infer<typeof dashboardSchema>;

// ---- pure helpers ----

/**
 * Render one cell for CSV and for the table.
 *
 * Money is divided by its minor units here and nowhere else in the report path — the runner
 * carries integers all the way, so no arithmetic ever happens on a decimal.
 */
export function formatCell(value: string | number | null, type: ReportColumnType, minorUnits = 100): string {
  if (value === null || value === undefined) return '';
  if (type === 'money' && typeof value === 'number') return (value / minorUnits).toFixed(2);
  return String(value);
}

export function reportToCsv(result: ReportResult, labels: Record<string, string> = {}): string {
  const header = result.columns.map((c) => labels[c.labelKey] ?? c.key);
  const rows = result.rows.map((row) => result.columns.map((c) => formatCell(row[c.key] ?? null, c.type)));
  return toCsv(header, rows);
}

/**
 * When a schedule is next due, given when it last ran.
 *
 * A report that has never run is due now — otherwise creating a daily report on Monday evening
 * would quietly wait until Tuesday evening, and the author would conclude the schedule is broken.
 * Cadences are counted from the last run rather than from a wall-clock hour, so a worker that was
 * down for six hours sends one report late rather than skipping the day.
 */
export function scheduleDueAt(frequency: ReportScheduleFrequency, lastRunAt: Date | null): Date | null {
  if (frequency === 'NONE') return null;
  if (!lastRunAt) return new Date(0);
  const days = frequency === 'DAILY' ? 1 : frequency === 'WEEKLY' ? 7 : 30;
  return new Date(lastRunAt.getTime() + days * 24 * 60 * 60 * 1000);
}

export function isScheduleDue(
  frequency: ReportScheduleFrequency,
  lastRunAt: Date | null,
  now: Date,
): boolean {
  const due = scheduleDueAt(frequency, lastRunAt);
  return due !== null && due.getTime() <= now.getTime();
}
