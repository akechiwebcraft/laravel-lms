# ADR 0012 — Long-polling for real-time notifications, not sockets (yet)

**Status:** Accepted · **Date:** 2026-07-26 · **Epic:** E11.9

## Context

The notification bell polled the unread count every 60 seconds (E11.1). That is a poor
experience — a learner enrolled while looking at the page waits up to a minute to see it —
and it is wasteful: every signed-in tab issues a request a minute whether or not anything
happened.

The stack (`CLAUDE.md`) lists Socket.IO, so the obvious answer is a socket. Three things in
this codebase make that more expensive than it first looks:

1. **Tokens never reach client JS (ADR 0003).** The browser holds an httpOnly cookie and
   talks only to the Next.js BFF; the JWT is attached server-side. A browser socket to the
   API would need either a public API origin plus CORS — breaking the single-entry model —
   or a short-lived ticket endpoint, which is a second authentication path to design, test
   and keep secure.
2. **Every response goes through the envelope interceptor**, which maps each emitted value
   into `{ data, meta }`. A Nest `@Sse()` route emits many values, so SSE would need both
   global interceptors — the two most central pieces of the request pipeline — taught to
   skip it.
3. **Requests are wrapped in a tenant transaction (ADR 0006)** with a 10-second cap. Any
   long-lived connection must opt out of it and take its own short units of work instead.

Point 3 applies to *any* long-lived approach. Points 1 and 2 apply only to sockets and SSE.

## Options considered

- **Socket.IO** — the documented stack. Bidirectional, which notifications do not need;
  costs a ticket-based auth path and a browser-reachable API origin.
- **Server-Sent Events through the BFF** — the right shape (one-way, server→client) and no
  new dependency, but requires changing the envelope and tenant interceptors to recognise
  streaming routes.
- **Long-polling the existing count endpoint** — the client asks "tell me when the unread
  count is no longer N"; the server holds the request until it changes or a bounded timeout
  expires. One ordinary JSON response: the envelope, correlation id and problem+json filter
  all keep working unchanged.

## Decision

**Long-poll `GET /notifications/unread-count?waitFor=N`.** The request is held for at most
25 seconds, checking every 2 seconds in its own short tenant transaction, and returns as
soon as the count differs — or returns the current count at the deadline. The client loops.

The route carries a new `@NoTenantTransaction()` marker so the global interceptor does not
hold one transaction open for the whole wait; the per-check reads open and close their own.

Practically this gives ~2-second latency instead of 60, and one held connection per tab
instead of a request per minute — the user-visible half of "real-time" — for a fraction of
the machinery. The endpoint's *contract* is unchanged (`{ unread }`), so the transport can
be replaced without touching the client's model of it.

## Consequences

- **A held request per active tab.** Node handles that well (no database connection is held
  between checks), but it is a real resource and the 25-second cap is what bounds it.
- **~2-second granularity, not instant.** The check interval is the floor. Good enough for a
  badge; not good enough for, say, a live-class cursor.
- **Still polling, honestly.** The database is asked every 2 seconds per waiting client. That
  is cheaper than it sounds (an indexed COUNT on one user's rows) but it does not scale to
  tens of thousands of idle tabs. **The upgrade path is Postgres `LISTEN`/`NOTIFY`** —
  `pg_notify` inside the producer's transaction is delivered *on commit*, which solves the
  "don't announce a rolled-back notification" problem exactly — fanned out to held requests
  or to SSE. That change is invisible to the client.
- **Socket.IO is not dropped, it is deferred** to the first feature that actually needs
  bidirectional, low-latency traffic (live classes, E15). This ADR should be revisited then,
  because that feature pays the ticket-auth cost anyway and notifications could ride along.
- The client keeps a plain-poll fallback, so a proxy that buffers or kills held requests
  degrades to the old behaviour rather than to a dead badge.
