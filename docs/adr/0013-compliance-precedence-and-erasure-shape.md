# ADR 0013 — Legal holds beat everything, and erasure never rewrites the audit log

**Status:** Accepted · **Date:** 2026-07-26 · **Epic:** E4 (compliance)

## Context

`audit.compliance.view` and `audit.compliance.manage` had been in the permission catalog since
Phase 1 with no table, no route and no screen. Building them means putting three features that
*interact* into one module — data retention, legal holds, and GDPR data-subject requests — and
the interaction is the whole design. Get the precedence wrong and the failures are either
unrecoverable (data deleted while a court required it preserved) or invisible (an erasure that
reports success having deleted nothing).

Two decisions needed making explicitly rather than emergently.

## Decision 1 — a legal hold outranks both retention and erasure

Order of precedence, enforced in `ComplianceService`:

```
legal hold  >  retention policy  >  erasure request
```

- `applyRetention` **refuses entirely** while a tenant-wide hold is open — it stops before reading
  a single policy, let alone deleting a row.
- `executeErasure` refuses while any hold covers the subject, and records the refusal on the
  request so it is answerable later.

A hold exists because someone outside this system — a court, a regulator, an investigation —
requires the data to survive. A deletion job that could outrun that would be worse than having no
job at all, because the institute would believe it was compliant in both directions at once.

The refusal for a tenant-wide hold is deliberately **all-or-nothing rather than per-row**. A
tenant-wide hold means "preserve this institute's data"; partially honouring it is the same as not
honouring it, and a partial run would leave nobody able to say what survived.

Releasing a hold **stamps `released_at`; it never deletes the row.** The fact a hold existed, and
for how long, is itself the evidence that data was preserved.

## Decision 2 — retention deletes; it never hides

Policies are applied by an explicit call (`POST /compliance/retention/apply`). **Nothing filters
reads by policy age.**

The alternative — treating a policy as a read filter, so rows past the window stop appearing —
is tempting because it needs no job. It is also fatal to the one property that makes an audit log
worth keeping: a log that shows different rows depending on when you ask, or who asks, cannot be
used to establish what happened.

A consequence worth stating: a policy that has never run shows `last_run_at: null`, and the UI says
so. "Configured" and "actually enforced" are different states and the screen must not blur them.

Audit pruning removes the **oldest** rows, never rows from the middle, so each surviving row's
`prev_hash` still matches its predecessor and the chain still verifies from its new head.

## Decision 3 — erasure does not touch `audit_logs`

`executeErasure` deletes the subject's authored content (notes, questions, answers, progress,
notifications), ends the membership, revokes sessions, and anonymises the `users` row — replacing
the email with a unique non-routable placeholder rather than blanking it, because `email` is unique
and a second erasure would collide.

It deliberately leaves the audit log alone, for two independent reasons:

1. **The hash chain would break.** Every entry commits to its predecessor; rewriting one invalidates
   every entry after it, which destroys the tamper-evidence for every *other* person's actions in
   the same tenant.
2. **Those entries are the evidence the erasure was performed.** An erasure with no record of having
   happened is the answer that fails an actual audit.

The end state is intended: audit rows keep pointing at an actor id that no longer resolves to a
person. That is the crypto-shredding shape `docs/04-DATABASE.md` §7 already described.

The identity is anonymised **only when no institute still holds a membership.** One school must not
be able to erase a person out of another; until the last relationship ends, the account survives and
only that institute's data is removed.

## Consequences

- The subject-access export is assembled per request and **never stored**. A file containing one
  person's data sitting on disk is a new liability created by the act of honouring a privacy
  request. It carries an `omitted` list naming what is absent and why, so whoever hands it over can
  answer "is this everything?" — an export whose gaps are invisible is the one thing a
  subject-access response cannot afford to be.
- Approving an erasure and performing it are **separate calls.** Irreversible work must not happen as
  a side effect of a decision.
- Retention is operator-run today. Scheduling it is a job-runner concern (BullMQ is already here for
  notifications) and changes none of the above.
- The retention subject list is closed (`AUDIT_LOG`, `SESSION`, `NOTIFICATION`,
  `NOTIFICATION_DELIVERY`) rather than "every table". A policy claiming coverage the code cannot
  deliver is a compliance promise that fails at the worst possible moment.

## Alternatives considered

**Retention as a read filter.** Rejected above — it makes the log disagree with itself.

**Erasure rewriting audit rows to remove the actor id.** Rejected: it breaks the chain for everyone
in the tenant and deletes the proof that the erasure occurred. Anonymising the `users` row achieves
the same privacy outcome without either cost.

**Per-row hold checks during retention.** Rejected for tenant-wide holds (see Decision 1). Entity-
scoped holds are checked per subject in erasure, which is where they are meaningful.

**Deleting released holds.** Rejected: the record that a hold existed is evidence.
