import { describe, it, expect } from 'vitest';
import {
  conversionPercent,
  createLeadSchema,
  duplicatesOf,
  followUpState,
  normalizeEmail,
  normalizePhone,
  parseLeadImportCsv,
  pickAssignee,
  publicLeadSchema,
  writePipelineSchema,
  type AssignmentRuleShape,
} from './crm.schema';

/**
 * The parts of E19 that decide something a person will argue about: whether two enquiries are the
 * same person, whose enquiry it is, and whether a follow-up is late.
 */

const RULE_A = '11111111-1111-4111-8111-111111111111';
const RULE_B = '22222222-2222-4222-8222-222222222222';
const COURSE = '33333333-3333-4333-8333-333333333333';
const ANNA = 'aaaaaaaa-1111-4111-8111-111111111111';
const BEN = 'bbbbbbbb-2222-4222-8222-222222222222';
const CHRIS = 'cccccccc-3333-4333-8333-333333333333';

function rule(over: Partial<AssignmentRuleShape> = {}): AssignmentRuleShape {
  return {
    id: RULE_A,
    priority: 0,
    courseId: null,
    branchId: null,
    source: null,
    assigneeIds: [ANNA, BEN],
    isActive: true,
    cursor: 0,
    ...over,
  };
}

describe('normalisation', () => {
  it('folds case and whitespace on an email, and nothing else', () => {
    expect(normalizeEmail('  Ravi@Example.COM ')).toBe('ravi@example.com');
    // Deliberately NOT Gmail's dot/plus rules: two different providers, two different addresses.
    expect(normalizeEmail('r.avi+lms@example.com')).toBe('r.avi+lms@example.com');
    expect(normalizeEmail('   ')).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
  });

  it('reduces a phone number to its last ten digits, however it was typed', () => {
    const forms = ['+91 98765 43210', '098765 43210', '9876543210', '(+91)-98765-43210'];
    expect(new Set(forms.map(normalizePhone)).size).toBe(1);
    expect(normalizePhone('+91 98765 43210')).toBe('9876543210');
  });

  it('leaves a short number alone rather than colliding extensions', () => {
    expect(normalizePhone('2201')).toBe('2201');
    expect(normalizePhone('')).toBeNull();
  });
});

describe('duplicate detection', () => {
  const candidates = [
    { id: 'a', emailNormalized: 'ravi@x.com', phoneNormalized: null },
    { id: 'b', emailNormalized: null, phoneNormalized: '9876543210' },
    { id: 'c', emailNormalized: 'other@x.com', phoneNormalized: '1112223333' },
  ];

  it('matches on either the email or the phone, because the same person arrives by both', () => {
    const found = duplicatesOf({ emailNormalized: 'ravi@x.com', phoneNormalized: '9876543210' }, candidates);
    expect(found.map((row) => row.id).sort()).toEqual(['a', 'b']);
  });

  it('never reports a lead as its own duplicate', () => {
    const found = duplicatesOf({ id: 'a', emailNormalized: 'ravi@x.com', phoneNormalized: null }, candidates);
    expect(found).toEqual([]);
  });

  it('does not match two leads that are both missing the same field', () => {
    // Both have a null email. Null is "we do not know", not a value two people share.
    const found = duplicatesOf({ emailNormalized: null, phoneNormalized: null }, candidates);
    expect(found).toEqual([]);
  });
});

describe('assignment rules', () => {
  it('takes the first matching rule in priority order', () => {
    const choice = pickAssignee(
      [
        rule({ id: RULE_B, priority: 5, assigneeIds: [CHRIS] }),
        rule({ id: RULE_A, priority: 1, assigneeIds: [ANNA] }),
      ],
      {},
    );
    expect(choice?.assigneeId).toBe(ANNA);
  });

  it('rotates through the assignees as the cursor advances', () => {
    expect(pickAssignee([rule({ cursor: 0 })], {})?.assigneeId).toBe(ANNA);
    expect(pickAssignee([rule({ cursor: 1 })], {})?.assigneeId).toBe(BEN);
    expect(pickAssignee([rule({ cursor: 2 })], {})?.assigneeId).toBe(ANNA);
    expect(pickAssignee([rule({ cursor: 0 })], {})?.nextCursor).toBe(1);
  });

  it('treats a null field on the rule as "any"', () => {
    const specific = rule({ id: RULE_A, priority: 0, courseId: COURSE, assigneeIds: [ANNA] });
    const catchAll = rule({ id: RULE_B, priority: 1, assigneeIds: [BEN] });
    expect(pickAssignee([specific, catchAll], { courseId: COURSE })?.assigneeId).toBe(ANNA);
    expect(pickAssignee([specific, catchAll], { courseId: null })?.assigneeId).toBe(BEN);
  });

  it('skips inactive rules and rules with nobody on them', () => {
    expect(pickAssignee([rule({ isActive: false })], {})).toBeNull();
    expect(pickAssignee([rule({ assigneeIds: [] })], {})).toBeNull();
  });

  it('returns null when nothing matches, rather than picking somebody arbitrary', () => {
    expect(pickAssignee([rule({ source: 'WEB' })], { source: 'WALK_IN' })).toBeNull();
  });
});

describe('follow-up state', () => {
  const now = new Date('2026-07-27T11:00:00.000Z');

  it('separates a call due later today from one that is genuinely late', () => {
    expect(followUpState({ dueAt: '2026-07-27T17:00:00.000Z', completedAt: null }, now)).toBe('DUE_TODAY');
    // Past its time, but still today's work — not an overdue item in yesterday's pile.
    expect(followUpState({ dueAt: '2026-07-27T09:00:00.000Z', completedAt: null }, now)).toBe('DUE_TODAY');
    expect(followUpState({ dueAt: '2026-07-26T09:00:00.000Z', completedAt: null }, now)).toBe('OVERDUE');
    expect(followUpState({ dueAt: '2026-07-30T09:00:00.000Z', completedAt: null }, now)).toBe('UPCOMING');
  });

  it('reports a completed task as done however late it was', () => {
    expect(
      followUpState({ dueAt: '2026-01-01T09:00:00.000Z', completedAt: '2026-07-01T09:00:00.000Z' }, now),
    ).toBe('DONE');
  });
});

describe('conversion rate', () => {
  it('is won over closed, not won over everything', () => {
    // 3 won, 1 lost, and any number still open — the rate is 75%, and it does not fall when
    // marketing brings in fifty more enquiries nobody has worked yet.
    expect(conversionPercent(3, 1)).toBe(75);
  });

  it('is null with nothing closed, because a rate over zero decisions is not 0%', () => {
    expect(conversionPercent(0, 0)).toBeNull();
  });
});

describe('lead capture rules', () => {
  it('refuses a lead nobody could follow up', () => {
    const result = createLeadSchema.safeParse({ name: 'Ravi Kumar' });
    expect(result.success).toBe(false);
  });

  it('accepts a phone-only enquiry', () => {
    expect(createLeadSchema.safeParse({ name: 'Ravi Kumar', phone: '9876543210' }).success).toBe(true);
  });

  it('gives a public form no way to choose a stage, an owner or a source', () => {
    const parsed = publicLeadSchema.parse({
      name: 'Ravi Kumar',
      email: 'ravi@example.com',
      // All three are ignored rather than honoured — they are not in the schema at all.
      stageId: '44444444-4444-4444-8444-444444444444',
      ownerId: ANNA,
      source: 'REFERRAL',
    });
    expect(parsed).not.toHaveProperty('stageId');
    expect(parsed).not.toHaveProperty('ownerId');
    expect(parsed).not.toHaveProperty('source');
  });
});

describe('pipeline rules', () => {
  it('refuses a pipeline with no open stage for new leads to land in', () => {
    const result = writePipelineSchema.safeParse({
      name: 'Admissions',
      stages: [{ name: 'Admitted', kind: 'WON' }],
    });
    expect(result.success).toBe(false);
  });

  it('refuses two stages with the same name', () => {
    const result = writePipelineSchema.safeParse({
      name: 'Admissions',
      stages: [
        { name: 'New', kind: 'OPEN' },
        { name: 'new ', kind: 'OPEN' },
      ],
    });
    expect(result.success).toBe(false);
  });
});

describe('lead import', () => {
  it('reads a headed file in whatever column order it arrives', () => {
    const { rows, errors } = parseLeadImportCsv(
      'Phone,Full name,Email\n9876543210,Ravi Kumar,ravi@example.com\n',
    );
    expect(errors).toEqual([]);
    expect(rows[0]).toMatchObject({ name: 'Ravi Kumar', email: 'ravi@example.com', phone: '9876543210' });
  });

  it('reads a headerless file positionally', () => {
    const { rows } = parseLeadImportCsv('Ravi Kumar,ravi@example.com,9876543210');
    expect(rows[0]?.name).toBe('Ravi Kumar');
  });

  it('keeps a duplicate inside the file — that is what a marketing list looks like', () => {
    const { rows, errors } = parseLeadImportCsv(
      'name,email\nRavi Kumar,ravi@example.com\nRavi Kumar,ravi@example.com\n',
    );
    expect(rows).toHaveLength(2);
    expect(errors).toEqual([]);
  });

  it('reports bad rows by line number and keeps the rest', () => {
    const { rows, errors } = parseLeadImportCsv(
      'name,email,phone\nRavi Kumar,ravi@example.com,\n,nobody@example.com,\nAsha,not-an-email,\nBen,,9876543210\n',
    );
    expect(rows.map((row) => row.name)).toEqual(['Ravi Kumar', 'Ben']);
    expect(errors.map((error) => error.line)).toEqual([3, 4]);
  });

  it('ignores blank lines rather than calling them errors', () => {
    const { rows, errors } = parseLeadImportCsv('name,email\n\nRavi,ravi@example.com\n\n');
    expect(rows).toHaveLength(1);
    expect(errors).toEqual([]);
  });
});
