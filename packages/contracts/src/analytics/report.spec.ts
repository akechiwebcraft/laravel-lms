import { describe, it, expect } from 'vitest';
import {
  formatCell,
  isScheduleDue,
  REPORT_ENTITIES,
  reportColumn,
  reportToCsv,
  writeReportSchema,
} from './report.schema';

/**
 * The parts of E20 that decide something: what a report is allowed to ask for, and when a
 * schedule is late.
 */

const BASE = {
  name: 'Enrolments this term',
  entity: 'enrollments',
  columns: ['learnerName', 'status'],
};

describe('the reportable-entity registry', () => {
  it('names a real permission for every entity, so no report is its own authority', () => {
    for (const entity of REPORT_ENTITIES) {
      expect(entity.permission).toMatch(/^[a-z]+\.[a-z]+\.[a-z]+$/);
    }
  });

  it('never marks a column read across a relation as filterable', () => {
    // Filtering a joined column would be applied after the row cap, i.e. to some of the data.
    expect(reportColumn('enrollments', 'courseTitle')?.filterable).toBe(false);
    expect(reportColumn('enrollments', 'status')?.filterable).toBe(true);
  });
});

describe('report validation', () => {
  it('accepts a plain list', () => {
    expect(writeReportSchema.safeParse(BASE).success).toBe(true);
  });

  it('refuses an unknown subject and an unknown column', () => {
    expect(writeReportSchema.safeParse({ ...BASE, entity: 'salaries' }).success).toBe(false);
    expect(writeReportSchema.safeParse({ ...BASE, columns: ['ssn'] }).success).toBe(false);
  });

  it('refuses a filter on a column the registry does not allow filtering', () => {
    const result = writeReportSchema.safeParse({
      ...BASE,
      filters: [{ column: 'courseTitle', op: 'eq', value: 'Physics' }],
    });
    expect(result.success).toBe(false);
  });

  it('refuses a filter with no value, rather than reading it as a null test', () => {
    expect(writeReportSchema.safeParse({ ...BASE, filters: [{ column: 'status', op: 'eq' }] }).success).toBe(
      false,
    );
    expect(
      writeReportSchema.safeParse({ ...BASE, filters: [{ column: 'completedAt', op: 'is_null' }] }).success,
    ).toBe(true);
  });

  it('refuses "contains" on a date', () => {
    const result = writeReportSchema.safeParse({
      ...BASE,
      filters: [{ column: 'enrolledAt', op: 'contains', value: '2026' }],
    });
    expect(result.success).toBe(false);
  });

  it('refuses a grouped report with nothing measured, and a measure with nothing to group by', () => {
    expect(writeReportSchema.safeParse({ ...BASE, groupBy: 'status' }).success).toBe(false);
    expect(writeReportSchema.safeParse({ ...BASE, aggregations: [{ fn: 'count' }] }).success).toBe(false);
    expect(
      writeReportSchema.safeParse({ ...BASE, groupBy: 'status', aggregations: [{ fn: 'count' }] }).success,
    ).toBe(true);
  });

  it('refuses summing a column that is not a number', () => {
    const result = writeReportSchema.safeParse({
      ...BASE,
      groupBy: 'status',
      aggregations: [{ fn: 'sum', column: 'learnerName' }],
    });
    expect(result.success).toBe(false);
  });

  it('refuses a schedule with nobody to send it to', () => {
    expect(writeReportSchema.safeParse({ ...BASE, scheduleFrequency: 'DAILY' }).success).toBe(false);
    expect(
      writeReportSchema.safeParse({
        ...BASE,
        scheduleFrequency: 'DAILY',
        scheduleRecipients: ['office@example.com'],
      }).success,
    ).toBe(true);
  });
});

describe('cells and CSV', () => {
  it('divides money by its minor units and nothing else', () => {
    expect(formatCell(125000, 'money')).toBe('1250.00');
    expect(formatCell(125000, 'number')).toBe('125000');
    expect(formatCell(null, 'money')).toBe('');
  });

  it('writes a header from the labels it is given and leaves blanks blank', () => {
    const csv = reportToCsv(
      {
        columns: [
          { key: 'name', labelKey: 'reports.columns.name', type: 'string' },
          { key: 'amountMinor', labelKey: 'reports.columns.amountMinor', type: 'money' },
        ],
        rows: [
          { name: 'Ravi, Kumar', amountMinor: 50000 },
          { name: 'Asha', amountMinor: null },
        ],
        rowCount: 2,
        truncated: false,
        generatedAt: '2026-07-27T00:00:00.000Z',
      },
      { 'reports.columns.name': 'Name', 'reports.columns.amountMinor': 'Amount' },
    );
    expect(csv).toBe('Name,Amount\r\n"Ravi, Kumar",500.00\r\nAsha,\r\n');
  });
});

describe('schedules', () => {
  const now = new Date('2026-07-27T09:00:00.000Z');

  it('treats a report that has never run as due, so the first send is not a day late', () => {
    expect(isScheduleDue('DAILY', null, now)).toBe(true);
  });

  it('counts from the last run rather than a wall-clock hour', () => {
    expect(isScheduleDue('DAILY', new Date('2026-07-26T08:00:00.000Z'), now)).toBe(true);
    expect(isScheduleDue('DAILY', new Date('2026-07-26T22:00:00.000Z'), now)).toBe(false);
    expect(isScheduleDue('WEEKLY', new Date('2026-07-26T22:00:00.000Z'), now)).toBe(false);
  });

  it('is never due when there is no schedule', () => {
    expect(isScheduleDue('NONE', null, now)).toBe(false);
  });
});
