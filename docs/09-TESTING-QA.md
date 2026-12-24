# 09 — Testing Strategy & QA

Akechi Lms · v1.0 · 2026-07-22

---

## 1. Strategy

```
        /\        E2E (Playwright) ~120 specs — critical journeys only
       /  \       Integration (Supertest + real Postgres) ~600 — every endpoint
      /    \      Contract (OpenAPI + event schemas) — auto-generated
     /------\     Unit (Vitest) ~2500 — domain logic, pure functions, components
    /________\    Static (TS strict, ESLint, authz coverage, migration drift)
```

**Principles**
1. Test behaviour at the boundary you'd defend in a review — services and endpoints, not private methods.
2. Integration tests use a **real Postgres with RLS enabled**. Mocking the database would mock away the thing most likely to break.
3. Every bug fix starts with a failing test that reproduces it.
4. Security tests are first-class: authorization, tenancy, and integrity have their own suites that gate merge.
5. Flaky tests are quarantined within 24h and fixed within a week. A flaky suite is a disabled suite.

**Coverage targets:** domain services ≥ 85% · guards/authz 100% · UI components ≥ 70% ·
every endpoint has ≥ 1 integration test (enforced by a route-coverage check) · every P0
functional requirement has a Playwright path.

**Test data:** factories (`@faker-js/faker` seeded deterministically) per entity; every test
creates its own tenant and tears it down; no shared fixtures across specs; no test depends on
execution order.

---

## 2. Test types and what belongs in each

| Layer | Tool | Scope | Runs |
|---|---|---|---|
| Static | tsc, ESLint, custom rules | Types, authz decorator presence, catalog keys, no-cloud-SDK-in-modules, no raw SQL without exemption | Pre-commit + CI |
| Unit | Vitest | Pure domain logic: grading math, drip rules, blueprint generation, permission matcher, fee proration, attendance %, scope predicates | PR |
| Component | Vitest + Testing Library | Rendering, states (loading/empty/error), keyboard interaction, RTL | PR |
| Integration | Supertest + Testcontainers Postgres/Redis | Endpoint behaviour, validation, permissions, tenancy, transactions, events emitted | PR |
| Contract | OpenAPI snapshot + Zod event schemas | API and event shape stability | PR |
| E2E | Playwright | Critical journeys across roles, browsers, viewports; axe scan per route | PR (smoke) + nightly (full) |
| Visual | Playwright screenshots / Chromatic | Design-system regressions, light + dark | Nightly |
| Load | k6 | Exam concurrency, catalog reads, video manifest, notification fan-out | Per phase + before exam-heavy releases |
| Security | ZAP baseline, Trivy, gitleaks, custom authz fuzzer | OWASP, dependency, secrets, permission bypass attempts | PR + nightly |
| Accessibility | axe (Storybook + Playwright) + manual SR pass | WCAG 2.2 AA | PR (automated) + per phase (manual) |
| Chaos | scripted | Provider outages, queue saturation, replica failover | Quarterly game day |

---

## 3. The security test suites (merge-gating)

### 3.1 Authorization
For **every** module, generated from the permission catalog:
- Calling each route without any grant → **403**.
- Calling with the exact grant → **2xx**.
- Calling with a wildcard that covers the key → **2xx**.
- Calling with a DENY override on top of a role grant → **403**.
- Calling with an expired override or delegation → **403**.
- A route with no decorator → the route-coverage test **fails the build**.

### 3.2 Multi-tenancy (the suite that protects the business)
- Read another tenant's resource by id → **404** (never 403 — no existence disclosure).
- Update/delete another tenant's resource → **404**, and no rows change.
- List endpoints never return foreign rows even with crafted filters, sorts, or `include`.
- A raw query executed without `SET LOCAL app.tenant_id` returns **zero rows** (proves RLS, not the ORM, is doing the work).
- Search results, exports, webhooks, and AI retrieval are all tenant-filtered.
- Scope tests: a BRANCH-scoped user sees only their branch's rows.

### 3.3 Exam integrity
Timer cannot be extended from the client · a paper snapshot does not change if the source
question is edited mid-attempt · answers submitted after the deadline are rejected · correct
answers are absent from every payload sent to the learner before release · concurrent submits
are idempotent · a resumed attempt keeps the original deadline · randomization produces distinct
papers with equivalent blueprints.

### 3.4 Money
Every payment path is idempotent under duplicate webhooks · refunds never mutate the original
invoice · totals reconcile to the cent across invoice, payments, refunds and credit notes ·
coupons cannot be redeemed beyond their limit under concurrency · currency mismatches are rejected.

---

## 4. E2E journey coverage

| # | Journey | Roles | Assertions |
|---|---|---|---|
| E1 | Signup → verify → onboard → land on the right dashboard | Student | Role-correct home, no 403 |
| E2 | Login with MFA; revoke a session from another device | Any | Revoked session's next call is 401 |
| E3 | Create course → AI outline → upload video → publish (with approval) | Teacher, Academic Head | Publish blocked until approved; version frozen |
| E4 | Paste a YouTube URL → chapters + notes + 20 MCQs | Teacher | Outputs are drafts, flagged AI-generated |
| E5 | Enroll (paid) → payment success → access granted | Student | Access within 10s of webhook; receipt sent |
| E6 | Payment failure → retry → success | Student | No double charge, no half-granted access |
| E7 | Watch lesson → resume on another device at the same second | Student | Cross-device resume |
| E8 | Take a mock test with a mid-attempt disconnect | Student | Timer honest, answers intact, submit succeeds |
| E9 | Grade subjective answers with AI assist | Teacher | AI score requires confirmation; gradebook updated |
| E10 | Submit assignment late with a penalty policy | Student, Teacher | Penalty applied and shown |
| E11 | Schedule live class → join → attendance auto-marked → recording attached | Teacher, Student | Attendance matches the presence threshold |
| E12 | Bulk import 500 students with a dry run | Admin | Dry run writes nothing; report lists row errors |
| E13 | Create a custom role → assign → user's access changes within 60s | Admin | No re-login required |
| E14 | Cross-tenant access attempt | Attacker | 404, audit entry written |
| E15 | Issue certificate → verify publicly → revoke → verify again | Admin, Public | Status flips to REVOKED |
| E16 | Lead → follow-up → application → enrollment | Counsellor | No data re-entry between stages |
| E17 | Parent digest → magic link → child dashboard | Parent | Read-only enforced; only their children |
| E18 | Fee installment overdue → dunning → pay → access restored | Finance, Student | State machine correct at each step |
| E19 | Report builder → save → schedule → email delivered | Admin | Scheduled run produces the same rows |
| E20 | Recruiter reviews a shortlist; access expires | Recruiter | Post-expiry access is 404; views audited |

Matrix: Chromium + WebKit + Firefox × 360px / 768px / 1440px. Every E2E route also runs an
axe scan. Nightly adds a slow-3G throttled pass on E7 and E8.

---

## 5. QA test cases (representative sample of the full suite)

Full suite lives in the test-management tool, generated from `02-SRS.md`. Format:
`ID · Precondition · Steps · Expected · Priority`.

### Authentication
| ID | Case | Steps | Expected | Pri |
|---|---|---|---|---|
| TC-AUTH-001 | Valid login | Enter correct credentials | Redirect to role home; session cookie httpOnly+Secure | P0 |
| TC-AUTH-002 | Wrong password | 1 wrong attempt | Generic "invalid credentials"; no user enumeration; failure logged | P0 |
| TC-AUTH-003 | Lockout | N+1 wrong attempts | Account locked, backoff message, audit entry, unlock email | P0 |
| TC-AUTH-004 | MFA required | Login with TOTP enabled | Challenge screen; wrong code fails; correct code proceeds | P0 |
| TC-AUTH-005 | Refresh reuse | Replay an old refresh token | 401 + entire token family revoked + security alert | P0 |
| TC-AUTH-006 | Reset password | Request → open link → set new | Old password fails; all other sessions revoked; token single-use | P0 |
| TC-AUTH-007 | Expired reset link | Use a 25-hour-old link | Rejected with a "request a new link" CTA | P1 |
| TC-AUTH-008 | OAuth first-time | Google sign-in with a new email | Account created, identity linked, tenant selection shown | P1 |
| TC-AUTH-009 | Idle timeout | Idle past the limit | Warning at T-2min, then logout, then re-login returns to the same page | P1 |

### Course authoring
| ID | Case | Expected | Pri |
|---|---|---|---|
| TC-CRS-001 | Create course with required fields | Saved as DRAFT, slug unique per tenant | P0 |
| TC-CRS-002 | Duplicate slug | 409 with an inline field error and a suggestion | P1 |
| TC-CRS-003 | Reorder modules by keyboard | Order persists; announced to screen readers | P0 |
| TC-CRS-004 | Publish without approval when the chain requires it | Blocked with an explanation of who must approve | P0 |
| TC-CRS-005 | Edit a published course | Creates version N+1; learners stay on N | P0 |
| TC-CRS-006 | Delete a course with active enrollments | Blocked; offers archive instead | P0 |
| TC-CRS-007 | Drip rule "3 days after enrollment" | Lesson locked with an unlock date shown; unlocks on schedule | P1 |
| TC-CRS-008 | Autosave during editing | "Saved" indicator; content survives a browser crash | P1 |

### Media
| ID | Case | Expected | Pri |
|---|---|---|---|
| TC-MED-001 | Upload 2GB video on a flaky connection | Chunks resume; no restart from zero | P0 |
| TC-MED-002 | Upload an executable renamed .mp4 | Rejected by type sniffing, not extension | P0 |
| TC-MED-003 | Infected file | Quarantined; user told plainly; not attached | P0 |
| TC-MED-004 | Transcode failure | Status FAILED with a retry action; lesson shows an honest state | P1 |
| TC-MED-005 | Quota exceeded | Upload blocked with the current usage and an upgrade CTA; reads unaffected | P1 |
| TC-MED-006 | Playback URL reuse | Expired/foreign-IP URL is rejected | P0 |
| TC-MED-007 | YouTube URL paste | Metadata fetched; private/deleted video shows a clear error | P1 |

### Assessment
| ID | Case | Expected | Pri |
|---|---|---|---|
| TC-ASM-001 | Start an attempt outside the window | 423 with the window shown | P0 |
| TC-ASM-002 | Exceed attempts allowed | Blocked with the attempt count and policy | P0 |
| TC-ASM-003 | Autosave every 10s | Answers survive a hard refresh | P0 |
| TC-ASM-004 | Client clock skewed forward 1h | Server deadline governs; no early auto-submit | P0 |
| TC-ASM-005 | Auto-submit at expiry | Attempt submitted with saved answers; learner told clearly | P0 |
| TC-ASM-006 | Negative marking | Score math exact including partial-credit MSQ | P0 |
| TC-ASM-007 | Blueprint generation | Question counts per topic/difficulty match the spec; no duplicates | P1 |
| TC-ASM-008 | Regrade after a wrong key | All attempts recomputed; audit records before/after; learners notified | P1 |
| TC-ASM-009 | Tab switching | Counted, logged, and shown to the invigilator; policy-driven warning | P2 |
| TC-ASM-010 | 5,000 concurrent attempts | p95 autosave < 500ms; zero lost answers | P0 |

### Finance
| ID | Case | Expected | Pri |
|---|---|---|---|
| TC-FIN-001 | Successful payment | Invoice PAID, enrollment ACTIVE, receipt emailed, audit written | P0 |
| TC-FIN-002 | Duplicate webhook | Processed once; no double payment row | P0 |
| TC-FIN-003 | Partial payment | Invoice PARTIALLY_PAID; balance correct | P0 |
| TC-FIN-004 | Refund | Credit note created; original invoice unchanged; totals reconcile | P0 |
| TC-FIN-005 | Expired coupon | Rejected with a clear reason before payment starts | P1 |
| TC-FIN-006 | Overdue installment | Access suspended per policy; restored within 10s of payment | P1 |

### Permissions & tenancy
| ID | Case | Expected | Pri |
|---|---|---|---|
| TC-SEC-001 | Student calls a teacher endpoint directly | 403 | P0 |
| TC-SEC-002 | Fetch another tenant's course by id | 404, audit entry | P0 |
| TC-SEC-003 | Parent attempts any write | 403 on every route except payment | P0 |
| TC-SEC-004 | Permission removed while logged in | Blocked within 60s without re-login | P0 |
| TC-SEC-005 | Branch-scoped admin lists students | Only their branch returned | P0 |
| TC-SEC-006 | Export with a filter widened beyond scope | Rows still scope-limited; count audited | P0 |
| TC-SEC-007 | Expired recruiter access | 404 after expiry; earlier views present in the audit log | P1 |

### Accessibility & responsive
| ID | Case | Expected | Pri |
|---|---|---|---|
| TC-A11Y-001 | Keyboard-only course structure reorder | Fully operable; changes announced | P0 |
| TC-A11Y-002 | Screen reader on the exam runtime | Question, options, timer and palette all announced correctly | P0 |
| TC-A11Y-003 | 360px course player | No horizontal scroll; all controls reachable | P0 |
| TC-A11Y-004 | Dark mode contrast on every token pair | AA on all text and UI | P0 |
| TC-A11Y-005 | 200% zoom on the gradebook | No content loss; horizontal scroll confined to the grid | P1 |

---

## 6. Performance testing

| Scenario | Load | Pass criteria |
|---|---|---|
| Catalog + dashboard reads | 5,000 rps | p95 < 300ms, error < 0.1% |
| Concurrent exam attempts | 10,000 in one tenant | autosave p95 < 500ms, zero lost answers, DB CPU < 80% |
| Video manifest + segments | 20,000 concurrent viewers | CDN offload > 95%, start p95 < 2s |
| Notification fan-out | 100,000 recipients | fully dispatched < 10 min, DLQ empty |
| Bulk import | 50,000 rows | < 5 min, transactional, memory stable |
| Report generation | 1M-row export | async, < 3 min, no primary-DB impact |

Run per phase and before any release touching the exam, media, or payment paths. Results are
committed to `docs/perf/` so regressions are visible over time.

---

## 7. Release quality gates

A release ships only when: all CI gates green · zero P0/P1 open bugs · E2E suite passes on the
full browser × viewport matrix · axe clean · load test passes for any touched hot path · security
scans clean · migrations tested forward **and** rollback on a staging clone · runbook updated ·
`docs/12-PROGRESS-TRACKER.md` updated.

**Bug severity SLAs:** S1 (data loss, security, exam/payment broken) — fix immediately, hotfix
release · S2 (major feature broken, no workaround) — 3 days · S3 (workaround exists) — next
sprint · S4 (cosmetic) — backlog.

---

## 8. UAT

Per phase, with two real institutes (one school, one coaching centre). Scripted scenarios per
persona, observed sessions, a satisfaction score per journey, and a mandatory written list of
"what surprised you". A phase is not closed until UAT findings are triaged and P0/P1 items are
resolved.
