# 14 — Custom fields: design

**Status:** design accepted, implementation deferred to **P5 / E27** (per `docs/10-ROADMAP.md`).
**Written:** 2026-07-26, as the Phase-2 deliverable the tracker has carried since the roadmap was drawn.
**Related:** `docs/04-DATABASE.md` §2 (the `custom_fields` convention), `docs/03-ARCHITECTURE.md` ADR 0010, risk #10 in `docs/00-MASTER.md`.

---

## 1. Why this document exists in Phase 2

Custom fields are the single most expensive thing to retrofit in a multi-tenant product, because
they touch every layer at once: the table, the query, the API contract, the form, the table view,
the import, the export, the search index and the audit diff. A codebase that adds them in year two
rewrites all nine.

So the *shape* is decided now, while there are eleven modules instead of thirty, and two decisions
that would be costly to reverse are already in the code:

- **Storage is `custom_fields JSONB NOT NULL DEFAULT '{}'` on the entity's own table**, not a
  key-value side table. Two models carry the column today (`tenants`, `users`) and every table
  created from here on adds it — a one-line migration each, versus a data migration later.
- **Definitions are metadata rows, not code.** A tenant admin adds a field; nobody deploys.

Nothing in this document ships in Phase 2. What ships is the constraint that Phase 3 and 4 modules
must not violate.

---

## 2. Rejected alternatives, and why

| Approach | Why not |
|---|---|
| **EAV side table** (`field_values(entity_type, entity_id, field_id, value)`) | Every list query becomes N joins or a pivot; filtering on two custom fields at once is a self-join per field. Postgres has a JSON type and a GIN index — using rows to emulate one is choosing the slow path deliberately. |
| **Column-per-field DDL** (`ALTER TABLE … ADD COLUMN cf_favourite_colour`) | A tenant-triggered DDL statement on a shared table. Locks, migration drift, a 1,600-column ceiling, and one tenant's field in every other tenant's schema. |
| **Separate table per tenant** | Kills the shared-schema model (ADR 0002) and with it RLS, connection pooling and every "count across tenants" query the platform needs. |
| **Document store alongside Postgres** | A second consistency domain for data that must be transactional with the row it belongs to. |

JSONB costs one thing the alternatives don't: **the database cannot enforce the field's type**.
That is answered in §5 — validation is compiled from the definitions and enforced in one place, the
same way every other shape in this codebase is enforced by a Zod contract rather than a check
constraint.

---

## 3. Data model

Two metadata tables plus one enum, in the existing shared schema. Both are tenant-owned, so RLS
covers them automatically (`prisma/rls.ts` derives the policy from the `tenant_id` column).

```prisma
/// Which entities a tenant may extend. Seeded, not user-created: a field can only hang off a
/// table that actually has a `custom_fields` column, and that is a code fact.
enum CustomFieldEntity {
  COURSE
  USER
  ENROLLMENT
  BATCH
  LESSON
  // …one per table carrying custom_fields. Adding a value is a migration + a column.
}

enum CustomFieldKind {
  TEXT
  LONG_TEXT
  NUMBER
  BOOLEAN
  DATE
  SELECT        // one of `options`
  MULTI_SELECT  // any of `options`
  EMAIL
  URL
  // Deliberately absent in v1: FILE (needs the attachment model), FORMULA (needs an
  // expression evaluator), RELATION (needs a cross-entity integrity story).
}

model CustomFieldDefinition {
  id          String            @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  tenantId    String            @map("tenant_id") @db.Uuid
  entity      CustomFieldEntity
  /// The JSONB key. Immutable once created — renaming it would orphan every stored value.
  key         String
  label       String
  kind        CustomFieldKind
  helpText    String?           @map("help_text")
  required    Boolean           @default(false)
  /// SELECT/MULTI_SELECT only: [{ value, label }]. Removing an option does not rewrite rows.
  options     Json?
  /// Kind-specific bounds: { min, max } for NUMBER, { maxLength, pattern } for TEXT.
  validation  Json?
  defaultValue Json?            @map("default_value")
  /// Display order within the entity's form and table.
  position    Int               @default(0)
  /// Archived rather than deleted: stored values stay readable and exports stay honest.
  archivedAt  DateTime?         @map("archived_at")
  createdAt   DateTime          @default(now()) @map("created_at")
  updatedAt   DateTime          @updatedAt @map("updated_at")

  tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)

  @@unique([tenantId, entity, key])
  @@index([tenantId, entity, archivedAt])
  @@map("custom_field_definitions")
}
```

**No `custom_field_values` table.** Values live in the entity's `custom_fields` column:

```sql
-- Per entity table, in the migration that adds the first field to it:
ALTER TABLE courses ADD COLUMN custom_fields JSONB NOT NULL DEFAULT '{}';
CREATE INDEX courses_custom_fields_gin ON courses USING GIN (custom_fields jsonb_path_ops);
```

`jsonb_path_ops` rather than the default `jsonb_ops`: it indexes paths-with-values only, which is
smaller and faster for the `@>` containment queries filtering actually uses. The trade is that
key-existence queries (`?`) are not served — a filter is always "field X equals/contains Y", never
"field X is present", so nothing is lost.

### Layouts

Explicitly **not** in v1. `position` on the definition orders fields in one list under the built-in
form. A layout editor (sections, columns, per-role visibility) is a second product with its own
metadata; shipping it as an afterthought produces a worse version of both. It appears in the
roadmap after custom fields are in use and there is evidence of what people actually rearrange.

---

## 4. Limits, and why each exists

Per tenant, per entity, enforced at definition time:

| Limit | Value | Reason |
|---|---|---|
| Fields per entity | 50 | A form with 51 extra fields is a data-modelling problem, not a limit problem. Also bounds the JSONB row size and the GIN index. |
| Key length | 40 | Keys appear in every stored row; long keys are pure storage overhead multiplied by row count. |
| Value size | 4 KB per field, 64 KB per row | An unbounded JSONB column is a way to store a file in a row. LONG_TEXT that needs more belongs in a content field. |
| Options per SELECT | 200 | Beyond that it is a lookup table, and that is the RELATION kind this version does not have. |

The row limit is checked on write, not just per field: fifty 4 KB fields would otherwise be 200 KB
of JSONB on a row Postgres has to TOAST and de-TOAST on every read.

---

## 5. Validation

The pattern the codebase already uses everywhere: **one Zod schema, compiled from the definitions,
shared by the API and the form** (`packages/contracts`). Nothing hand-writes a custom-field check.

```ts
// packages/contracts/src/platform/custom-fields.ts
export function customFieldsSchema(defs: CustomFieldDefinition[]): z.ZodType<Record<string, unknown>> {
  const shape: z.ZodRawShape = {};
  for (const def of defs) {
    if (def.archivedAt) continue;               // archived fields accept no new values…
    shape[def.key] = def.required ? kindSchema(def) : kindSchema(def).optional();
  }
  // `.strict()` is the whole point: an unknown key is a typo or a stale client, and silently
  // storing it means the value is invisible to every form, filter and export.
  return z.object(shape).strict();
}
```

Three rules fall out of that and are worth stating, because each is a bug someone will otherwise
write:

1. **Unknown keys are rejected, not merged.** A `.passthrough()` here turns the column into a
   junk drawer that no UI can render and no export includes.
2. **An archived field's stored values remain readable** — reads use no schema, writes use the
   compiled one. Archiving must not make history unreadable.
3. **Validation runs in the service, inside the request's tenant transaction** (ADR 0006), because
   the definitions are tenant-owned rows and must be read through the bound client.

### Caching

Definitions change rarely and are read on every write. They are cached per `(tenantId, entity)`
with the same version-keyed pattern as permission grants (`GrantsService`): a `customFieldsVersion`
counter on the tenant, bumped on any definition change, forms part of the cache key. No TTL
guessing, no stale-form-accepts-removed-field window.

---

## 6. API surface

```
GET    /platform/custom-fields?entity=COURSE     platform.fields.view
POST   /platform/custom-fields                   platform.fields.manage
PATCH  /platform/custom-fields/:id               platform.fields.manage
POST   /platform/custom-fields/:id/archive       platform.fields.manage
```

Two catalog keys, not one: viewing what fields exist is what every *editor* of the entity needs
(the form has to render), while defining them is an administrator's job. Splitting them is the
difference between "a teacher can fill in the field" and "a teacher can invent fields".

Values are **not** their own endpoint. They arrive and leave in the entity's own payload:

```json
{ "title": "Algebra I", "level": "BEGINNER", "customFields": { "board": "CBSE", "seats": 40 } }
```

A separate values endpoint would make a course update two requests that can half-fail.

### Filtering

`GET /courses?cf.board=CBSE` compiles to a single `@>` containment predicate against the GIN
index. Only equality and contains in v1: ranges over JSONB numbers need per-field expression
indexes to stay fast, and that decision needs real usage to make well.

---

## 7. What every other module owes this design

The reason this document exists in Phase 2. Any module built from here on must:

1. **Add `custom_fields JSONB NOT NULL DEFAULT '{}'` + a GIN index** in its first migration, and
   add its enum value to `CustomFieldEntity`. One line each now; a data migration later.
2. **Include `customFields` in its create/update contracts** as `z.record(z.unknown()).optional()`,
   validated by the compiled schema in the service.
3. **Carry `customFields` through every snapshot.** The trap is already documented from E9.7: course
   version *restore* rebuilds from the snapshot, so a field the snapshot omits is **erased on every
   restore**. Any new persisted field — `custom_fields` included — must join the version schema,
   `snapshot()`, `restore()` and the diff.
4. **Include them in the audit diff.** The audit `before`/`after` already store whole JSON
   snapshots, so custom fields appear for free — provided the service passes the full row and not
   a hand-picked subset.
5. **Not index them speculatively.** One GIN index per table; no per-field indexes until a filter
   is slow in production (`docs/04-DATABASE.md` rule 5: no index without a query that uses it).

## 8. Open questions for E27

- **Search.** The Meilisearch documents are built per course from a fixed field list. Do custom
  fields become searchable text by default, per-field opt-in, or not at all? Opt-in is the likely
  answer (a private internal note should not surface in a learner's search), which means a
  `searchable` boolean on the definition and a reindex on toggle.
- **Import/export.** The CSV import wizard (P4) must map columns onto custom fields as first-class
  targets, and export must include them. Column *headers* are labels, but the mapping must key on
  the immutable `key`, or a renamed label breaks every saved mapping.
- **Per-role visibility.** A field only some roles may see is a field-level permission, which the
  catalog does not model. Probably `visibleTo: string[]` (role keys) on the definition rather than
  a new permission per field — 50 fields must not mean 50 catalog keys.
