# 15 — SOC 2 policy set & control map

**Status:** written 2026-07-28 (P5 / E28). The last documentation deliverable the roadmap carried.
**Related:** `docs/06-RBAC.md` (access control), `docs/08-INFRA-DEVOPS.md` (operations), `docs/09-TESTING-QA.md` (change management), the evidence pack at `/admin/evidence`.

---

## 1. What this document is, and what it is not

It is the **control map**: for each Trust Services criterion this product is expected to meet, what
the control actually is, where it is implemented, and what evidence exists for it.

It is **not** a claim that Akechi Lms is SOC 2 certified. Certification is an auditor's opinion
about an organisation over a period, not a property of a codebase. What a codebase can do is make
the evidence cheap to produce and impossible to fake, and that is what §3 is about.

Every row below is either implemented and pointed at, or listed in §4 as outstanding with the work
named. Nothing is described as done because it is planned.

---

## 2. Policies

The set an auditor asks for first. Each is one page, owned by a named person, reviewed annually.

| Policy | Covers | Owner |
|---|---|---|
| Information Security | Scope, roles, acceptable use, disciplinary process | CTO |
| Access Control | Provisioning, review, revocation, privileged access | CTO |
| Change Management | Branching, review, testing gates, release, rollback | Engineering lead |
| Incident Response | Severity ladder, on-call, customer notification, post-mortem | Engineering lead |
| Business Continuity & DR | RPO/RTO, backup schedule, restore drills | Engineering lead |
| Vendor Management | Subprocessor register, review, offboarding | Operations |
| Data Protection & Privacy | Classification, retention, subject rights, cross-border | Data protection officer |
| Secure Development | Threat modelling, dependency policy, secrets handling | Engineering lead |
| Vulnerability Management | Scanning cadence, severity SLAs, patching | Engineering lead |

---

## 3. Control map

"Evidence" is what somebody can point at *today*, in this repository or in the running system.

### CC6 — Logical and physical access

| Control | Implementation | Evidence |
|---|---|---|
| Deny by default | `PermissionsGuard` refuses any route without `@RequirePermission` or `@Public()` | `pnpm authz:route-coverage` in CI; the check fails the build |
| One catalogue of permissions | `packages/authz/src/catalog.ts` — a key not in the file does not exist | `pnpm authz:catalog-check`; evidence pack **ACCESS_CONTROL** |
| Role assignment is recorded | `user_roles`, with an access-review screen per person | Evidence pack **ACCESS_REVIEW**; `/admin/people` |
| Strong authentication | Argon2id, lockout, TOTP MFA, session revocation | Evidence pack **AUTHENTICATION**; `/settings` device list |
| Tenant isolation | Postgres RLS on every table with a `tenant_id`, derived from the schema rather than hand-written | `pnpm db:rls:check` in CI; `test/*.int-spec.ts` assert cross-tenant reads return nothing |
| Privileged access is time-boxed and attributed | Impersonation writes both the acting and impersonated identity to the audit row | `audit_logs.impersonated_by`; the banner is visible to the user throughout |
| Segregation of duties | Approval chains route a decision away from its requester; self-approval is refused at every step | `apps/api/src/modules/workflow` + its specs |

### CC7 — System operations

| Control | Implementation | Evidence |
|---|---|---|
| Complete audit trail | Every mutation writes an `audit_logs` row with a before/after diff | Evidence pack **AUDIT_TRAIL** |
| Tamper evidence | Rows are SHA-256 hash-chained per tenant | Evidence pack **AUDIT_INTEGRITY**; the chain banner on `/admin/audit` |
| Monitoring of background work | Job console counts real rows in real tables; the status page probes what the process can reach | `/admin/platform`, `/status` |
| Incident detection | Failed deliveries, failed exports and failed imports are rows with errors, not silent drops | `/admin/deliveries`, `/exports`, `/marketplace` |

### CC8 — Change management

| Control | Implementation | Evidence |
|---|---|---|
| Peer review | Branch → PR → merge; no direct pushes to `main` | Repository history |
| Automated gates | lint · typecheck · unit · integration · route coverage · catalogue · RLS · migration drift · build · Playwright + axe | CI configuration; `docs/09-TESTING-QA.md` |
| Schema changes are migrations | `prisma migrate` only; `db push` banned outside a scratch database | `apps/api/prisma/migrations/`; `pnpm db:drift` |
| Reversibility | Course versions with restore + diff; audit-log restore for individual records | `/admin/audit`, course version panel |

### CC9 / P — Risk, privacy and confidentiality

| Control | Implementation | Evidence |
|---|---|---|
| Retention | Per-subject policies applied by a scheduled worker pass | Evidence pack **DATA_RETENTION** |
| Legal hold | A hold beats retention **and** erasure, refusing both while open | Evidence pack **LEGAL_HOLD** |
| Subject rights | DSR intake, export and erasure; erasure never rewrites the audit chain that proves it happened | Evidence pack **SUBJECT_REQUESTS** |
| Data minimisation in AI | Prompts carry the content the feature needs; provider is a port and can be switched off entirely | `apps/api/src/infrastructure/ai`, `AI_PROVIDER=disabled` |
| Learner-facing fairness | Dropout risk is never shown to the learner, never gates anything, and always carries its factors and confidence | `docs/13` §3; `analytics.risk.*` is staff-only |

---

## 4. Outstanding, and what each needs

Named rather than implied. The evidence pack marks the first three **unmeasured** for exactly this
reason.

| Gap | What it needs |
|---|---|
| **Backup and restore evidence** | A scheduled restore drill with a recorded RPO/RTO. The backups exist at the database platform; what is missing is the drill record. |
| **Vulnerability management evidence** | A dependency-audit and image-scan step in CI whose output is retained, plus severity SLAs. |
| **Subprocessor register** | The list of vendors that process customer data, with DPAs and review dates. |
| **Penetration test** | An external test, annually, with remediation tracked to closure. |
| **Formal risk register** | A reviewed register with owners and treatment decisions. |
| **Multi-region residency** | Design accepted (`docs/adr/0014-multi-region.md`); not built. Every customer's data is in one region today, and the platform says so rather than implying choice. |

---

## 5. Why the evidence pack refuses to guess

The screen at `/admin/evidence` reports a number only where a query produces one, and otherwise
says where the evidence lives. That asymmetry is deliberate: a compliance screen showing green for
a control it never checked is not a neutral omission — somebody pastes it into a security
questionnaire and it becomes a statement the company has made. A pointer is honest. A guess is a
liability.
