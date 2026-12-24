# ADR 0014 — Multi-region and data residency

**Status:** Accepted (design), **not implemented** · 2026-07-28 (P5 / E28)
**Supersedes:** nothing · **Related:** ADR 0002 (shared schema), ADR 0006 (request-scoped tenant transaction), `docs/15-SOC2-POLICY-SET.md` §4

---

## Context

The roadmap lists "multi-region, data residency" in E28. Several plausible customers — a European
university, an Indian institute under sectoral rules — will eventually ask where their learners'
data physically sits, and the honest answer today is **one region, the one the deployment runs in**.

The temptation at this point is to ship a `region` column on the tenant and a selector in the admin
console. That is what this ADR exists to refuse.

## Decision

**Do not build region selection until the data actually moves.**

A `region` field that does not determine where bytes are stored is worse than no field. It reads,
to a customer and to an auditor, as a residency guarantee. It would appear in a security
questionnaire answer. And it would be false — the row would sit in the same database as everybody
else's, in the same region, whatever it said.

So: no column, no selector, no stub screen. The platform documents that it operates in a single
region, and `docs/15` lists residency under "outstanding" with this ADR named.

## The design, for when it is built

Recorded now because the decision that would be expensive to reverse is **which layer routes**, and
this codebase has already made half of it.

1. **Region is a deployment, not a row.** Each region runs its own full stack — API, worker,
   database, object storage — rather than one application talking to several databases. The
   alternative puts a cross-region hop inside the request-scoped tenant transaction (ADR 0006),
   whose ten-second cap exists precisely to keep slow things out of a request.
2. **The tenant directory is the only global thing.** A small, replicated mapping of
   `slug → region`, read at sign-in and at the public-site edge, so a request lands in the right
   stack before any tenant binding exists. It holds no learner data.
3. **Routing happens at the edge**, on the hostname or the slug, not in application code. A request
   that reaches the wrong region is refused rather than proxied — a proxy is how data quietly ends
   up in the region it was not meant to be in.
4. **Nothing cross-region is transactional.** The marketplace (E28) is the model: it crosses a
   *tenant* boundary through a queued job on a trusted connection, not inside a request. A
   cross-*region* copy would be the same shape, and would be an explicit export/import rather than
   a live read.
5. **Migrations run per region**, from the same repository, with the drift check per region. One
   schema, N deployments.

## Consequences

- Customers who require residency cannot be served yet, and are told so plainly rather than sold a
  field. That costs deals; a false residency claim costs more.
- The single-region assumption stays *visible* in the docs rather than buried, so nobody builds on
  top of it accidentally.
- When it is built, the work is infrastructure and a directory service — not a rewrite of the data
  model, because the shared-schema-plus-RLS design (ADR 0002) is per-deployment and unaffected.
- Backups and DR remain a per-region concern; the restore drill in `docs/15` §4 applies to each.
