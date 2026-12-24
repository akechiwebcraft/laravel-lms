# Architecture Decision Records

One file per decision that would surprise a new engineer. Format: context, options
considered, decision, consequences. **ADRs are never deleted** — a decision that is
reversed gets a new ADR that supersedes the old one, and the old one stays so the
reasoning trail survives.

Write an ADR when: the decision is expensive to reverse, a reasonable engineer would
choose differently, or you can imagine someone asking "why on earth is it like this?"
in six months. Do not write one for choices with an obvious default.

| # | Title | Status |
|---|---|---|
| [0001](0001-modular-monolith.md) | Modular monolith over microservices | Accepted |
| [0002](0002-shared-schema-multi-tenancy.md) | Shared-schema multi-tenancy with Postgres RLS | Accepted |
| [0003](0003-bff-cookie-auth.md) | BFF cookie auth; tokens never reach client JS | Accepted |
| [0004](0004-permission-key-convention.md) | `module.resource.action` keys and deny-by-default | Accepted |
| [0005](0005-provider-adapters.md) | Provider adapters for every external dependency | Accepted |
| [0006](0006-request-scoped-tenant-transaction.md) | Request-scoped tenant transaction binds `app.tenant_id` | Accepted |
| 0007 | Prisma migrations only; `db push` banned | Pending — decided, needs writing up |
| 0008 | Immutable published course versions | Pending — write before E6 |
| 0009 | Server-authoritative exam timer and paper snapshots | Pending — write before E13 |
| 0010 | JSONB custom fields designed in from day one | Pending — write before E6 |
| 0011 | Meilisearch before OpenSearch | Pending — write before E10 |
| [0012](0012-realtime-notification-delivery.md) | Long-polling for real-time notifications, not sockets (yet) | Accepted |
| [0013](0013-compliance-precedence-and-erasure-shape.md) | Legal holds beat everything, and erasure never rewrites the audit log | Accepted |
| [0014](0014-multi-region.md) | Multi-region and data residency | Accepted |
| [0015](0015-server-refresh-over-client-cache.md) | `router.refresh()` in a transition, not a client cache | Accepted |
| [0016](0016-self-service-signup-role-scope.md) | Self-service sign-up: filter by role scope, not by name | Accepted |
| [0017](0017-forwarded-host-tenant-resolution.md) | Trusting `X-Forwarded-Host` for pre-session tenant resolution | Accepted |
| [0018](0018-video-embed-sdk-sandbox-tradeoff.md) | Provider SDKs for video embeds, and the `sandbox` attribute they cost | Accepted |

Statuses: **Proposed** (under discussion) · **Accepted** (in force) ·
**Superseded by NNNN** · **Deprecated** (no longer relevant).
