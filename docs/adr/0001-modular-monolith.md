# 0001 — Modular monolith over microservices

**Status:** Accepted · 2026-07-22

## Context

Akechi Lms spans 23 functional modules and a 265-table domain. The obvious reading of
that scope is "this needs microservices" — it is what most reference architectures for
a platform this broad would show, and it is what a reviewer will expect to see.

Three facts about our situation push the other way:

1. **One team, six squads, one release train.** Microservices pay off when independent
   teams need independent deploy cadences. We do not have that problem yet; we have the
   opposite one — needing to move fast across module boundaries while the domain is
   still being discovered.
2. **The domain is densely joined.** A gradebook read touches enrollment, assessment,
   assignment and attendance. Across services this is either a distributed join in
   application code or four denormalized read models kept eventually consistent. Both
   are real work that buys nothing at our current scale.
3. **Transactional correctness matters here.** "Payment succeeded → enrollment active →
   access granted" must not half-happen. In one database that is a transaction. Across
   services it is a saga with compensating actions, and every one of those is a place a
   learner ends up paying without access.

## Options considered

**A. Microservices from day one.** Honest about the eventual scale, but pays the full
distributed-systems tax — service discovery, distributed tracing as a prerequisite
rather than an improvement, cross-service auth, saga orchestration, 20+ pipelines —
before we have the traffic or the team structure that repays it. We would be operating
a platform instead of building a product.

**B. Single monolith with no internal boundaries.** Fastest initially, and reliably
becomes the thing nobody can safely change by month nine. The coupling arrives
invisibly, through a shared service that four modules import for slightly different
reasons.

**C. Modular monolith with enforced seams.** One deploy unit, but every module owns its
tables, exposes a service interface, and communicates through typed events defined in
`packages/contracts` — the same contracts that would travel over a broker.

## Decision

**Option C.** A NestJS modular monolith deployed as one API service, plus separate
worker processes running the same codebase with a different entrypoint (media, AI,
notifications, reports, scheduler).

The seams are enforced mechanically, not by discipline:

- Each module is `api/` (controllers), `domain/` (pure logic), `data/` (repositories).
- `domain/` may not import Prisma — an ESLint rule fails the build if it does.
- Feature modules may not import provider SDKs; those live behind adapters (ADR 0005).
- Cross-module communication is a typed event, not a direct service call into another
  module's internals.

## Consequences

**Accepted:** one deploy unit for the API; one database to scale vertically first, then
with read replicas and partitioning; a noisy-neighbour risk between modules that we
manage with per-tenant queue concurrency caps and rate limits.

**Avoided:** distributed transactions, cross-service authentication, eventual-consistency
bugs in a gradebook, and a platform team we do not have.

**Extraction playbook** — when a module earns its own service:

1. It already talks to the rest of the system only through contract events and its own
   service interface, so no code changes at the call sites.
2. Move its tables to a separate schema, then a separate database.
3. Swap the in-process event bus binding for a broker binding; the contract is unchanged.
4. Front it with the same `@akechi/authz` guard.

Likely order if this ever happens: media pipeline → assessment runtime → AI services.
Media is first because it is the only module whose resource profile (CPU-bound, bursty,
minutes-long jobs) genuinely differs from everything else.

**Review trigger:** revisit when any single module's deploy cadence is blocked by
unrelated changes more than twice in a quarter, or when the API pod's resource profile
is dominated by one module's workload.
