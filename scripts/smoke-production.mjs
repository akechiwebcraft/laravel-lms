/**
 * Production smoke test — a deployed frontend against a live API.
 *
 * Drives the real browser path: the BFF login route sets an httpOnly cookie, and every
 * subsequent request carries that cookie exactly as a browser would. Nothing here talks to
 * the API with a bearer token except the section that deliberately checks the API directly.
 *
 *   WEB_URL=https://…  API_BASE=https://…  ADMIN_EMAIL=…  PW_FILE=./pw.txt \
 *     node scripts/smoke-production.mjs
 *
 * Read-only apart from logging in and out. `smoke-production-write.mjs` covers the write
 * path (create → read → update → delete, plus the audit entry).
 *
 * Two traps this script exists to remember, both of which produced false failures the first
 * time round and cost more time than the real bugs:
 *
 *  1. Strip <script> and <style> before looking for error copy. The error boundary ships in
 *     the client bundle, so "Something went wrong" appears in the HTML of every healthy page.
 *     Searching raw HTML reports all 51 pages as broken when none are.
 *  2. Lists are fetched in React Server Components through the api-client, NOT over the BFF.
 *     Most /api/* routes are mutation-only and answer 405 to a GET. Asserting GET against
 *     them tests an assumption, not the product.
 */
import { readFileSync } from 'node:fs';

const WEB = process.env.WEB_URL;
const API = process.env.API_BASE;
const EMAIL = process.env.ADMIN_EMAIL;
const PASSWORD = readFileSync(process.env.PW_FILE, 'utf8').trim();

let cookie = '';
const results = [];

function record(section, name, ok, detail) {
  results.push({ section, name, ok, detail });
  const mark = ok ? 'PASS' : 'FAIL';
  console.log(`${mark}  [${section}] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function req(url, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (cookie) headers.cookie = cookie;
  const res = await fetch(url, { ...opts, headers, redirect: 'manual' });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  for (const c of setCookie) {
    const [pair] = c.split(';');
    if (pair?.startsWith('akechi_session=')) cookie = pair;
  }
  return res;
}

async function main() {
  // ---------------------------------------------------------------- 1. reachability
  console.log('\n=== 1. Reachability ===');
  {
    const r = await req(`${WEB}/login`);
    record('reach', 'GET /login', r.status === 200, `HTTP ${r.status}`);
    const html = await r.text();
    record('reach', 'login page renders the form', /type="password"|name="password"/i.test(html));
    record('reach', 'no API URL leaked into HTML', !html.includes('azurecontainerapps.io'));
  }
  {
    const r = await req(`${API}/health/ready`);
    const j = await r.json().catch(() => ({}));
    record(
      'reach',
      'API /health/ready',
      r.status === 200 && j?.data?.checks?.database === 'ok',
      `HTTP ${r.status} db=${j?.data?.checks?.database}`,
    );
  }

  // ---------------------------------------------------------------- 2. auth guard
  console.log('\n=== 2. Unauthenticated access is refused ===');
  for (const path of ['/dashboard', '/admin/users', '/courses', '/settings']) {
    const r = await req(`${WEB}${path}`);
    const redirected = r.status === 307 || r.status === 302 || r.status === 303;
    const loc = r.headers.get('location') ?? '';
    record(
      'guard',
      `GET ${path} unauthenticated`,
      redirected && /login/.test(loc),
      `HTTP ${r.status} -> ${loc || '(no location)'}`,
    );
  }

  // ---------------------------------------------------------------- 3. login via BFF
  console.log('\n=== 3. Login through the BFF ===');
  {
    const r = await req(`${WEB}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
    });
    const body = await r.json().catch(() => ({}));
    record(
      'auth',
      'POST /api/auth/login',
      r.status === 200 && body.status === 'authenticated',
      `HTTP ${r.status} status=${body.status}`,
    );

    const raw = (r.headers.getSetCookie?.() ?? []).find((c) => c.startsWith('akechi_session='));
    record('auth', 'session cookie is httpOnly', !!raw && /httponly/i.test(raw));
    record('auth', 'session cookie is Secure', !!raw && /secure/i.test(raw));
    record('auth', 'session cookie is SameSite', !!raw && /samesite/i.test(raw));
    record(
      'auth',
      'no token in the JSON response',
      !JSON.stringify(body).includes('eyJ'),
      'accessToken must not reach client JS',
    );
  }
  {
    const r = await req(`${WEB}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, password: 'definitely-the-wrong-password' }),
    });
    record('auth', 'wrong password is refused', r.status === 401 || r.status === 400, `HTTP ${r.status}`);
  }

  // ---------------------------------------------------------------- 4. CSRF
  console.log('\n=== 4. Cross-site write is rejected ===');
  // The check lives on the data proxies, not the auth routes. SameSite=lax is the primary
  // defence (a cross-site POST carries no cookie at all); this header check is the second layer.
  for (const base of ['/api/crm/leads', '/api/finance/invoices', '/api/assess/assessments']) {
    const r = await fetch(`${WEB}${base}`, {
      method: 'POST',
      headers: { cookie, 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
      body: '{}',
      redirect: 'manual',
    });
    record('csrf', `cross-site POST ${base} rejected`, r.status === 403, `HTTP ${r.status}`);
  }
  {
    // ...and the check must discriminate, not blanket-reject: same-origin must get past it.
    const r = await fetch(`${WEB}/api/crm/leads`, {
      method: 'POST',
      headers: { cookie, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      body: '{}',
      redirect: 'manual',
    });
    record('csrf', 'same-origin POST is not rejected as cross-site', r.status !== 403, `HTTP ${r.status}`);
  }

  // ---------------------------------------------------------------- 5. pages
  console.log('\n=== 5. Authenticated pages render ===');
  const pages = [
    '/dashboard',
    '/courses',
    '/students',
    '/teachers',
    '/batches',
    '/attendance',
    '/gradebook',
    '/assessments',
    '/assignments',
    '/certificates',
    '/learn',
    '/learn/assessments',
    '/learn/assignments',
    '/learn/path',
    '/learn/practice',
    '/crm',
    '/crm/applications',
    '/crm/settings',
    '/finance',
    '/finance/pricing',
    '/finance/reports',
    '/hr/staff',
    '/hr/leave',
    '/hr/register',
    '/reports',
    '/exports',
    '/settings',
    '/live',
    '/qa',
    '/risk',
    '/placements',
    '/interviews',
    '/marketplace',
    '/family',
    '/admin',
    '/admin/users',
    '/admin/roles',
    '/admin/audit',
    '/admin/branding',
    '/admin/categories',
    '/admin/courses',
    '/admin/invitations',
    '/admin/site',
    '/admin/platform',
    '/admin/webhooks',
    '/admin/compliance',
    '/admin/evidence',
    '/admin/fields',
    '/admin/grade-scales',
    '/admin/question-banks',
    '/admin/deliveries',
  ];
  let pageOk = 0;
  const pageFail = [];
  const stubs = [];
  for (const p of pages) {
    const r = await req(`${WEB}${p}`);
    if (r.status !== 200) {
      pageFail.push(`${p} HTTP ${r.status}`);
      continue;
    }
    const html = await r.text();

    // Strip scripts and styles FIRST. The error-boundary component ships in the client
    // bundle and its copy ("Something went wrong") is inlined into every page's RSC
    // payload — searching raw HTML for it marks all 51 pages as broken when none are.
    const text = html
      .replace(/<script[\s\S]*?<\/script>/g, ' ')
      .replace(/<style[\s\S]*?<\/style>/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (/Something went wrong|Application error/i.test(text)) {
      pageFail.push(`${p} (error boundary rendered)`);
      continue;
    }
    // The shell proves the layout, session and nav all resolved server-side.
    if (!text.includes('Skip to content')) {
      pageFail.push(`${p} (no app shell)`);
      continue;
    }
    if (/not built yet/i.test(text)) stubs.push(p);
    pageOk++;
  }
  record(
    'pages',
    `${pageOk}/${pages.length} pages rendered with the app shell`,
    pageFail.length === 0,
    pageFail.length ? `failed: ${pageFail.join(', ')}` : '',
  );
  console.log(`      (${stubs.length} of those are honest ModuleStubs: ${stubs.join(', ') || 'none'})`);

  // ---------------------------------------------------------------- 6. BFF data
  console.log('\n=== 6. BFF data endpoints ===');
  // Only routes that actually export a GET handler. Lists are fetched in React Server
  // Components through the api-client, not over the BFF — most /api/* routes are mutations,
  // so asserting GET against them tests nothing but my own assumption.
  const endpoints = [
    ['/api/session', 'session'],
    ['/api/audit-logs?page=1', 'audit log'],
    ['/api/notifications', 'notifications'],
    ['/api/notifications/unread-count', 'unread count'],
    ['/api/notifications/preferences', 'notification prefs'],
    ['/api/search?q=course', 'search'],
    ['/api/search/suggest?q=co', 'search suggest'],
    ['/api/saved-searches', 'saved searches'],
    ['/api/ai/status', 'ai status'],
  ];
  let epOk = 0;
  const epFail = [];
  for (const [path, label] of endpoints) {
    const r = await req(`${WEB}${path}`);
    // 200 = data; 404 = this BFF path is not mounted (recorded, not a crash).
    if (r.status === 200) epOk++;
    else epFail.push(`${label} ${path} HTTP ${r.status}`);
  }
  record(
    'bff',
    `${epOk}/${endpoints.length} BFF endpoints returned 200`,
    epFail.length === 0,
    epFail.length ? epFail.join(' | ') : '',
  );

  // ---------------------------------------------------------------- 7. API direct
  console.log('\n=== 7. API direct (bearer) ===');
  const login = await fetch(`${API}/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  }).then((r) => r.json());
  const token = login?.data?.accessToken;
  record('api', 'API issues an access token', !!token);
  const auth = { authorization: `Bearer ${token}` };

  // `/tenants/current/members` is deliberately gone — the people directory moved to
  // `GET /users` when user administration was built, so a 404 there is correct.
  const apiPaths = [
    '/v1/auth/me',
    '/v1/tenants/current',
    '/v1/tenants/current/settings',
    '/v1/users',
    '/v1/courses',
    '/v1/authz/roles',
    '/v1/authz/permissions',
    '/v1/audit-logs',
    '/v1/categories',
    '/v1/notifications',
    '/v1/platform/flags',
    // No top-level /batches: a batch belongs to a course (GET /courses/:id/batches).
    // Assessments are /v1/assessments — the module is `assess`, the route is not.
    '/v1/invitations',
    '/v1/crm/leads',
    '/v1/assessments',
    '/v1/hr/staff',
    '/v1/finance/invoices',
    '/v1/exports',
    '/v1/reports',
  ];
  let apiOk = 0;
  const apiFail = [];
  for (const p of apiPaths) {
    const r = await fetch(`${API}${p}`, { headers: auth });
    if (r.status === 200) apiOk++;
    else apiFail.push(`${p} HTTP ${r.status}`);
  }
  record(
    'api',
    `${apiOk}/${apiPaths.length} API endpoints returned 200`,
    apiFail.length === 0,
    apiFail.length ? apiFail.join(' | ') : '',
  );

  {
    const r = await fetch(`${API}/v1/courses`);
    record('api', 'API refuses an unauthenticated request', r.status === 401, `HTTP ${r.status}`);
  }
  {
    const r = await fetch(`${API}/v1/auth/me`, { headers: { authorization: 'Bearer not-a-jwt' } });
    record('api', 'API refuses a forged token', r.status === 401, `HTTP ${r.status}`);
  }

  // ---------------------------------------------------------------- 8. public site
  console.log('\n=== 8. Public surfaces ===');
  {
    // The institute has not put its site online, so 404 is the CORRECT answer — and it must
    // be the same 404 an unknown institute gets, or the URL enumerates customers.
    const known = await req(`${WEB}/s/akechi`);
    const unknown = await req(`${WEB}/s/definitely-not-a-real-institute`);
    record(
      'public',
      'offline site and unknown institute answer identically',
      known.status === unknown.status,
      `both HTTP ${known.status}`,
    );
  }

  // ---------------------------------------------------------------- 9. logout
  console.log('\n=== 9. Logout ===');
  {
    const r = await req(`${WEB}/api/auth/logout`, {
      method: 'POST',
      headers: { 'sec-fetch-site': 'same-origin' },
    });
    record('logout', 'POST /api/auth/logout', r.status === 200 || r.status === 204, `HTTP ${r.status}`);
    const after = await fetch(`${WEB}/dashboard`, { headers: { cookie }, redirect: 'manual' });
    record(
      'logout',
      'dashboard refused after logout',
      [302, 303, 307].includes(after.status),
      `HTTP ${after.status}`,
    );
  }

  // ---------------------------------------------------------------- summary
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${'='.repeat(60)}`);
  console.log(
    `TOTAL ${results.length} checks — ${results.length - failed.length} passed, ${failed.length} failed`,
  );
  if (failed.length) {
    console.log('\nFAILURES:');
    for (const f of failed) console.log(`  [${f.section}] ${f.name}${f.detail ? ` — ${f.detail}` : ''}`);
  }
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error('smoke runner crashed:', e);
  process.exit(2);
});
