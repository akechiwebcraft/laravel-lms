# 0016 — Self-service sign-up: which roles activate immediately

**Status:** Accepted · 2026-09-26

## Context

Every account until now was created one of two ways: an admin's invitation
(`InvitationService.accept`, role chosen by the inviter) or an OAuth handoff that still
required an existing membership to reach anything. FR-IDN-1 also specifies plain
email+password registration, and nothing implemented it — there was no `/signup` and no
`POST /auth/register`.

Adding one raises a question none of the existing flows had to answer: an invitation's
role is always chosen by someone who already holds `identity.invitation.create` inside
that tenant. A public sign-up form has no such person in the loop, so which roles is it
allowed to hand out with no admin involved at all?

`packages/authz/src/catalog.ts` currently defines eleven role templates. Ten are scoped
to a single institute (`institute-admin` down to `student`, `parent`, `content-author`,
…). One is not: `super-admin`, `defaultScope: 'GLOBAL'`, `grants: ['*']` — the platform
operator role, every permission, no tenant binding at all.

## Decision

**Filter self-service roles by `defaultScope`, not by name.**

```ts
const SELF_SERVICE_ROLE_KEYS = new Set(
  ROLE_TEMPLATES.filter((t) => t.defaultScope !== 'GLOBAL').map((t) => t.key),
);
```

Every tenant-scoped role — including `institute-admin`, the highest role that exists
*within* an institute — activates immediately on sign-up, no admin approval step. Only
`super-admin` is excluded, and it is excluded categorically: a template gains this
exclusion by declaring `defaultScope: 'GLOBAL'`, not by a maintainer remembering to add
its key to a blocklist the next time someone extends the catalog. `RegistrationService`
re-validates `roleKey` against this set server-side on every call — the role list a
sign-up page renders is a convenience, never the authority, same as every other permission
decision in this codebase (`docs/06-RBAC.md` §2, ADR 0004).

`tenantId` is resolved the same way `login` and `oauth` resolve it: from the host, by
`TenantMiddleware`, before the handler runs. It is never read from the request body. A
sign-up POST cannot name an arbitrary tenant to join — only the one whose address it
arrived on.

## Why not exclude more, and why not gate the rest behind approval

Two narrower options were considered and rejected:

- **Learner-side roles only (`student`, `parent`)**, everything else invite-only. Safer
  by a wider margin, but confines self-service to the two roles least likely to be the
  ones an institute actually wants a public form for — a small business's own staff
  signing up as `teacher` or `finance-officer` for their own newly-provisioned tenant is
  exactly the kind of onboarding friction self-service exists to remove.
- **All roles, staff roles pending admin approval.** Closer to industry norm for a
  privileged role, but needs a pending-account state, an approval queue, and a
  notification path that do not exist anywhere in this codebase yet — a second feature
  bolted onto this one.

The chosen line — every *tenant* role immediate, the one *platform* role excluded — was a
deliberate choice to accept the wider surface in exchange for no new approval workflow.
It holds only because `super-admin` is structurally different from the other ten: it is
the one template with no tenant to scope a self-granted membership to in the first place,
so admitting it is not "one role needs stricter handling", it is "this account model does
not apply to it at all."

## Consequences

**Accepted:** an institute-admin account can be created by anyone who reaches that
institute's sign-up page, with no invitation and no other admin's approval. This is a
wider blast radius per tenant than the invitation-only model gave every other role, and
it depends entirely on the scope filter continuing to be checked server-side — a
regression here (trusting a client-supplied role list, or a future template that should
be `GLOBAL` but is miscategorised as `TENANT`) reopens exactly the risk this ADR accepted
narrowly for ten roles and refused for one.

**Not built:** an approval queue for any tenant role, and email verification for a
self-reported address (`emailVerifiedAt: null` at creation — honest data, since nothing
here proves it, unlike an invitation token or an OAuth provider's assertion). Both are
extensions this decision leaves room for, not gaps it claims to close.

**Gained:** FR-IDN-1 implemented, and a filter that stays correct by construction — a new
role template is self-service by default unless it is deliberately marked `GLOBAL`, which
is the safer default for a tenant-scoped product to fail toward.
