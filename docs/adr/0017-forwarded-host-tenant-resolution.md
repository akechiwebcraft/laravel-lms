# 0017 — Trusting `X-Forwarded-Host` for pre-session tenant resolution

**Status:** Accepted · 2026-09-26

## Context

Self-service sign-up (ADR 0016) needs to know which tenant a new account joins before
any session, token, or membership exists to derive it from — the visitor's address is
the only signal available. `TenantMiddleware` already resolves a tenant from the
connection's `Host` header for exactly this reason, and its own resolution-order
comment anticipated a header-based path: *"`X-Tenant-Id` header (used by the BFF, which
already resolved from cookie/session)"*.

Reachability testing (`/signup` came back 200, but showed "sign-up isn't available
here" on every host) surfaced that this path had never actually been wired end to end.
The web app's BFF talks to the API over one fixed internal address (`API_URL`); every
hand-written BFF call (`apps/web/src/lib/server/api-client.ts`'s `call()`) opens its own
connection to that address, so the API sees its own host, never the tenant subdomain
the browser is on. Confirmed directly: `curl -H "Host: sunrise.localhost" …` against the
API returns the tenant's real roles; a plain `fetch()` from Node with a `Host` header
set is silently ignored — `fetch` treats `Host` as a forbidden header, unlike a raw HTTP
client. Every existing feature avoids needing this: authenticated calls carry the tenant
in the JWT's `tid` claim (`AuthGuard` cross-checks `resolvedTenantId` against it when
both are present), and login/OAuth resolve tenant from the account's own membership
list when host resolution comes up empty. Sign-up has no account to fall back to.

## Decision

Forward the browser's real host from the BFF to the API on an explicit header —
`X-Forwarded-Host` — for the two pre-session calls that need it
(`registerableRoles`, `register`), and have `TenantMiddleware.resolveHost` trust it
ahead of the connection's own `Host`.

```ts
private resolveHost(req: AuthenticatedRequest): string | null {
  const forwarded = req.header('x-forwarded-host');
  const raw = forwarded ? forwarded.split(',')[0]?.trim() : req.hostname;
  return raw ? raw.split(':')[0]?.toLowerCase() || null : null;
}
```

Trusted unconditionally, **not** gated behind `TRUST_PROXY_HOPS` — that setting governs
a different concern (how many real reverse proxies sit in front of *inbound* traffic,
for `req.ip` and the rate limiter) and is `0` in every environment today. Gating this on
it would make the sign-up path's correctness depend on an unrelated infrastructure
setting nobody would think to check.

## Why trusting a client-adjacent header here doesn't weaken anything

This was flagged during implementation as touching shared, security-sensitive code, so
the reasoning is worth being explicit about:

- **Authenticated routes are unaffected.** `AuthGuard` already rejects any mismatch
  between `resolvedTenantId` and the JWT's `tid` claim. A forged header can change what
  `resolvedTenantId` says; it cannot move an authenticated action to a tenant the token
  doesn't belong to.
- **The two routes that treat this as the *sole* source of truth grant nothing new.**
  Self-registration on a tenant is already public by design — anyone can reach it by
  typing that tenant's real address into a browser. Trusting a header that names the
  same tenant changes *which origin someone went through* to reach that same,
  already-public capability; it does not create a capability that didn't exist.
- **Login's tenant disambiguation** only narrows *which of the caller's own
  memberships* a correct password authenticates into — it cannot grant access to a
  membership the account doesn't hold.

## Consequences

**Accepted:** any caller — not just the web BFF — can set `X-Forwarded-Host` on a
request to this API and influence tenant resolution for the pre-session routes. Given
the reasoning above this is not a new capability, but it does mean a future route that
starts trusting `resolvedTenantId` as sole authority for something *more* sensitive than
"which tenant does a new account join" or "which of my own memberships do I sign into"
must re-examine this assumption rather than inherit it silently.

**Gained:** self-service sign-up actually resolves a tenant end to end through the
standard web path, verified live (`curl` against the API directly, then the full
browser flow through `sunrise.localhost:3000` → account created → signed in →
landed on `/dashboard`). 6 unit tests on `TenantMiddleware` pin the precedence
(`X-Tenant-Id` > `X-Forwarded-Host` > connection `Host`) and the port-stripping /
comma-list parsing.
