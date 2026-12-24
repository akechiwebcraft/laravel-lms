-- Runs once on first boot of the local Postgres container.
-- Production gets the equivalent via Terraform + a migration job.

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- fuzzy search fallback
CREATE EXTENSION IF NOT EXISTS btree_gin;  -- GIN over custom_fields + scalars

-- Two roles, deliberately.
--   akechi_migrator  owns the schema and runs migrations.
--   akechi_app       runs the application and is subject to RLS.
-- The application role must never own tables: an owner implicitly bypasses RLS,
-- which would quietly defeat tenant isolation.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'akechi_app') THEN
    CREATE ROLE akechi_app LOGIN PASSWORD 'akechi_app';
  END IF;
END
$$;

GRANT CONNECT ON DATABASE akechi TO akechi_app;
GRANT USAGE ON SCHEMA public TO akechi_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO akechi_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO akechi_app;

-- RLS policies are created per table by Prisma migrations, following this shape:
--
--   ALTER TABLE <t> ENABLE ROW LEVEL SECURITY;
--   ALTER TABLE <t> FORCE  ROW LEVEL SECURITY;
--   CREATE POLICY tenant_isolation ON <t>
--     USING      (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
--     WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
--
-- The `nullif` is required, not stylistic. `current_setting(..., true)` returns NULL
-- only on a connection that has never bound the variable; after any SET LOCAL commits,
-- the GUC reverts to its reset value — the empty string — and `''::uuid` raises 22P02.
-- That turns a forgotten binding into an intermittent 500 on recycled pool connections
-- instead of an empty result. With the nullif, both cases yield NULL and the row is
-- excluded. Failing closed is the point.
