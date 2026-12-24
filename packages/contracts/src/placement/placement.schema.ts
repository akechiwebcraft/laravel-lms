import { z } from 'zod';
import { currencySchema } from '../common/money';

/**
 * Placements and interviews (E22, FR-PLC-1/2, FR-INT-1/3/4).
 *
 * Two ideas do most of the work here.
 *
 * The **funnel is an order**, and a stage is how far someone got. REJECTED and WITHDRAWN sit
 * outside that order deliberately: a candidate rejected after their final interview *did* reach
 * the interview stage, and a funnel that erased them would report a conversion rate the placement
 * cell could not reconcile with the people it actually met.
 *
 * A **panel's verdict is computed, never typed.** Each panellist files their own scorecard of
 * competencies and weights; the aggregate is the weighted mean of those lines, exactly as an
 * assignment's total is its rubric (E14) and an invoice's total is its lines (E18). Nobody gets
 * to write a summary score that the individual marks do not support.
 */

export const jobPostStatusSchema = z.enum(['DRAFT', 'OPEN', 'CLOSED']);
export type JobPostStatus = z.infer<typeof jobPostStatusSchema>;

export const placementStageSchema = z.enum([
  'APPLIED',
  'SHORTLISTED',
  'INTERVIEWED',
  'OFFERED',
  'JOINED',
  'REJECTED',
  'WITHDRAWN',
]);
export type PlacementStage = z.infer<typeof placementStageSchema>;

/** The funnel, in order. Anything not in this list is an exit, not a step. */
export const FUNNEL_ORDER = ['APPLIED', 'SHORTLISTED', 'INTERVIEWED', 'OFFERED', 'JOINED'] as const;
export type FunnelStage = (typeof FUNNEL_ORDER)[number];

export const interviewModeSchema = z.enum(['ONLINE', 'IN_PERSON', 'PHONE']);
export type InterviewMode = z.infer<typeof interviewModeSchema>;

export const interviewStatusSchema = z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']);
export type InterviewStatus = z.infer<typeof interviewStatusSchema>;

export const recommendationSchema = z.enum(['STRONG_YES', 'YES', 'NO', 'STRONG_NO']);
export type HiringRecommendation = z.infer<typeof recommendationSchema>;

export const SCORE_MIN = 1;
export const SCORE_MAX = 5;

// ---- job posts ----

export const jobPostSchema = z.object({
  id: z.string().uuid(),
  driveId: z.string().uuid().nullable(),
  driveName: z.string().nullable(),
  company: z.string(),
  title: z.string(),
  description: z.string().nullable(),
  location: z.string().nullable(),
  /** Integer minor units and an explicit currency, like every other amount in this product. */
  ctcMinor: z.number().int().nullable(),
  currency: z.string(),
  minPercent: z.number().int().nullable(),
  eligibleCourseIds: z.array(z.string().uuid()),
  eligibleCourses: z.array(z.object({ id: z.string().uuid(), title: z.string() })),
  status: jobPostStatusSchema,
  closesAt: z.string().datetime().nullable(),
  applicationCount: z.number().int().nonnegative(),
  /** The signed-in learner's own application, when they have one. Null for staff. */
  myStage: placementStageSchema.nullable(),
  createdAt: z.string().datetime(),
});
export type JobPost = z.infer<typeof jobPostSchema>;

export const jobPostListSchema = z.object({ items: z.array(jobPostSchema) });
export type JobPostList = z.infer<typeof jobPostListSchema>;

export const writeJobPostSchema = z
  .object({
    driveId: z.string().uuid().nullish(),
    company: z.string().trim().min(1).max(160),
    title: z.string().trim().min(1).max(160),
    description: z.string().trim().max(20_000).nullish(),
    location: z.string().trim().max(160).nullish(),
    ctcMinor: z.number().int().min(0).nullish(),
    currency: currencySchema.default('INR'),
    /** Null means no bar. Zero would mean "everyone scoring at least nothing", which is not the same. */
    minPercent: z.number().int().min(0).max(100).nullish(),
    eligibleCourseIds: z.array(z.string().uuid()).max(50).default([]),
    closesAt: z.string().datetime().nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.ctcMinor !== null && value.ctcMinor !== undefined && !value.currency) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['currency'],
        message: 'An amount needs a currency',
      });
    }
  });
export type WriteJobPostDto = z.infer<typeof writeJobPostSchema>;

export const setJobStatusSchema = z.object({ status: jobPostStatusSchema });
export type SetJobStatusDto = z.infer<typeof setJobStatusSchema>;

// ---- drives ----

export const placementDriveSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  description: z.string().nullable(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable(),
  jobCount: z.number().int().nonnegative(),
});
export type PlacementDrive = z.infer<typeof placementDriveSchema>;

export const placementDriveListSchema = z.object({ items: z.array(placementDriveSchema) });
export type PlacementDriveList = z.infer<typeof placementDriveListSchema>;

export const writeDriveSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    description: z.string().trim().max(2000).nullish(),
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime().nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.endsAt && new Date(value.endsAt) <= new Date(value.startsAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endsAt'],
        message: 'A drive cannot end before it starts',
      });
    }
  });
export type WriteDriveDto = z.infer<typeof writeDriveSchema>;

// ---- applications ----

export const jobApplicationSchema = z.object({
  id: z.string().uuid(),
  jobPostId: z.string().uuid(),
  jobTitle: z.string(),
  company: z.string(),
  userId: z.string().uuid(),
  candidateName: z.string().nullable(),
  candidateEmail: z.string().nullable(),
  stage: placementStageSchema,
  note: z.string().nullable(),
  appliedAt: z.string().datetime(),
  decidedAt: z.string().datetime().nullable(),
});
export type JobApplication = z.infer<typeof jobApplicationSchema>;

export const jobApplicationListSchema = z.object({ items: z.array(jobApplicationSchema) });
export type JobApplicationList = z.infer<typeof jobApplicationListSchema>;

export const moveApplicationSchema = z.object({
  stage: placementStageSchema,
  note: z.string().trim().max(1000).nullish(),
});
export type MoveApplicationDto = z.infer<typeof moveApplicationSchema>;

// ---- interviews ----

export const scorecardRatingSchema = z.object({
  competency: z.string(),
  weight: z.number().int(),
  score: z.number().int(),
  note: z.string().nullable(),
});
export type ScorecardRating = z.infer<typeof scorecardRatingSchema>;

export const interviewScorecardSchema = z.object({
  id: z.string().uuid(),
  panelistId: z.string().uuid(),
  panelistName: z.string().nullable(),
  recommendation: recommendationSchema,
  notes: z.string().nullable(),
  /** The weighted mean of the lines below, to one decimal. Computed, never typed. */
  score: z.number().nullable(),
  ratings: z.array(scorecardRatingSchema),
  submittedAt: z.string().datetime(),
});
export type InterviewScorecard = z.infer<typeof interviewScorecardSchema>;

export const interviewSchema = z.object({
  id: z.string().uuid(),
  applicationId: z.string().uuid().nullable(),
  jobPostId: z.string().uuid().nullable(),
  jobTitle: z.string().nullable(),
  company: z.string().nullable(),
  candidateId: z.string().uuid(),
  candidateName: z.string().nullable(),
  round: z.number().int(),
  kind: z.string(),
  mode: interviewModeSchema,
  scheduledAt: z.string().datetime(),
  durationMinutes: z.number().int(),
  meetingUrl: z.string().nullable(),
  panelistIds: z.array(z.string().uuid()),
  panelistNames: z.array(z.string()),
  status: interviewStatusSchema,
  /**
   * Present only for a reader who holds `interview.scorecard.view`. A panellist who holds only
   * `submit` gets their own card back and nobody else's — a panel that can read each other's
   * verdicts before filing is a panel with one opinion.
   */
  scorecards: z.array(interviewScorecardSchema),
  /** Whether *this* reader still owes a scorecard. */
  awaitingMine: z.boolean(),
  aggregate: z
    .object({
      score: z.number().nullable(),
      recommendation: recommendationSchema.nullable(),
      submitted: z.number().int(),
      expected: z.number().int(),
    })
    .nullable(),
});
export type Interview = z.infer<typeof interviewSchema>;

export const interviewListSchema = z.object({ items: z.array(interviewSchema) });
export type InterviewList = z.infer<typeof interviewListSchema>;

export const writeInterviewSchema = z.object({
  applicationId: z.string().uuid().nullish(),
  candidateId: z.string().uuid(),
  round: z.number().int().min(1).max(20).default(1),
  kind: z.string().trim().min(1).max(60).default('technical'),
  mode: interviewModeSchema.default('ONLINE'),
  scheduledAt: z.string().datetime(),
  durationMinutes: z.number().int().min(5).max(480).default(45),
  meetingUrl: z.string().trim().url().max(500).nullish(),
  panelistIds: z.array(z.string().uuid()).min(1).max(10),
});
export type WriteInterviewDto = z.infer<typeof writeInterviewSchema>;

export const setInterviewStatusSchema = z.object({ status: interviewStatusSchema });
export type SetInterviewStatusDto = z.infer<typeof setInterviewStatusSchema>;

export const submitScorecardSchema = z.object({
  recommendation: recommendationSchema,
  notes: z.string().trim().max(4000).nullish(),
  ratings: z
    .array(
      z.object({
        competency: z.string().trim().min(1).max(80),
        weight: z.number().int().min(1).max(10).default(1),
        score: z.number().int().min(SCORE_MIN).max(SCORE_MAX),
        note: z.string().trim().max(500).nullish(),
      }),
    )
    .min(1)
    .max(15),
});
export type SubmitScorecardDto = z.infer<typeof submitScorecardSchema>;

// ---- the funnel report ----

export const placementFunnelSchema = z.object({
  /** Cumulative: how many candidates reached this stage or went past it. */
  stages: z.array(z.object({ stage: z.string(), reached: z.number().int().nonnegative() })),
  rejected: z.number().int().nonnegative(),
  withdrawn: z.number().int().nonnegative(),
  /** Joined over everyone who applied, or null when nobody has applied. */
  placementRate: z.number().nullable(),
});
export type PlacementFunnel = z.infer<typeof placementFunnelSchema>;

// ---- pure helpers ----

/**
 * A panellist's score: the weighted mean of their competency lines, to one decimal.
 *
 * Weights are relative, so `{communication: 1, coding: 3}` means coding counts three times. A
 * scorecard with no lines has no score — not zero, which would read as "the candidate was awful".
 */
export function scorecardScore(ratings: { weight: number; score: number }[]): number | null {
  const weight = ratings.reduce((sum, line) => sum + line.weight, 0);
  if (weight === 0) return null;
  const total = ratings.reduce((sum, line) => sum + line.weight * line.score, 0);
  return Math.round((total / weight) * 10) / 10;
}

const RECOMMENDATION_VALUE: Record<HiringRecommendation, number> = {
  STRONG_NO: 1,
  NO: 2,
  YES: 3,
  STRONG_YES: 4,
};

/**
 * The panel's verdict across its scorecards.
 *
 * The recommendation is the *rounded mean* of the panellists' own, which is deliberately not a
 * majority vote: three mild yeses and one strong no is a panel that is not agreed, and averaging
 * says so where a vote would report a clean 3–1.
 *
 * `expected` is how many panellists were named, so "2 of 4 in" is visible. A panel is not decided
 * until it has heard from everyone it asked.
 */
export function panelAggregate(
  scorecards: { recommendation: HiringRecommendation; ratings: { weight: number; score: number }[] }[],
  expected: number,
): {
  score: number | null;
  recommendation: HiringRecommendation | null;
  submitted: number;
  expected: number;
} {
  if (scorecards.length === 0) {
    return { score: null, recommendation: null, submitted: 0, expected };
  }

  const scores = scorecards
    .map((card) => scorecardScore(card.ratings))
    .filter((score): score is number => score !== null);
  const score =
    scores.length === 0 ? null : Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;

  const mean =
    scorecards.reduce((sum, card) => sum + RECOMMENDATION_VALUE[card.recommendation], 0) / scorecards.length;
  // Ties round **down**, to the more cautious verdict. An exactly-split panel is not a hire; three
  // mild yeses and one strong no average to precisely 2.5, and reporting that as YES would let the
  // arithmetic make a decision the panel did not.
  const rounded = Math.ceil(mean - 0.5);
  const recommendation =
    (Object.entries(RECOMMENDATION_VALUE).find(([, value]) => value === rounded)?.[0] as
      HiringRecommendation | undefined) ?? null;

  return { score, recommendation, submitted: scorecards.length, expected };
}

/**
 * Whether a learner may apply for a job.
 *
 * Both bars are "unset means no bar": a job with no course list is open to every course, and one
 * with no minimum percentage has no academic requirement. A missing *percentage on the candidate*
 * is the interesting case — it means nothing has been marked yet, and the answer is no, with a
 * reason, rather than a silent exclusion from the list.
 */
export function eligibility(
  job: {
    minPercent: number | null;
    eligibleCourseIds: string[];
    status: JobPostStatus;
    closesAt: string | null;
  },
  candidate: { courseIds: string[]; percent: number | null },
  now: Date = new Date(),
): { eligible: boolean; reason: 'OK' | 'CLOSED' | 'COURSE' | 'MARKS' | 'UNMARKED' } {
  if (job.status !== 'OPEN') return { eligible: false, reason: 'CLOSED' };
  if (job.closesAt && new Date(job.closesAt).getTime() < now.getTime()) {
    return { eligible: false, reason: 'CLOSED' };
  }
  if (
    job.eligibleCourseIds.length > 0 &&
    !job.eligibleCourseIds.some((id) => candidate.courseIds.includes(id))
  ) {
    return { eligible: false, reason: 'COURSE' };
  }
  if (job.minPercent !== null) {
    if (candidate.percent === null) return { eligible: false, reason: 'UNMARKED' };
    if (candidate.percent < job.minPercent) return { eligible: false, reason: 'MARKS' };
  }
  return { eligible: true, reason: 'OK' };
}

/**
 * A candidate's academic standing, as one percentage, from the gradebook read model (E16).
 *
 * **Pooled, not averaged.** A learner with 90% on a 200-mark course and 40% on a 10-mark one has
 * not scored 65: the marks are summed and divided once, so a course carries the weight its marks
 * give it. The alternative — the mean of the percentages — flatters anyone who did well on
 * something small, which is exactly the kind of number an employer's minimum should not be
 * decided by.
 *
 * **A course with nothing marked contributes nothing, not a zero**, and a candidate with nothing
 * marked at all has no percentage — which `eligibility` reports as `UNMARKED`, a distinct reason
 * from failing to make the grade. That distinction is the whole reason this returns null.
 *
 * Only released results reach `mine()`, so a candidate structurally cannot be judged on a mark
 * they have not been given.
 */
export function candidatePercent(
  courses: { total: number; outOf: number; percent: number | null }[],
): number | null {
  const marked = courses.filter((course) => course.percent !== null && course.outOf > 0);
  if (marked.length === 0) return null;
  const outOf = marked.reduce((sum, course) => sum + course.outOf, 0);
  if (outOf <= 0) return null;
  const total = marked.reduce((sum, course) => sum + course.total, 0);
  return Math.round((total / outOf) * 1000) / 10;
}

const STAGE_INDEX: Record<string, number> = Object.fromEntries(
  FUNNEL_ORDER.map((stage, index) => [stage, index]),
);

/**
 * The placement funnel (FR-PLC-2).
 *
 * Cumulative and *high-water-mark* based: a candidate counted at OFFERED is counted at every
 * earlier stage too, and one who was rejected after their interview still counts as having
 * reached INTERVIEWED. Anything else produces a chart that shrinks when someone is rejected late,
 * which reads as though the earlier stage never happened.
 *
 * This is why a rejection has to record how far the candidate got. The stage a rejected
 * application carries is REJECTED, so the *furthest* stage is passed in alongside it.
 */
export function placementFunnel(
  applications: { stage: PlacementStage; furthest: PlacementStage }[],
): PlacementFunnel {
  const reached = new Map<string, number>(FUNNEL_ORDER.map((stage) => [stage, 0]));
  let rejected = 0;
  let withdrawn = 0;

  for (const application of applications) {
    if (application.stage === 'REJECTED') rejected += 1;
    if (application.stage === 'WITHDRAWN') withdrawn += 1;

    const furthest = STAGE_INDEX[application.furthest];
    if (furthest === undefined) continue;
    for (const stage of FUNNEL_ORDER.slice(0, furthest + 1)) {
      reached.set(stage, (reached.get(stage) ?? 0) + 1);
    }
  }

  const applied = reached.get('APPLIED') ?? 0;
  const joined = reached.get('JOINED') ?? 0;

  return {
    stages: FUNNEL_ORDER.map((stage) => ({ stage, reached: reached.get(stage) ?? 0 })),
    rejected,
    withdrawn,
    // A rate over nobody is not 0% — it is not a rate.
    placementRate: applied === 0 ? null : Math.round((joined / applied) * 100),
  };
}

/**
 * The furthest stage an application has reached, given where it is now and where it has been.
 *
 * Called on every move so the high-water mark is stored rather than reconstructed. A rejection or
 * a withdrawal never lowers it.
 */
export function furthestStage(previousFurthest: PlacementStage, nextStage: PlacementStage): PlacementStage {
  const previous = STAGE_INDEX[previousFurthest];
  const next = STAGE_INDEX[nextStage];
  if (next === undefined) return previousFurthest;
  if (previous === undefined) return nextStage;
  return next > previous ? nextStage : previousFurthest;
}
