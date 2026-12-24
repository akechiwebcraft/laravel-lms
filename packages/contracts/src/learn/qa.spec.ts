import { describe, expect, it } from 'vitest';
import {
  ANSWER_MAX_LENGTH,
  QUESTION_MAX_LENGTH,
  askQuestionSchema,
  postAnswerSchema,
  qaInboxStatusSchema,
  resolveQuestionSchema,
} from './qa.schema';

describe('askQuestionSchema', () => {
  it('accepts a trimmed, non-empty body', () => {
    expect(askQuestionSchema.parse({ body: '  How does this work?  ' }).body).toBe('How does this work?');
  });

  it('rejects an empty or whitespace-only body', () => {
    expect(askQuestionSchema.safeParse({ body: '' }).success).toBe(false);
    expect(askQuestionSchema.safeParse({ body: '   ' }).success).toBe(false);
  });

  it('rejects a body past the question length cap', () => {
    expect(askQuestionSchema.safeParse({ body: 'a'.repeat(QUESTION_MAX_LENGTH + 1) }).success).toBe(false);
  });
});

describe('postAnswerSchema', () => {
  it('allows a longer answer than a question', () => {
    expect(ANSWER_MAX_LENGTH).toBeGreaterThan(QUESTION_MAX_LENGTH);
    expect(postAnswerSchema.safeParse({ body: 'a'.repeat(ANSWER_MAX_LENGTH) }).success).toBe(true);
    expect(postAnswerSchema.safeParse({ body: 'a'.repeat(ANSWER_MAX_LENGTH + 1) }).success).toBe(false);
  });
});

describe('resolveQuestionSchema', () => {
  it('requires an explicit boolean', () => {
    expect(resolveQuestionSchema.parse({ resolved: true }).resolved).toBe(true);
    expect(resolveQuestionSchema.safeParse({ resolved: 'yes' }).success).toBe(false);
    expect(resolveQuestionSchema.safeParse({}).success).toBe(false);
  });
});

describe('qaInboxStatusSchema', () => {
  it('defaults to open and accepts only open|all', () => {
    expect(qaInboxStatusSchema.parse(undefined)).toBe('open');
    expect(qaInboxStatusSchema.parse('all')).toBe('all');
    expect(qaInboxStatusSchema.safeParse('resolved').success).toBe(false);
  });
});
