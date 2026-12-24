import { z } from 'zod';

/**
 * The approval builder (E27).
 *
 * What this replaces is a sentence in the roadmap and a real defect in the product: approval was
 * hard-coded — one approver, chosen by whoever held a key — so an institute that wanted "the head
 * of department, then HR, and only for anything over three days" had to ask for a release.
 *
 * The rule that keeps it honest: **a chain narrows, it never grants**. Every step still resolves
 * to somebody the permission catalog already allows to decide that kind of thing. So a chain can
 * say "the reporting manager first", and cannot say "the office junior may approve leave".
 */

export const approvalSubjectSchema = z.enum(['LEAVE_REQUEST']);
export type ApprovalSubject = z.infer<typeof approvalSubjectSchema>;

export const approverKindSchema = z.enum(['REPORTING_MANAGER', 'USER', 'PERMISSION']);
export type ApproverKind = z.infer<typeof approverKindSchema>;

export const approvalStepSchema = z.object({
  id: z.string().uuid(),
  position: z.number().int(),
  approverKind: approverKindSchema,
  approverId: z.string().uuid().nullable(),
  approverName: z.string().nullable(),
  label: z.string(),
});
export type ApprovalStep = z.infer<typeof approvalStepSchema>;

export const approvalRuleSchema = z.object({
  id: z.string().uuid(),
  subject: approvalSubjectSchema,
  name: z.string(),
  condition: z.object({ minHalfDays: z.number().int().nonnegative().optional() }),
  priority: z.number().int(),
  isActive: z.boolean(),
  steps: z.array(approvalStepSchema),
});
export type ApprovalRule = z.infer<typeof approvalRuleSchema>;

export const approvalRuleListSchema = z.object({ items: z.array(approvalRuleSchema) });
export type ApprovalRuleList = z.infer<typeof approvalRuleListSchema>;

/** Chains longer than this are a process problem, not a configuration one. */
export const MAX_APPROVAL_STEPS = 5;

export const writeApprovalRuleSchema = z
  .object({
    subject: approvalSubjectSchema,
    name: z.string().trim().min(1).max(120),
    condition: z.object({ minHalfDays: z.number().int().min(0).max(730).optional() }).default({}),
    priority: z.number().int().min(0).max(999).default(100),
    isActive: z.boolean().default(true),
    steps: z
      .array(
        z.object({
          approverKind: approverKindSchema,
          approverId: z.string().uuid().nullish(),
          label: z.string().trim().min(1).max(80),
        }),
      )
      .min(1)
      .max(MAX_APPROVAL_STEPS),
  })
  .superRefine((value, ctx) => {
    value.steps.forEach((step, index) => {
      if (step.approverKind === 'USER' && !step.approverId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['steps', index, 'approverId'],
          message: 'Name the person this step goes to',
        });
      }
      if (step.approverKind !== 'USER' && step.approverId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['steps', index, 'approverId'],
          message: 'Only a named-person step has a person',
        });
      }
    });
  });
export type WriteApprovalRuleDto = z.infer<typeof writeApprovalRuleSchema>;

export const approvalActionSchema = z.object({
  id: z.string().uuid(),
  step: z.number().int(),
  actorId: z.string().uuid(),
  actorName: z.string(),
  approved: z.boolean(),
  note: z.string().nullable(),
  createdAt: z.string().datetime(),
});
export type ApprovalAction = z.infer<typeof approvalActionSchema>;

export const approvalProgressSchema = z.object({
  id: z.string().uuid(),
  ruleName: z.string(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']),
  /** 1-based, matching what the screen says: "step 2 of 3". */
  currentStep: z.number().int(),
  totalSteps: z.number().int(),
  /** What the waiting step is called, so the applicant knows who they are waiting on. */
  currentStepLabel: z.string().nullable(),
  actions: z.array(approvalActionSchema),
});
export type ApprovalProgress = z.infer<typeof approvalProgressSchema>;

/**
 * Which rule applies.
 *
 * The **first match in priority order**, lowest number first, and an empty condition matches
 * everything — so an institute writes its specific rules with a low priority and its catch-all
 * with a high one. Null means no rule matched, which is not an error: it is the pre-E27
 * behaviour, one approver holding the key, and it stays the default for an institute that has
 * configured nothing.
 */
export function matchingRule<
  T extends { condition: { minHalfDays?: number }; priority: number; isActive: boolean },
>(rules: T[], facts: { halfDays: number }): T | null {
  return (
    [...rules]
      .filter((rule) => rule.isActive)
      .sort((a, b) => a.priority - b.priority)
      .find((rule) => facts.halfDays >= (rule.condition.minHalfDays ?? 0)) ?? null
  );
}
