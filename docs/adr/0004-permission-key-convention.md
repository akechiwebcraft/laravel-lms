# 0004 — `module.resource.action` keys and deny-by-default enforcement

**Status:** Accepted · 2026-07-22

## Context

Akechi Lms has 25 roles and a permission surface of several hundred actions. Two failure
modes are extremely common in systems this shape, and both are expensive to fix late:

1. **Frontend-only authorization.** The UI hides buttons the user cannot use; the API
   checks nothing. Any valid token can call the endpoint directly. This is invisible in
   demos and in most test suites, because the tests drive the UI.
2. **Dialect drift.** The backend catalog says `crm.lead.create` while the frontend
   checks `leads:write`. Only a `*` superadmin satisfies both, so granular roles appear
   to work in development (everyone is an admin) and fail in production.

Both are cheap to prevent on day one and brutal to retrofit — the second failure mode in
particular means touching every route and every gated control in the product.

## Options considered

**Two-part keys (`resource:action`).** Shorter and readable, but with 23 modules the
resource names collide immediately — `ticket:view` for help desk or for exam tickets?
Namespacing gets bolted on later, badly.

**Role checks in code (`if (user.role === 'teacher')`).** Simple until the first
customer wants a "Senior Teacher who can also approve". Then every branch is wrong, and
they are scattered through the codebase.

**Three-part keys with a catalog, enforced server-side.** More verbose, needs a
registry, and requires a guard on every route.

## Decision

**`module.resource.action`, everywhere, with one shared implementation.**

- The catalog in `packages/authz/src/catalog.ts` **is** the schema. A key not in it does
  not exist; the decorators throw at module load on an unknown key, and
  `authz:catalog-check` fails the PR.
- Wildcards are allowed **in grants only**, never in a requirement: `course.*`,
  `course.course.*`, `*`. `assertConcreteKey` rejects a wildcard in a required key —
  a route that asks for `course.*` is asking for nothing in particular.
- A shorter grant does **not** imply its children: `course.course` does not satisfy
  `course.course.view`. Implication must be explicit via `*`, so a grant can never
  widen by accident when a new action is added.
- **DENY always wins**, whatever its specificity. An administrator who revokes something
  expects it revoked, not out-argued by a broader ALLOW elsewhere.
- The frontend imports **the same matcher module** as the API guard. Dialect drift is
  not prevented by discipline; it is structurally impossible.

**Deny by default.** `PermissionsGuard` is registered globally in `app.module.ts`, not
per controller. A route with neither `@RequirePermission` nor `@Public()` is *rejected*
and logged as a programming error. Registering the guard per-controller would make a new
controller unprotected by default — the opposite failure mode.

Two CI gates make the runtime behaviour visible at review time:
`authz:route-coverage` (every route is explicitly authorized or explicitly public) and
`authz:catalog-check` (every key used exists; unused keys are reported as a notice, since
keys are legitimately catalogued ahead of the epic that enforces them).

## Consequences

**Accepted:** every new route needs a deliberate decision and a catalog entry — roughly
two minutes of work that cannot be skipped. Keys are verbose in code. The catalog is a
file people must remember to update, which is why the build breaks when they do not.

**Gained:** granular roles that actually work end to end; a role editor that can render
the full permission surface grouped by module; an access-review report that answers "who
can do what, and why"; and a denial log that surfaces over-restrictive roles as repeated
denials on the same key — which is how a badly designed role is found before a user
complains.

**Explicitly out of scope for the UI:** `<Can>` and nav filtering are UX affordances.
They exist so users are not shown doors they cannot open. They are never the boundary,
and no reviewer should accept "the button is hidden" as an authorization argument.
