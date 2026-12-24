# 0005 — Provider adapters for every external dependency

**Status:** Accepted · 2026-07-22

## Context

The platform depends on external services for storage, email, SMS/WhatsApp, payments,
meetings, AI, search, plagiarism and proctoring. Azure is the primary target, but the
product also has to run for a design partner on free tiers, in a self-hosted deployment
for an institute with a data-residency requirement, and on a laptop with no cloud
account at all.

The default path — import the vendor SDK where you need it — makes each of those a
rewrite rather than a configuration change.

## Options considered

**A. Direct SDK usage.** Least code today. The vendor's types spread through the domain,
their failure modes leak into business logic, and tests need either the network or
per-vendor mocks. Swapping a provider means touching every call site.

**B. A generic "cloud abstraction" library.** Someone else's lowest common denominator,
usually missing the one feature we actually need (resumable uploads, signed playback
URLs), and a dependency with its own release cadence.

**C. Narrow interfaces we define, one implementation per provider.** More code up front,
and the interface has to be designed against at least two real providers or it quietly
becomes shaped like the first one.

## Decision

**Option C.** Every external dependency sits behind an interface in
`apps/api/src/infrastructure/`, selected by environment variable:

| Capability | Interface | Drivers |
|---|---|---|
| Storage | `StorageProvider` | `azure-blob`, `s3` (R2/MinIO), `local` |
| Email | `MailProvider` | `azure`, `resend`, `smtp`, `log` |
| Payments | `PaymentProvider` | `razorpay`, `stripe`, `manual` |
| Meetings | `MeetingProvider` | `zoom`, `meet`, `teams`, `jitsi` |
| AI | `AiProvider` | `azure-openai`, `openai`, `anthropic`, `disabled` |
| Search | `SearchProvider` | `meilisearch`, `postgres` |

Enforced by an ESLint rule, not by convention: files under `apps/api/src/modules/**` may
not import `@azure/*`, `@aws-sdk/*`, `openai`, `@anthropic-ai/*`, `razorpay` or `stripe`.
The build fails, so the boundary cannot erode one urgent PR at a time.

Two supporting rules make the fallback real rather than aspirational:

- **New infrastructure ships with two drivers in the same PR.** One driver means the
  interface is a description of that vendor, and the second driver is a rewrite. Writing
  the second one immediately is what proves the abstraction.
- **`docker compose up` must boot the entire product** with local drivers, and CI proves
  it on every push to `main`. A portability claim nobody executes is already false.

Failure behaviour is part of each interface's contract: a provider outage produces a
queued retry and an honest UI state, never a 500. AI is explicitly *not* on the critical
path — if the provider is down the feature hides itself and learning continues.

## Consequences

**Accepted:** an extra layer between feature code and vendor SDKs; interfaces that
sometimes expose the intersection of two providers rather than the best of one; the
discipline of writing a second driver before the first is proven.

**Gained:** failover is an environment-variable change plus a redeploy (documented per
variable in `docs/08-INFRA-DEVOPS.md` §10); tests use in-memory drivers with no network;
a self-hosted deployment is a supported configuration rather than a fork; and the same
build runs on Azure, on free tiers, and on a laptop.

**Alerting requirement:** production must alert when it is running on a fallback driver,
so returning to the primary is a deliberate act and not something discovered months
later during a cost review.
