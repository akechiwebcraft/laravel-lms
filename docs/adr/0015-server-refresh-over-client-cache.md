# ADR 0015 — `router.refresh()` in a transition, not a client cache

**Status:** Accepted · **Date:** 2026-07-29 · **Epic:** post-P5 UI/UX remediation (`docs/17` §18)

## Context

`CLAUDE.md` lists **React Query** and **Zustand** in the frontend stack. Both are declared
dependencies of `apps/web`. Neither is imported anywhere: `@tanstack/react-query` has **0**
imports, `zustand` has **0** (its only store file was dead code and was deleted in an earlier
round).

What the app does instead is render lists in server components, pass them to a client component as
props, and call `router.refresh()` after a mutation — 111 call sites across 65 files. So the
declared stack and the actual stack disagree, and have since P1. A new engineer reads `package.json`
and `CLAUDE.md`, reasonably concludes data fetching is React Query, and finds nothing.

The `docs/17` audit filed this as **M14** — "adopt react-query or drop it; eliminate the ~110
blanket `router.refresh()` calls in favour of targeted revalidation" — treating the refresh calls as
the defect. On inspection that framing is wrong in one direction and right in another.

## What is actually wrong

Not the refresh. `router.refresh()` re-runs the server render for the current route and reconciles
it into the existing tree; client state is preserved. For a page whose data *lives* in the server
render, that is the correct invalidation, and it is what the App Router is built around.

The defect is that **it is never awaited**, and `useTransition` appears **zero** times in the app:

```ts
setBusy(true);
try {
  const res = await fetch(url, { method: 'DELETE' });
  if (res.ok) router.refresh();   // fire-and-forget, returns void
} finally {
  setBusy(false);                 // runs now; the new render has not arrived
}
```

`setBusy(false)` runs in the same microtask as the fetch resolving, so the spinner stops while the
screen still shows the old data — the deleted row still there, the new record still absent. On a
fast connection that is a flicker. On the 3G a coaching centre actually runs on it is seconds of a
button that has visibly finished next to a screen that has visibly not changed.

The natural response is to press the button again. For a delete the second request 404s and is
merely confusing. **For a create it makes a second record**, which is how duplicate invoices,
duplicate enrolments and duplicate leads reach a database.

## Options considered

**A. Adopt React Query for these lists, as the stack document implies.** Rejected *for the
server-rendered lists*. There is no client cache to invalidate: the server render *is* the cache.
Introducing one would give the same rows two sources of truth and a new class of bug where they
disagree — and every list would need its own query key, its own invalidation, and its own hydration
from the server-rendered props it already has. It would also weaken the tenancy story: cached rows
outliving a tenant switch is precisely the mistake `docs/02` exists to prevent. This says nothing
about surfaces that genuinely fetch on the client; see decision 3.

**B. Keep `router.refresh()` and wrap it in `startTransition`.** Chosen. `isPending` stays true
until the server render is applied, so `busy || refreshing` covers the whole operation rather than
its first half. One hook, `useRefresh()`, and a two-line change per call site — no restructuring, so
no chance of altering behaviour while claiming to change timing.

**C. Leave it.** Rejected — the duplicate-record path above is a data-integrity problem, not a
polish item.

## Decision

1. `router.refresh()` is the invalidation mechanism for this app. It is not a placeholder for a
   client cache and is not to be replaced by one without superseding this ADR.
2. It is called through `useRefresh()` (`apps/web/src/lib/use-refresh.ts`), never bare, so the
   pending state is impossible to forget.
3. **React Query and Zustand stay declared, and stay unused for now.** This ADR does not remove
   them. The decision above is about how server-rendered lists are invalidated, and it does not
   settle whether a genuinely client-fetched surface should later adopt a query cache — the ⌘K
   palette's search and the notification poll are the plausible candidates, and both currently own
   their own state perfectly well.

   Recorded explicitly so the gap is known rather than discovered again: **the stack list in
   `CLAUDE.md` names two libraries that nothing imports.** A reader who concludes from it that data
   fetching is React Query will find nothing, which is how this was found. Whoever picks up that
   question should either adopt them somewhere real or drop them, and supersede this ADR saying
   which.

## Consequences

- Every mutation shows a truthful pending state through to the refreshed data. **All 111 call sites
  are converted.** Three remain deliberately bare — the sign-in form, invitation acceptance and
  course join — because they navigate *and* refresh: the refresh drops the router cache so the
  destination renders against the session or enrolment just created, and there is no control left
  to keep busy. `src/lib/__tests__/server-refresh.spec.ts` enforces the rule and names those three.
- The stack list stays aspirational in two entries, deliberately and now in writing.
- Client-side caching, optimistic updates and offline mutation queues remain the offline-sync
  module's business (`use-offline-queue.ts`, E9.8), which is a deliberately narrow, tested scope
  rather than a general cache.
- Pages whose data is genuinely client-fetched (the ⌘K palette's search, notification polling) are
  unaffected — they own their own state and never called `refresh()`.
