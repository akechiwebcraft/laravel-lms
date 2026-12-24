import { describe, expect, it } from 'vitest';
import { assessRisk, recommendedIntervention, riskConfidence, type RiskSignals } from './risk.schema';
import { nextAndSkipped, splitMastery, topicMastery } from '../learn/path.schema';

const base: RiskSignals = {
  daysSinceActive: 1,
  daysEnrolled: 90,
  progressPercent: 80,
  attendancePercent: 95,
  recentScorePercent: 78,
  scoreTrend: 2,
};

describe('the risk score', () => {
  it('leaves a learner who is doing fine alone', () => {
    const result = assessRisk(base);
    expect(result.score).toBe(0);
    expect(result.band).toBe('LOW');
    expect(result.factors).toEqual([]);
    expect(recommendedIntervention(result)).toBeNull();
  });

  it('says which facts produced it, not only the number', () => {
    const result = assessRisk({ ...base, daysSinceActive: 30, attendancePercent: 40 });
    expect(result.factors.map((f) => f.key).sort()).toEqual(['inactive', 'lowAttendance']);
    // The measurement travels with the factor: 30 days, 40 per cent.
    expect(result.factors.find((f) => f.key === 'inactive')?.value).toBe(30);
    expect(result.band).toBe('HIGH');
  });

  it('calls three weeks of silence high risk on its own, and one soft signal low', () => {
    expect(assessRisk({ ...base, daysSinceActive: 22 }).band).toBe('HIGH');
    expect(assessRisk({ ...base, daysSinceActive: 8 }).band).toBe('LOW');
    expect(assessRisk({ ...base, attendancePercent: 70 }).band).toBe('LOW');
  });

  it('treats never having started as the clearest signal there is — but only after a week', () => {
    expect(assessRisk({ ...base, daysSinceActive: null, daysEnrolled: 3 }).factors).toEqual([]);
    expect(
      assessRisk({ ...base, daysSinceActive: null, daysEnrolled: 30 }).factors.map((f) => f.key),
    ).toContain('inactive');
  });

  it('does not judge slow progress before there has been time to make some', () => {
    const early = assessRisk({ ...base, progressPercent: 5, daysEnrolled: 10 });
    expect(early.factors.map((f) => f.key)).not.toContain('slowProgress');

    const later = assessRisk({ ...base, progressPercent: 5, daysEnrolled: 45 });
    expect(later.factors.map((f) => f.key)).toContain('slowProgress');
  });

  it('reads a missing signal as unknown rather than as zero', () => {
    // A course with no live classes has no attendance. Scoring that as 0% would put every
    // learner on it at risk, which is the bug this nullability exists to prevent.
    const result = assessRisk({ ...base, attendancePercent: null });
    expect(result.factors.map((f) => f.key)).not.toContain('lowAttendance');
  });

  it('recommends against the heaviest factor, not the first one found', () => {
    const result = assessRisk({ ...base, daysSinceActive: 25, attendancePercent: 60 });
    expect(recommendedIntervention(result)).toBe('inactive');
  });
});

describe('confidence', () => {
  it('is low in the first week whatever else is known', () => {
    expect(riskConfidence({ ...base, daysEnrolled: 2 })).toBe('LOW');
  });

  it('rises with the number of independent signals', () => {
    expect(riskConfidence(base)).toBe('HIGH');
    expect(riskConfidence({ ...base, attendancePercent: null, recentScorePercent: null })).toBe('MEDIUM');
    expect(
      riskConfidence({
        ...base,
        daysSinceActive: null,
        progressPercent: null,
        attendancePercent: null,
      }),
    ).toBe('LOW');
  });
});

describe('mastery by topic', () => {
  const rows = [
    { tags: ['algebra'], awarded: 100, marks: 100 },
    { tags: ['algebra'], awarded: 0, marks: 100 },
    { tags: ['algebra'], awarded: 50, marks: 100 },
    { tags: ['geometry'], awarded: 0, marks: 100 },
  ];

  it('ignores a topic with too few answers to mean anything', () => {
    const result = topicMastery(rows);
    // Geometry has one answer. One answer is not a measurement.
    expect(result.map((t) => t.topic)).toEqual(['algebra']);
    expect(result[0]).toMatchObject({ accuracy: 50, answered: 3 });
  });

  it('weights by marks, so a hard question cannot be buried under easy ones', () => {
    const result = topicMastery([
      { tags: ['physics'], awarded: 10, marks: 10 },
      { tags: ['physics'], awarded: 10, marks: 10 },
      { tags: ['physics'], awarded: 0, marks: 80 },
    ]);
    // Two out of three questions right, but only 20 of 100 marks. The honest reading is 20%.
    expect(result[0]?.accuracy).toBe(20);
  });

  it('floors a negatively-marked answer at zero rather than reporting below-zero mastery', () => {
    const result = topicMastery([
      { tags: ['chem'], awarded: -25, marks: 100 },
      { tags: ['chem'], awarded: 100, marks: 100 },
      { tags: ['chem'], awarded: 100, marks: 100 },
    ]);
    expect(result[0]?.accuracy).toBe(67);
  });

  it('splits into what to revise and what to be told they know', () => {
    const { weak, strong } = splitMastery([
      { topic: 'algebra', accuracy: 30, answered: 5 },
      { topic: 'geometry', accuracy: 90, answered: 5 },
      { topic: 'calculus', accuracy: 70, answered: 5 },
    ]);
    expect(weak.map((t) => t.topic)).toEqual(['algebra']);
    expect(strong.map((t) => t.topic)).toEqual(['geometry']);
  });
});

describe('the next lesson', () => {
  const lessons = [{ lessonId: 'l1' }, { lessonId: 'l2' }, { lessonId: 'l3' }, { lessonId: 'l4' }];

  it('is the first unfinished one in course order', () => {
    const { next } = nextAndSkipped(lessons, new Set(['l1']));
    expect(next?.lessonId).toBe('l2');
  });

  it('counts as skipped only what was left behind, not the rest of the course', () => {
    // Finished 1 and 3. Lesson 2 was jumped; lesson 4 is simply the future.
    const { skipped } = nextAndSkipped(lessons, new Set(['l1', 'l3']));
    expect(skipped.map((l) => l.lessonId)).toEqual(['l2']);
  });

  it('has nothing next once the course is finished', () => {
    const { next, skipped } = nextAndSkipped(lessons, new Set(['l1', 'l2', 'l3', 'l4']));
    expect(next).toBeNull();
    expect(skipped).toEqual([]);
  });
});
