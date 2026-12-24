import { describe, expect, it } from 'vitest';
import {
  MAX_VALUE_BYTES,
  customFieldsSchema,
  customFieldsWithinLimits,
  updateCustomFieldSchema,
  writeCustomFieldSchema,
  type CustomFieldDefinition,
} from './custom-fields.schema';
import { matchingRule, writeApprovalRuleSchema } from './approval.schema';

function def(over: Partial<CustomFieldDefinition> = {}): CustomFieldDefinition {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    entity: 'LEAD',
    key: 'board',
    label: 'Board',
    kind: 'TEXT',
    helpText: null,
    required: false,
    options: [],
    validation: {},
    position: 0,
    archived: false,
    ...over,
  };
}

describe('compiling a tenant’s fields', () => {
  it('rejects a key nobody defined rather than storing it', () => {
    const schema = customFieldsSchema([def()]);
    expect(schema.safeParse({ board: 'CBSE' }).success).toBe(true);
    // A passthrough here would turn the column into a junk drawer no form can render.
    expect(schema.safeParse({ board: 'CBSE', mystery: 'x' }).success).toBe(false);
  });

  it('enforces required, and leaves optional fields optional', () => {
    expect(customFieldsSchema([def({ required: true })]).safeParse({}).success).toBe(false);
    expect(customFieldsSchema([def()]).safeParse({}).success).toBe(true);
  });

  it('stops accepting new values for an archived field', () => {
    const schema = customFieldsSchema([def({ archived: true })]);
    // Archived means "no new values", not "unreadable" — reads use no schema at all.
    expect(schema.safeParse({ board: 'CBSE' }).success).toBe(false);
    expect(schema.safeParse({}).success).toBe(true);
  });

  it('holds each kind to its own shape', () => {
    expect(customFieldsSchema([def({ kind: 'NUMBER', key: 'seats' })]).safeParse({ seats: 40 }).success).toBe(
      true,
    );
    expect(
      customFieldsSchema([def({ kind: 'NUMBER', key: 'seats' })]).safeParse({ seats: '40' }).success,
    ).toBe(false);
    expect(
      customFieldsSchema([def({ kind: 'DATE', key: 'sat' })]).safeParse({ sat: '2026-07-28' }).success,
    ).toBe(true);
    expect(
      customFieldsSchema([def({ kind: 'DATE', key: 'sat' })]).safeParse({ sat: '28/07/2026' }).success,
    ).toBe(false);
    expect(
      customFieldsSchema([def({ kind: 'EMAIL', key: 'alt' })]).safeParse({ alt: 'not-an-email' }).success,
    ).toBe(false);
  });

  it('applies a number field’s own bounds', () => {
    const schema = customFieldsSchema([
      def({ kind: 'NUMBER', key: 'seats', validation: { min: 1, max: 60 } }),
    ]);
    expect(schema.safeParse({ seats: 0 }).success).toBe(false);
    expect(schema.safeParse({ seats: 61 }).success).toBe(false);
    expect(schema.safeParse({ seats: 30 }).success).toBe(true);
  });

  it('limits a choice field to its own options', () => {
    const schema = customFieldsSchema([
      def({
        kind: 'SELECT',
        key: 'stream',
        options: [
          { value: 'science', label: 'Science' },
          { value: 'arts', label: 'Arts' },
        ],
      }),
    ]);
    expect(schema.safeParse({ stream: 'science' }).success).toBe(true);
    expect(schema.safeParse({ stream: 'commerce' }).success).toBe(false);
  });
});

describe('defining a field', () => {
  it('refuses a key that is not a usable JSONB key', () => {
    expect(
      writeCustomFieldSchema.safeParse({ entity: 'LEAD', key: 'Board Name', label: 'Board', kind: 'TEXT' })
        .success,
    ).toBe(false);
    expect(
      writeCustomFieldSchema.safeParse({ entity: 'LEAD', key: 'board.name', label: 'Board', kind: 'TEXT' })
        .success,
    ).toBe(false);
    expect(
      writeCustomFieldSchema.safeParse({ entity: 'LEAD', key: 'board_name', label: 'Board', kind: 'TEXT' })
        .success,
    ).toBe(true);
  });

  it('refuses a choice field with no options, and options on a field that is not a choice', () => {
    expect(
      writeCustomFieldSchema.safeParse({ entity: 'LEAD', key: 'stream', label: 'Stream', kind: 'SELECT' })
        .success,
    ).toBe(false);
    expect(
      writeCustomFieldSchema.safeParse({
        entity: 'LEAD',
        key: 'note',
        label: 'Note',
        kind: 'TEXT',
        options: [{ value: 'a', label: 'A' }],
      }).success,
    ).toBe(false);
  });

  it('refuses two options that share a value', () => {
    expect(
      writeCustomFieldSchema.safeParse({
        entity: 'LEAD',
        key: 'stream',
        label: 'Stream',
        kind: 'SELECT',
        options: [
          { value: 'science', label: 'Science' },
          { value: 'science', label: 'Sciences' },
        ],
      }).success,
    ).toBe(false);
  });

  it('does not let a key or a kind be edited after creation', () => {
    const parsed = updateCustomFieldSchema.safeParse({ label: 'Board', archived: false });
    expect(parsed.success).toBe(true);
    // Renaming the key would orphan every value stored under the old one, so it is not a field
    // on the update shape at all.
    expect(Object.keys(parsed.success ? parsed.data : {})).not.toContain('key');
  });
});

describe('the size guard', () => {
  it('names the field that is too big, and reports a row that is too big with no field', () => {
    const big = 'x'.repeat(MAX_VALUE_BYTES + 10);
    expect(customFieldsWithinLimits({ notes: big })).toEqual({ ok: false, key: 'notes' });

    const many = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [`f${i}`, 'y'.repeat(MAX_VALUE_BYTES - 100)]),
    );
    expect(customFieldsWithinLimits(many)).toEqual({ ok: false, key: null });
    expect(customFieldsWithinLimits({ board: 'CBSE' })).toEqual({ ok: true });
  });
});

describe('choosing an approval chain', () => {
  const rules = [
    { id: 'long', condition: { minHalfDays: 6 }, priority: 10, isActive: true },
    { id: 'any', condition: {}, priority: 100, isActive: true },
  ];

  it('takes the first match in priority order, so a specific rule beats the catch-all', () => {
    expect(matchingRule(rules, { halfDays: 10 })?.id).toBe('long');
    expect(matchingRule(rules, { halfDays: 2 })?.id).toBe('any');
  });

  it('ignores an inactive rule', () => {
    const off = [{ ...rules[0]!, isActive: false }, rules[1]!];
    expect(matchingRule(off, { halfDays: 10 })?.id).toBe('any');
  });

  it('answers null when nothing matches, which is the pre-chain behaviour rather than an error', () => {
    expect(
      matchingRule([{ id: 'long', condition: { minHalfDays: 6 }, priority: 10, isActive: true }], {
        halfDays: 2,
      }),
    ).toBeNull();
  });

  it('refuses a named-person step with nobody named', () => {
    expect(
      writeApprovalRuleSchema.safeParse({
        subject: 'LEAVE_REQUEST',
        name: 'Long leave',
        steps: [{ approverKind: 'USER', label: 'The principal' }],
      }).success,
    ).toBe(false);
  });
});
