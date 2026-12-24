import { describe, it, expect } from 'vitest';
import {
  attemptScore,
  finalScore,
  itemDifficulty,
  itemDiscrimination,
  itemFlags,
  scorePercent,
  scoreQuestion,
} from './evaluation.schema';

/**
 * The scoring rules decide what a candidate is told they earned. Every branch here is a claim
 * about fairness — that silence is not punished, that a near-miss is not quietly accepted, that a
 * total is never reported while part of it is unknown — so every branch is tested.
 *
 * Marks are integer hundredths throughout, as everywhere in this module.
 */

const mcq = {
  type: 'MCQ' as const,
  marks: 200,
  negativeMarks: 50,
  numericAnswer: null,
  numericTolerance: null,
  acceptedAnswers: [],
  selectedOptionIds: [] as string[],
  textAnswer: null as string | null,
  numericResponse: null as number | null,
  options: [
    { id: 'a', isCorrect: false },
    { id: 'b', isCorrect: true },
  ],
};

describe('scoreQuestion', () => {
  it('awards the full marks for the right option and deducts only when negative marking is on', () => {
    expect(scoreQuestion({ ...mcq, selectedOptionIds: ['b'] }, true)).toBe(200);
    expect(scoreQuestion({ ...mcq, selectedOptionIds: ['a'] }, true)).toBe(-50);
    expect(scoreQuestion({ ...mcq, selectedOptionIds: ['a'] }, false)).toBe(0);
  });

  it('never penalises an unanswered question — negative marking punishes a wrong answer, not silence', () => {
    expect(scoreQuestion(mcq, true)).toBe(0);
  });

  it('marks MSQ all-or-nothing, in both directions', () => {
    const msq = {
      ...mcq,
      type: 'MSQ' as const,
      options: [
        { id: 'a', isCorrect: true },
        { id: 'b', isCorrect: true },
        { id: 'c', isCorrect: false },
      ],
    };
    expect(scoreQuestion({ ...msq, selectedOptionIds: ['a', 'b'] }, true)).toBe(200);
    // Right as far as it goes is still not right: partial credit needs a policy the paper cannot express.
    expect(scoreQuestion({ ...msq, selectedOptionIds: ['a'] }, true)).toBe(-50);
    expect(scoreQuestion({ ...msq, selectedOptionIds: ['a', 'b', 'c'] }, true)).toBe(-50);
  });

  it('accepts a numeric answer inside its tolerance and nothing outside it', () => {
    const numeric = {
      ...mcq,
      type: 'NUMERIC' as const,
      options: [],
      numericAnswer: 314,
      numericTolerance: 5,
    };
    expect(scoreQuestion({ ...numeric, numericResponse: 316 }, true)).toBe(200);
    expect(scoreQuestion({ ...numeric, numericResponse: 309 }, true)).toBe(200);
    expect(scoreQuestion({ ...numeric, numericResponse: 320 }, true)).toBe(-50);
    // Zero is an answer, so it is marked rather than treated as blank.
    expect(scoreQuestion({ ...numeric, numericResponse: 0 }, false)).toBe(0);
  });

  it('compares short answers case-insensitively on trimmed text, and does not guess', () => {
    const short = {
      ...mcq,
      type: 'SHORT_ANSWER' as const,
      options: [],
      acceptedAnswers: ['Paris', 'paris, france'],
    };
    expect(scoreQuestion({ ...short, textAnswer: '  PARIS ' }, true)).toBe(200);
    expect(scoreQuestion({ ...short, textAnswer: 'Paris, France' }, true)).toBe(200);
    // A near-miss is a judgement call, and this function returns marks, not opinions.
    expect(scoreQuestion({ ...short, textAnswer: 'Pariss' }, true)).toBe(-50);
  });

  it('leaves an essay for a person', () => {
    expect(
      scoreQuestion({ ...mcq, type: 'ESSAY', options: [], textAnswer: 'A long answer' }, true),
    ).toBeNull();
  });

  describe('ordering and matching', () => {
    // Both types score by the same rule: the answer is a sequence of option ids, and the correct
    // sequence is the options in `position` order.
    const sequence = {
      ...mcq,
      type: 'ORDERING' as const,
      options: [
        { id: 'a', isCorrect: false, position: 0 },
        { id: 'b', isCorrect: false, position: 1 },
        { id: 'c', isCorrect: false, position: 2 },
      ],
    };

    it('awards the marks only for the exact sequence', () => {
      expect(scoreQuestion({ ...sequence, selectedOptionIds: ['a', 'b', 'c'] }, true)).toBe(200);
      expect(scoreQuestion({ ...sequence, selectedOptionIds: ['a', 'c', 'b'] }, true)).toBe(-50);
    });

    it('is all-or-nothing, like MSQ and for the same reason', () => {
      // Two of three in the right place is still wrong: partial credit for a sequence needs a
      // policy the paper cannot express.
      expect(scoreQuestion({ ...sequence, selectedOptionIds: ['b', 'a', 'c'] }, false)).toBe(0);
    });

    it('refuses a short sequence rather than marking the prefix', () => {
      expect(scoreQuestion({ ...sequence, selectedOptionIds: ['a', 'b'] }, false)).toBe(0);
    });

    it('scores a matching question by exactly the same rule', () => {
      const match = { ...sequence, type: 'MATCH' as const };
      expect(scoreQuestion({ ...match, selectedOptionIds: ['a', 'b', 'c'] }, false)).toBe(200);
      expect(scoreQuestion({ ...match, selectedOptionIds: ['c', 'b', 'a'] }, false)).toBe(0);
    });

    it('scores an untouched sequence question zero, never a penalty', () => {
      expect(scoreQuestion({ ...sequence, selectedOptionIds: [] }, true)).toBe(0);
    });
  });

  describe('fill in the blanks', () => {
    const blanks = {
      ...mcq,
      type: 'FILL_BLANK' as const,
      selectedOptionIds: [],
      options: [
        { id: 'b1a', isCorrect: false, position: 1, text: 'Paris' },
        { id: 'b2a', isCorrect: false, position: 2, text: 'colour' },
        { id: 'b2b', isCorrect: false, position: 2, text: 'color' },
      ],
    };

    it('wants every gap right', () => {
      expect(scoreQuestion({ ...blanks, blankResponses: ['Paris', 'colour'] }, true)).toBe(200);
      expect(scoreQuestion({ ...blanks, blankResponses: ['Paris', 'wrong'] }, true)).toBe(-50);
    });

    it('accepts any alternative recorded for a gap, trimmed and case-insensitively', () => {
      expect(scoreQuestion({ ...blanks, blankResponses: [' paris ', 'COLOR'] }, false)).toBe(200);
    });

    it('treats a left-blank gap as wrong, and an untouched question as unanswered', () => {
      expect(scoreQuestion({ ...blanks, blankResponses: ['Paris', ''] }, true)).toBe(-50);
      expect(scoreQuestion({ ...blanks, blankResponses: ['', ''] }, true)).toBe(0);
    });
  });
});

describe('attemptScore', () => {
  it('sums what was awarded', () => {
    expect(attemptScore([200, 100, 0])).toBe(300);
  });

  it('floors at zero — no exam board reports a negative total', () => {
    expect(attemptScore([-50, -50])).toBe(0);
  });

  it('is null while any question is unmarked', () => {
    expect(attemptScore([200, null])).toBeNull();
  });
});

describe('scorePercent', () => {
  it('rounds to one decimal', () => {
    expect(scorePercent(200, 300)).toBe(66.7);
    expect(scorePercent(0, 300)).toBe(0);
  });

  it('has no answer for a paper worth nothing', () => {
    expect(scorePercent(0, 0)).toBeNull();
  });
});

describe('finalScore', () => {
  const attempts = [
    { attemptNo: 1, score: 300 },
    { attemptNo: 2, score: 100 },
  ];

  it('applies the paper’s policy', () => {
    expect(finalScore('BEST', attempts)).toBe(300);
    expect(finalScore('LAST', attempts)).toBe(100);
    expect(finalScore('AVERAGE', attempts)).toBe(200);
  });

  it('refuses to answer while any counted attempt is unmarked', () => {
    // BEST could flip the moment the missing mark arrives, so a number now would be a guess.
    expect(finalScore('BEST', [...attempts, { attemptNo: 3, score: null }])).toBeNull();
  });

  it('has nothing to report when nothing was sat', () => {
    expect(finalScore('BEST', [])).toBeNull();
  });
});

// FR-ASM-11.
describe('itemDifficulty', () => {
  it('is the mean proportion of the item’s marks earned — higher means easier', () => {
    // Three candidates out of four got it right, on a 200-hundredth item.
    expect(itemDifficulty([200, 200, 200, 0], 200)).toBe(0.75);
  });

  it('counts the people who left it blank, because an item nobody dared is a hard item', () => {
    expect(itemDifficulty([200, 0, 0, 0], 200)).toBe(0.25);
  });

  it('floors at zero so negative marking cannot push difficulty below the scale', () => {
    expect(itemDifficulty([-50, -50], 200)).toBe(0);
  });

  it('has no answer with no marks awarded anywhere, or a zero-mark item', () => {
    expect(itemDifficulty([null, null], 200)).toBeNull();
    expect(itemDifficulty([100], 0)).toBeNull();
  });
});

describe('itemDiscrimination', () => {
  /** Twelve sittings, ranked by total; `hit` says whether they got this item. */
  const rows = (hits: boolean[]) =>
    hits.map((hit, index) => ({ total: 1000 - index * 10, awarded: hit ? 200 : 0 }));

  it('is positive when the strong candidates got it and the weak ones did not', () => {
    const result = itemDiscrimination(
      rows([true, true, true, true, true, true, false, false, false, false, false, false]),
      200,
    );
    expect(result).toBe(1);
  });

  it('is negative when the weak candidates did better on it — the mis-keyed shape', () => {
    const result = itemDiscrimination(
      rows([false, false, false, false, false, false, true, true, true, true, true, true]),
      200,
    );
    expect(result).toBe(-1);
  });

  it('is nothing at all below the minimum, rather than a number built from two scripts', () => {
    expect(itemDiscrimination(rows([true, false, true, false]), 200)).toBeNull();
  });
});

describe('itemFlags', () => {
  const options = [
    { isCorrect: true, chosen: 5 },
    { isCorrect: false, chosen: 2 },
  ];

  it('leads with negative discrimination, the most serious thing an item can show', () => {
    const flags = itemFlags({ difficultyIndex: 0.1, discriminationIndex: -0.4, attempted: 10, options });
    expect(flags[0]).toBe('NEGATIVE_DISCRIMINATION');
    expect(flags).toContain('TOO_HARD');
  });

  it('names a distractor nobody chose, and one that beat the key', () => {
    expect(
      itemFlags({
        difficultyIndex: 0.5,
        discriminationIndex: 0.3,
        attempted: 10,
        options: [
          { isCorrect: true, chosen: 3 },
          { isCorrect: false, chosen: 7 },
          { isCorrect: false, chosen: 0 },
        ],
      }),
    ).toEqual(expect.arrayContaining(['DEAD_DISTRACTOR', 'POPULAR_DISTRACTOR']));
  });

  it('says nothing about a healthy item', () => {
    expect(itemFlags({ difficultyIndex: 0.6, discriminationIndex: 0.4, attempted: 10, options })).toEqual([]);
  });

  it('says nothing about distractors when nobody answered — zero chosen is not a dead option yet', () => {
    expect(itemFlags({ difficultyIndex: null, discriminationIndex: null, attempted: 0, options })).toEqual(
      [],
    );
  });
});
