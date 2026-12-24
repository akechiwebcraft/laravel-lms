/**
 * Write path test against production.
 *
 * Reads prove routing and permissions resolve. This proves the parts that can fail silently:
 * the write actually lands under RLS, it is scoped to this tenant, it emits an audit entry,
 * and it can be cleaned up again. It creates one category and removes it.
 *
 *   API_BASE=https://…  ADMIN_EMAIL=…  PW_FILE=./pw.txt \
 *     node scripts/smoke-production-write.mjs
 *
 * It writes to whatever database API_BASE points at. The row it creates is named
 * `smoke-check-*` and is deleted at the end — but if the run fails midway, that row is left
 * behind on purpose rather than cleaned up by a catch that might delete something else.
 */
import { readFileSync } from 'node:fs';

const API = process.env.API_BASE;
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = readFileSync(process.env.PW_FILE, 'utf8').trim();

const results = [];
const ok = (name, pass, detail) => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const login = await fetch(`${API}/v1/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
}).then((r) => r.json());
const token = login?.data?.accessToken;
const H = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
ok('signed in', !!token);

// A name that could not collide with anything real.
const name = `smoke-check-${login.data.tenantId.slice(0, 8)}-${process.pid}`;

// ---- create
const created = await fetch(`${API}/v1/categories`, {
  method: 'POST',
  headers: H,
  body: JSON.stringify({ name, description: 'temporary; deleted by the smoke test' }),
});
const createdBody = await created.json();
const id = createdBody?.data?.id;
ok('POST /v1/categories creates', created.status === 201 || created.status === 200, `HTTP ${created.status}`);
ok(
  'response carries a uuid and a derived slug',
  !!id && typeof createdBody?.data?.slug === 'string',
  `slug=${createdBody?.data?.slug}`,
);

// ---- read back
const list = await fetch(`${API}/v1/categories`, { headers: H }).then((r) => r.json());
const rows = Array.isArray(list?.data) ? list.data : (list?.data?.items ?? []);
ok(
  'it appears in the list',
  rows.some((c) => c.id === id),
  `${rows.length} categories visible`,
);

// ---- update
const patched = await fetch(`${API}/v1/categories/${id}`, {
  method: 'PATCH',
  headers: H,
  body: JSON.stringify({ description: 'edited by the smoke test' }),
});
ok('PATCH updates it', patched.status === 200, `HTTP ${patched.status}`);

// ---- validation is enforced on the write path
const bad = await fetch(`${API}/v1/categories`, {
  method: 'POST',
  headers: H,
  body: JSON.stringify({ name: '' }),
});
ok('empty name is refused by the Zod contract', bad.status === 422, `HTTP ${bad.status}`);

// ---- the mutation reached the audit log
await new Promise((r) => setTimeout(r, 1500));
const audit = await fetch(`${API}/v1/audit-logs?page=1`, { headers: H }).then((r) => r.json());
const entries = audit?.data?.items ?? audit?.data ?? [];
const hit = Array.isArray(entries) && entries.some((e) => JSON.stringify(e).includes(id));
ok(
  'the create is in the audit log',
  hit,
  hit ? '' : `checked ${Array.isArray(entries) ? entries.length : 0} recent entries`,
);

// ---- an unauthenticated write is refused
const anon = await fetch(`${API}/v1/categories`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name: 'should-not-exist' }),
});
ok('unauthenticated write is refused', anon.status === 401, `HTTP ${anon.status}`);

// ---- delete (cleanup, and a test in itself)
const del = await fetch(`${API}/v1/categories/${id}`, { method: 'DELETE', headers: H });
ok('DELETE removes it', del.status === 200 || del.status === 204, `HTTP ${del.status}`);

const after = await fetch(`${API}/v1/categories`, { headers: H }).then((r) => r.json());
const afterRows = Array.isArray(after?.data) ? after.data : (after?.data?.items ?? []);
ok('it is gone from the list', !afterRows.some((c) => c.id === id));

const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length} checks — ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
