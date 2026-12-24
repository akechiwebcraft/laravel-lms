import { z } from 'zod';

/**
 * The SOC 2 evidence pack (E28).
 *
 * An auditor asks "show me". This answers with numbers that come from tables anybody can go and
 * count — how many roles exist, when the access review last ran, whether the audit chain verifies,
 * how many retention policies are configured — and, for the controls this application genuinely
 * cannot see, it says so instead of guessing.
 *
 * That last part is the whole design. A compliance screen that reports green for backups it never
 * checked is worse than no screen: it is a document somebody will paste into a questionnaire. So a
 * control here is either **measured**, with the query behind it named, or **unmeasured**, with the
 * reason it cannot be measured from inside the application and where the evidence actually lives.
 */

export const soc2ControlKeySchema = z.enum([
  'ACCESS_CONTROL',
  'ACCESS_REVIEW',
  'AUTHENTICATION',
  'AUDIT_TRAIL',
  'AUDIT_INTEGRITY',
  'DATA_RETENTION',
  'LEGAL_HOLD',
  'SUBJECT_REQUESTS',
  'TENANT_ISOLATION',
  'BACKUP_RECOVERY',
  'VULNERABILITY_MANAGEMENT',
  'VENDOR_MANAGEMENT',
]);
export type Soc2ControlKey = z.infer<typeof soc2ControlKeySchema>;

export const soc2ControlSchema = z.object({
  key: soc2ControlKeySchema,
  /** `measured` carries a number from a real query. `unmeasured` carries a reason instead. */
  state: z.enum(['measured', 'unmeasured']),
  value: z.number().nullable(),
  /** The most recent date this control produced evidence, where the notion applies. */
  at: z.string().datetime().nullable(),
  /**
   * For a measured control: which table the number came from. For an unmeasured one: where the
   * evidence actually lives, so the answer to an auditor is a pointer rather than a shrug.
   */
  source: z.string(),
});
export type Soc2Control = z.infer<typeof soc2ControlSchema>;

export const soc2EvidenceSchema = z.object({
  generatedAt: z.string().datetime(),
  controls: z.array(soc2ControlSchema),
});
export type Soc2Evidence = z.infer<typeof soc2EvidenceSchema>;
