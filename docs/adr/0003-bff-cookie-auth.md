# 0003 — BFF cookie auth; tokens never reach client JavaScript

**Status:** Accepted · 2026-07-22

## Context

The product is one Next.js application serving every role, talking to one API. We need a
session mechanism that survives the realistic threat: an XSS bug somewhere in a large
surface area — a rich-text renderer, a third-party embed, a dependency — reading
whatever the browser will hand it.

## Options considered

**A. Access token in `localStorage`.** The default in most SPA tutorials. Any successful
XSS reads the token and exfiltrates it; the attacker then has a valid session from their
own machine, and revocation requires blacklisting. The convenience is real and the
downside is unbounded.

**B. Token in memory only, refresh in an httpOnly cookie.** Better — the access token
dies with the tab. But it still lives in JS for its lifetime, so XSS during that window
still wins, and every hard refresh needs a silent refresh round trip before the first
render.

**C. BFF pattern.** The browser holds only an opaque, httpOnly session cookie. The
Next.js server exchanges it for the JWT and attaches that server-side. No token is ever
present in client JavaScript.

## Decision

**Option C.**

- Browser holds `ak_session`: httpOnly, Secure, SameSite=Lax, domain-scoped.
- Next.js route handlers under `/app/api/*` proxy to the API, attaching the JWT.
- Access token 15 minutes; refresh token 30 days, **rotated on every use**, with reuse
  detection that revokes the entire token family and raises a security event. A replayed
  refresh token is either theft or a bug, and both deserve the same response.
- A second cookie, `ak_user`, is **not** httpOnly and carries display-only data (name,
  avatar, locale) so the first paint does not wait on a round trip. It is documented in
  code as untrusted and must never be read for an authorization decision. This is the
  one place where a reader could reasonably mistake convenience for authority, so it is
  called out explicitly rather than left to be inferred.
- Cookie-authenticated routes reject cross-site writes via `Sec-Fetch-Site`, with a
  double-submit token as the fallback for older clients.

## Consequences

**Accepted:** the web app cannot call the API directly from the browser — every request
goes through the BFF, which is one more hop (~5–15ms in-region) and one more thing to
scale. Native mobile clients, if we ever build them, need a different flow (PKCE with
tokens in the platform keychain); the API supports bearer tokens already, so this is
additive rather than a redesign.

**Gained:** XSS cannot steal a session token, because there is no token to steal.
Server-side refresh means no silent-refresh flash on load. The BFF is also the natural
place for response shaping, short-TTL caching of facet lists, and per-route CSRF checks.

**Constraint this imposes on every feature:** anything that needs the API from the
browser goes through a route handler. "Just call the API directly from this component"
is not available, and reviewers should reject it — one exception makes the guarantee
worthless.
