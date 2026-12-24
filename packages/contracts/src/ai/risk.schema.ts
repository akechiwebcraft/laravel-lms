import { z } from 'zod';

/**
 * Dropout risk (E26).
 *
 * This is arithmetic, not a model, and that is the design rather than a limitation. A teacher who
 * is shown a number without the facts behind it cannot judge whether it is right about *this*
 * learner — and the only useful thing a risk score can do is start a conversation that a person
 * decides the shape of. So every score here decomposes into named factors, each carrying the
 * measurement that produced it, and every score carries a confidence that says how much was
 * actually known.
 *
 * Three rules the rest of the codebase enforces around it (docs/13 §3):
 *
 *  1. **Never punitive.** No learner-facing projection reads this, and nothing is gated on it.
 *  2. **Human in the loop.** Acting on a score is logging an intervention, by a person.
 *  3. **Honest confidence.** A learner two days into a course produces LOW confidence, which is a
 *     different statement from "they are fine".
 */

export const riskBandSchema = z.enum(['LOW', 'MEDIUM', 'HIGH']);
export type RiskBand = z.infer<typeof riskBandSchema>;

export const riskConfidenceSchema = z.enum(['LOW', 'MEDIUM', 'HIGH']);
export type RiskConfidence = z.infer<typeof riskConfidenceSchema>;

/**
 * The facts a score is computed from. Every one is nullable, and null means **not known** rather
 * than zero — a course with no live classes has no attendance, and scoring that as 0% attendance
 * would mark every learner on it as at risk.
 */
export const riskSignalsSchema = z.object({
  /** Days since the learner last opened a lesson. Null when they never have. */
  daysSinceActive: z.number().int().nullable(),
  /** Days since they enrolled — the denominator that makes "slow progress" mean anything. */
  daysEnrolled: z.number().int().nonnegative(),
  /** Lessons completed as a percentage of the course. Null when the course has no lessons yet. */
  progressPercent: z.number().nullable(),
  /** Sessions attended as a percentage of those held. Null when none have been held. */
  attendancePercent: z.number().nullable(),
  /** Mean of the learner's most recent marked attempts. Null when they have sat nothing. */
  recentScorePercent: z.number().nullable(),
  /** Change in percentage points from the previous attempt to the latest. Null with fewer than two. */
  scoreTrend: z.number().nullable(),
});
export type RiskSignals = z.infer<typeof riskSignalsSchema>;

export const riskFactorSchema = z.object({
  /** A stable key the UI translates. Never a pre-composed English sentence. */
  key: z.enum(['inactive', 'slowProgress', 'lowAttendance', 'lowScores', 'fallingScores']),
  /** How many points this contributed to the score. */
  points: z.number().int(),
  /** The measurement itself, so the teacher sees the fact and not only the verdict. */
  value: z.number(),
});
export type RiskFactor = z.infer<typeof riskFactorSchema>;

export const riskAssessmentSchema = z.object({
  score: z.number().int().min(0).max(100),
  band: riskBandSchema,
  confidence: riskConfidenceSchema,
  factors: z.array(riskFactorSchema),
});
export type RiskAssessment = z.infer<typeof riskAssessmentSchema>;

/**
 * Bands. Deliberately three: a five-band scale implies a precision this arithmetic does not have.
 *
 * The thresholds are chosen so the boundaries are defensible one factor at a time. Three weeks of
 * silence is HIGH on its own, because it is. A fortnight of silence, or real progress trouble, is
 * MEDIUM on its own. A single soft signal — a week quiet, attendance a little under three
 * quarters — is LOW, because a screen that calls everybody MEDIUM is a screen nobody opens twice.
 */
export const RISK_MEDIUM_AT = 20;
export const RISK_HIGH_AT = 40;

/**
 * Score one learner.
 *
 * The weights are stated here, in one place, in the open. They are a starting point drawn from
 * what the factors mean rather than from a fit to data nobody has yet: inactivity dominates
 * because a learner who has stopped opening lessons has already left in every sense but the
 * record; attendance and marks matter and matter less; a falling trend is a small nudge, because
 * one bad paper is not a trajectory.
 *
 * When the numbers are wrong for a real institute, they are wrong *visibly* — the factors on the
 * screen say which one fired — and they are changed here rather than retrained.
 */
export function assessRisk(signals: RiskSignals): RiskAssessment {
  const factors: RiskFactor[] = [];

  const inactive = signals.daysSinceActive;
  if (inactive !== null) {
    if (inactive >= 21) factors.push({ key: 'inactive', points: 40, value: inactive });
    else if (inactive >= 14) factors.push({ key: 'inactive', points: 25, value: inactive });
    else if (inactive >= 7) factors.push({ key: 'inactive', points: 12, value: inactive });
  } else if (signals.daysEnrolled >= 7) {
    // Enrolled a week ago and has never opened a lesson. That is the clearest signal there is.
    factors.push({ key: 'inactive', points: 40, value: signals.daysEnrolled });
  }

  // Progress is only meaningful once there has been time to make some. Judging a learner three
  // days in for being 5% through is judging them for the calendar.
  if (signals.progressPercent !== null && signals.daysEnrolled >= 30) {
    if (signals.progressPercent < 25)
      factors.push({ key: 'slowProgress', points: 20, value: signals.progressPercent });
    else if (signals.progressPercent < 50 && signals.daysEnrolled >= 60) {
      factors.push({ key: 'slowProgress', points: 10, value: signals.progressPercent });
    }
  }

  if (signals.attendancePercent !== null) {
    if (signals.attendancePercent < 50) {
      factors.push({ key: 'lowAttendance', points: 20, value: signals.attendancePercent });
    } else if (signals.attendancePercent < 75) {
      factors.push({ key: 'lowAttendance', points: 10, value: signals.attendancePercent });
    }
  }

  if (signals.recentScorePercent !== null) {
    if (signals.recentScorePercent < 40) {
      factors.push({ key: 'lowScores', points: 20, value: signals.recentScorePercent });
    } else if (signals.recentScorePercent < 55) {
      factors.push({ key: 'lowScores', points: 10, value: signals.recentScorePercent });
    }
  }

  if (signals.scoreTrend !== null && signals.scoreTrend <= -15) {
    factors.push({ key: 'fallingScores', points: 10, value: signals.scoreTrend });
  }

  const score = Math.min(
    100,
    factors.reduce((total, factor) => total + factor.points, 0),
  );
  const band: RiskBand = score >= RISK_HIGH_AT ? 'HIGH' : score >= RISK_MEDIUM_AT ? 'MEDIUM' : 'LOW';

  return { score, band, confidence: riskConfidence(signals), factors };
}

/**
 * How much was actually known.
 *
 * Counted over the four independent signals — activity, progress, attendance, marks — because a
 * score built on one of them is a guess wearing a number. A learner in their first week is capped
 * at LOW whatever else is present: there has not been time for any of this to mean anything.
 */
export function riskConfidence(signals: RiskSignals): RiskConfidence {
  if (signals.daysEnrolled < 7) return 'LOW';
  const known = [
    signals.daysSinceActive,
    signals.progressPercent,
    signals.attendancePercent,
    signals.recentScorePercent,
  ].filter((value) => value !== null).length;
  if (known >= 4) return 'HIGH';
  if (known >= 2) return 'MEDIUM';
  return 'LOW';
}

/**
 * What to do about it.
 *
 * Keyed off the heaviest factor, and returned as a key the UI translates rather than a sentence,
 * so the advice can be rewritten by whoever knows the institute without a deploy. Null when there
 * is nothing to act on — a suggestion attached to a low score is noise that teaches people to
 * ignore the screen.
 */
export function recommendedIntervention(assessment: RiskAssessment): RiskFactor['key'] | null {
  if (assessment.band === 'LOW') return null;
  const dominant = [...assessment.factors].sort((a, b) => b.points - a.points)[0];
  return dominant?.key ?? null;
}

// ---- what the screens exchange ----

export const INTERVENTION_KINDS = ['CALLED', 'MESSAGED', 'MET', 'ADJUSTED', 'NOTED'] as const;
export type InterventionKind = (typeof INTERVENTION_KINDS)[number];

export const riskInterventionSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(INTERVENTION_KINDS),
  note: z.string(),
  scoreAtTime: z.number().int(),
  actedBy: z.string().uuid(),
  actedByName: z.string(),
  createdAt: z.string().datetime(),
});
export type RiskIntervention = z.infer<typeof riskInterventionSchema>;

export const learnerRiskSchema = z.object({
  id: z.string().uuid(),
  enrollmentId: z.string().uuid(),
  userId: z.string().uuid(),
  learnerName: z.string(),
  courseId: z.string().uuid(),
  courseTitle: z.string(),
  score: z.number().int(),
  band: riskBandSchema,
  confidence: riskConfidenceSchema,
  factors: z.array(riskFactorSchema),
  signals: riskSignalsSchema,
  /** The suggestion, as a key. Null when the band is LOW. */
  recommendation: riskFactorSchema.shape.key.nullable(),
  computedAt: z.string().datetime(),
  interventions: z.array(riskInterventionSchema),
});
export type LearnerRisk = z.infer<typeof learnerRiskSchema>;

export const learnerRiskListSchema = z.object({
  items: z.array(learnerRiskSchema),
  /** When the last pass ran. Null before the first one — the screen says so rather than "0 at risk". */
  lastComputedAt: z.string().datetime().nullable(),
});
export type LearnerRiskList = z.infer<typeof learnerRiskListSchema>;

export const logInterventionSchema = z.object({
  kind: z.enum(INTERVENTION_KINDS),
  note: z.string().trim().min(1).max(500),
});
export type LogInterventionDto = z.infer<typeof logInterventionSchema>;
