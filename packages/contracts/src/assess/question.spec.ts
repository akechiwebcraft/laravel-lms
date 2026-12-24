import { describe, it, expect } from 'vitest';
import {
  createQuestionSchema,
  hundredthsToMarks,
  marksToHundredths,
  questionTypeSchema,
} from './question.schema';

/**
 * The per-type rules and the marks conversion are the two things in this contract that a bug
 * would make expensive later: an unanswerable question reaches candidates, and a drifting mark
 * reaches a result sheet.
 */

const base = { stem: 'What is 2 + 2?', marks: 1, negativeMarks: 0 };

function mcq(over: Record<string, unknown> = {}) {
  return {
    ...base,
    type: 'MCQ' as const,
    options: [
      { text: '3', isCorrect: false },
      { text: '4', isCorrect: true },
    ],
    ...over,
  };
}

describe('marks conversion', () => {
  it('round-trips the quarter-marks that negative marking actually uses', () => {
    for (const marks of [0, 0.25, 0.5, 1, 2.75, 4, 999.99]) {
      expect(hundredthsToMarks(marksToHundredths(marks))).toBe(marks);
    }
  });

  it('repairs binary representation rather than rejecting a legitimate value', () => {
    // 0.29 * 100 is 28.999999999999996 in IEEE-754 — a naive check would reject a normal mark.
    expect(marksToHundredths(0.29)).toBe(29);
  });

  it('refuses precision finer than a hundredth instead of rounding it away', () => {
    expect(() => marksToHundredths(0.005)).toThrow(/hundredth/);
  });
});

describe('question shape rules', () => {
  it('accepts a well-formed MCQ', () => {
    expect(createQuestionSchema.safeParse(mcq()).success).toBe(true);
  });

  it('refuses an MCQ with no correct option — every candidate would lose that mark', () => {
    const result = createQuestionSchema.safeParse(
      mcq({
        options: [
          { text: '3', isCorrect: false },
          { text: '5', isCorrect: false },
        ],
      }),
    );
    expect(result.success).toBe(false);
    expect(JSON.stringify(result)).toContain('Mark the correct answer');
  });

  it('refuses an MCQ with two correct options, and names the type that means that', () => {
    const result = createQuestionSchema.safeParse(
      mcq({
        options: [
          { text: '4', isCorrect: true },
          { text: 'four', isCorrect: true },
        ],
      }),
    );
    expect(result.success).toBe(false);
    expect(JSON.stringify(result)).toContain('multiple-select');
  });

  it('allows several correct options on an MSQ', () => {
    const result = createQuestionSchema.safeParse(
      mcq({
        type: 'MSQ',
        options: [
          { text: '4', isCorrect: true },
          { text: 'four', isCorrect: true },
        ],
      }),
    );
    expect(result.success).toBe(true);
  });

  it('requires exactly two options on a true/false question', () => {
    const three = createQuestionSchema.safeParse(
      mcq({
        type: 'TRUE_FALSE',
        options: [
          { text: 'True', isCorrect: true },
          { text: 'False', isCorrect: false },
          { text: 'Maybe', isCorrect: false },
        ],
      }),
    );
    expect(three.success).toBe(false);
  });

  it('requires an expected value on a numeric question and refuses one elsewhere', () => {
    expect(createQuestionSchema.safeParse({ ...base, type: 'NUMERIC' }).success).toBe(false);
    expect(createQuestionSchema.safeParse({ ...base, type: 'NUMERIC', numericAnswer: 4 }).success).toBe(true);
    expect(createQuestionSchema.safeParse(mcq({ numericAnswer: 4 })).success).toBe(false);
  });

  it('requires accepted answers on a short answer and refuses them elsewhere', () => {
    expect(createQuestionSchema.safeParse({ ...base, type: 'SHORT_ANSWER' }).success).toBe(false);
    expect(
      createQuestionSchema.safeParse({ ...base, type: 'SHORT_ANSWER', acceptedAnswers: ['four', '4'] })
        .success,
    ).toBe(true);
    expect(createQuestionSchema.safeParse(mcq({ acceptedAnswers: ['4'] })).success).toBe(false);
  });

  it('accepts an essay with no key at all, and refuses options on it', () => {
    expect(createQuestionSchema.safeParse({ ...base, type: 'ESSAY', marks: 10 }).success).toBe(true);
    expect(createQuestionSchema.safeParse(mcq({ type: 'ESSAY' })).success).toBe(false);
  });

  it('offers only the types the engine can score or grade', () => {
    // A type in the enum is a promise a paper can contain it (docs/02-SRS.md FR-ASM-1 lists more).
    // CODING is still absent, and not by oversight: scoring code means running it.
    expect(questionTypeSchema.options).toEqual([
      'MCQ',
      'MSQ',
      'TRUE_FALSE',
      'NUMERIC',
      'SHORT_ANSWER',
      'ORDERING',
      'MATCH',
      'FILL_BLANK',
      'ESSAY',
    ]);
    expect(createQuestionSchema.safeParse(mcq({ type: 'CODING' })).success).toBe(false);
  });

  describe('ordering and matching', () => {
    const items = [{ text: 'First' }, { text: 'Second' }, { text: 'Third' }];

    it('takes the entered order as the key, and refuses a ticked "correct" option', () => {
      expect(createQuestionSchema.safeParse({ ...base, type: 'ORDERING', options: items }).success).toBe(
        true,
      );
      expect(
        createQuestionSchema.safeParse({
          ...base,
          type: 'ORDERING',
          options: [{ text: 'First', isCorrect: true }, { text: 'Second' }],
        }).success,
      ).toBe(false);
    });

    it('needs at least two items to order', () => {
      expect(
        createQuestionSchema.safeParse({ ...base, type: 'ORDERING', options: [{ text: 'Only' }] }).success,
      ).toBe(false);
    });

    it('needs both halves of every pair on a matching question', () => {
      expect(
        createQuestionSchema.safeParse({
          ...base,
          type: 'MATCH',
          options: [
            { text: 'France', matchText: 'Paris' },
            { text: 'Japan', matchText: 'Tokyo' },
          ],
        }).success,
      ).toBe(true);
      expect(
        createQuestionSchema.safeParse({
          ...base,
          type: 'MATCH',
          options: [{ text: 'France', matchText: 'Paris' }, { text: 'Japan' }],
        }).success,
      ).toBe(false);
    });

    it('refuses a right-hand item on an ordering question, where it would mean nothing', () => {
      expect(
        createQuestionSchema.safeParse({
          ...base,
          type: 'ORDERING',
          options: [{ text: 'First', matchText: 'Nope' }, { text: 'Second' }],
        }).success,
      ).toBe(false);
    });
  });

  describe('fill in the blanks', () => {
    it('reads the gaps from the stem and wants an answer for each', () => {
      const ok = createQuestionSchema.safeParse({
        ...base,
        type: 'FILL_BLANK',
        stem: 'The capital of France is {{1}} and of Japan is {{2}}.',
        options: [
          { text: 'Paris', blankIndex: 1 },
          { text: 'Tokyo', blankIndex: 2 },
        ],
      });
      expect(ok.success).toBe(true);
    });

    it('refuses a stem with no gaps at all', () => {
      expect(
        createQuestionSchema.safeParse({ ...base, type: 'FILL_BLANK', stem: 'No gaps here', options: [] })
          .success,
      ).toBe(false);
    });

    it('refuses a gap nobody gave an answer for — every candidate would lose it', () => {
      expect(
        createQuestionSchema.safeParse({
          ...base,
          type: 'FILL_BLANK',
          stem: 'One {{1}} and two {{2}}',
          options: [{ text: 'first', blankIndex: 1 }],
        }).success,
      ).toBe(false);
    });

    it('refuses an answer for a gap the stem does not have', () => {
      expect(
        createQuestionSchema.safeParse({
          ...base,
          type: 'FILL_BLANK',
          stem: 'Only one {{1}}',
          options: [
            { text: 'first', blankIndex: 1 },
            { text: 'second', blankIndex: 2 },
          ],
        }).success,
      ).toBe(false);
    });

    it('allows several alternatives for the same gap', () => {
      expect(
        createQuestionSchema.safeParse({
          ...base,
          type: 'FILL_BLANK',
          stem: 'Spell it: {{1}}',
          options: [
            { text: 'colour', blankIndex: 1 },
            { text: 'color', blankIndex: 1 },
          ],
        }).success,
      ).toBe(true);
    });
  });
});
