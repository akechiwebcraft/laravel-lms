import type { LeadSource } from '@akechi/contracts';

/**
 * The source list, in the order a counsellor thinks of them rather than alphabetically.
 *
 * Written as a `Record<LeadSource, …>` rather than a plain array so the exhaustiveness is real:
 * adding a source to the contract and forgetting it here is a type error, not a value that
 * silently never appears in a dropdown. The keys are read back in declaration order, which is the
 * presentation order — separate from the schema's order, which is the schema's business.
 */
const ORDER: Record<LeadSource, true> = {
  WALK_IN: true,
  PHONE: true,
  WEB: true,
  REFERRAL: true,
  SOCIAL: true,
  EVENT: true,
  IMPORT: true,
  API: true,
  OTHER: true,
};

export const LEAD_SOURCES = Object.keys(ORDER) as LeadSource[];
