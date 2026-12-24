import AxeBuilder from '@axe-core/playwright';
import { expect, type APIRequestContext, type APIResponse, type Locator, type Page } from '@playwright/test';

/**
 * Seeded demo account (apps/api/prisma/seed). Rajesh belongs to exactly one tenant, so
 * login goes straight through to the dashboard with no tenant-selection step.
 */
export const TEST_USER = {
  email: 'rajesh@sunrise.local',
  password: 'Akechi!2026',
  name: 'Rajesh Kumar',
} as const;

/**
 * The page's own error banner.
 *
 * `getByRole('alert')` is ambiguous after any client-side navigation: Next.js keeps a
 * `role="alert"` route announcer in the body, so a bare role query resolves to two nodes
 * and fails strict mode. This excludes it.
 */
export function pageAlert(page: Page) {
  return page.locator('[role="alert"]:not(#__next-route-announcer__)');
}

/**
 * Fill a React-controlled input and make sure the value survives.
 *
 * A `fill` that lands before hydration is discarded when the component mounts with its initial
 * state, and Playwright reports success — it did type into the DOM. The value is simply gone.
 * Asserting afterwards catches it, but does not fix it; the fix is to retry the fill until it
 * sticks, which `toPass` does with backoff and no arbitrary sleep.
 *
 * This is worth a helper rather than a comment because the failure is so misleading. A form whose
 * submit button is disabled until its fields are non-empty does not fail on the assertion — it
 * fails on the *click*, with "element is not enabled" repeated until the test times out, which
 * reads like a broken button. That is exactly how the branch form failed once its page grew two
 * more server reads and hydration started landing later.
 */
export async function fillWhenReady(locator: Locator, value: string): Promise<void> {
  await expect(async () => {
    await locator.fill(value);
    await expect(locator).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/**
 * Read a fixture-setup response, and fail at the call that actually failed.
 *
 * Specs build their fixtures through the BFF — create a course, add a module, publish, enrol — and
 * then assert on a screen. Those setup calls are almost always written as
 * `const course = (await cr.json()) as { id: string }`, which never asks whether `cr` succeeded. When
 * one is refused, `course.id` is `undefined`, the next URL becomes `/learn/courses/undefined`, and the
 * failure surfaces several steps later as a missing heading.
 *
 * That is not hypothetical, and the day it happened it cost real time. The tenant's plan allows 250
 * courses; the suite creates them and never removes them, so eventually the create returned
 * `403 Your Growth plan allows 250 courses. You are using 250.` Three enrolment specs then failed on
 * **"Could not load this course"** — a true statement about a course that was never made — and not one
 * of them mentioned a quota. Asserting here turns all of that into a single message naming the call.
 *
 * The body is read once as text and parsed here rather than calling `res.json()` after `res.text()`,
 * so an empty 204 does not throw on the way past.
 */
export async function fixture<T>(res: APIResponse, what: string): Promise<T> {
  const body = await res.text();
  expect(res.ok(), `fixture setup failed — ${what}: HTTP ${res.status()} ${body.slice(0, 300)}`).toBe(true);
  return (body ? JSON.parse(body) : undefined) as T;
}

/**
 * Accept the app's confirmation dialog.
 *
 * **Not `page.on('dialog', …)`.** That answers the *browser's* dialog, and there is no longer one to
 * answer: §14 replaced all 22 `window.confirm` and 3 `window.prompt` call sites with `useConfirm()`
 * and `usePrompt()`, because the native ones cannot be translated, cannot show context, and are
 * suppressed outright by some mobile browsers — where `confirm()` returns `false` and the action
 * silently never happens.
 *
 * Eight specs kept registering a handler for a dialog that is never raised. A handler that never
 * fires costs nothing by itself; the cost is the assertion after it, which waits for the result of a
 * confirmation nobody gave. All eight had been failing on main, unseen, because nothing in CI ran
 * Playwright. `native-dialogs.spec.ts` bans the native calls in app source and had nothing to say
 * about the tests still expecting them — `e2e-dialogs.spec.ts` closes that half.
 *
 * Keyed on a test id rather than the button's label deliberately: `confirmLabel` is the verb at each
 * site ("Delete", "Revoke", "Restore"), which is what makes it good for a person and useless for one
 * shared helper.
 */
export async function acceptConfirm(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog');
  await dialog.getByTestId('confirm-accept').click();
  // Wait for it to actually close. Returning while the overlay is still up makes the *next* click
  // land on the backdrop, and that failure surfaces somewhere unrelated.
  await expect(dialog).toHaveCount(0);
}

/** Answer the app's prompt dialog — the `usePrompt()` replacement for `window.prompt`. */
export async function answerPrompt(page: Page, label: string, value: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await fillWhenReady(dialog.getByLabel(label), value);
  await dialog.getByTestId('prompt-submit').click();
  await expect(dialog).toHaveCount(0);
}

/**
 * WCAG 2.2 AA is the bar (CLAUDE.md rule 15). Any violation fails the test.
 *
 * `exclude` is for third-party markup we render but do not author — a YouTube/Vimeo SDK embed
 * (`course-player.tsx`'s `YouTubeEmbedPlayer`/`VimeoEmbedPlayer`) constructs its own iframe, and
 * Playwright's CDP-level access reaches inside it even though it is cross-origin, so axe reports
 * defects in the provider's own widget (e.g. an unlabelled channel-avatar button in YouTube's
 * embed chrome) that no change on our side can fix. Our contract ends at the iframe boundary: it
 * must carry an accessible `title` (this is asserted directly in the specs that render one, not
 * waived here) — what a third party puts inside its own frame is its own accessibility debt, not
 * ours to carry or to hide from every *other* test by excluding it globally.
 */
export async function expectNoAxeViolations(
  page: Page,
  context?: string,
  exclude: string[] = [],
): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  for (const selector of exclude) builder = builder.exclude(selector);
  const results = await builder.analyze();

  const summary = results.violations
    .map((v) => `  • [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} node(s))`)
    .join('\n');

  expect(results.violations, `axe violations${context ? ` on ${context}` : ''}:\n${summary}`).toEqual([]);
}

/** Seeded student account — used to prove the learner-facing surfaces (E8.1). */
export const TEST_STUDENT = {
  email: 'sana@sunrise.local',
  password: 'Akechi!2026',
  name: 'Sana',
} as const;

/** Seeded teacher account — holds `learn.qa.answer` + `learn.qa.moderate` for the staff Q&A inbox (E9.5). */
export const TEST_TEACHER = {
  email: 'arjun@sunrise.local',
  password: 'Akechi!2026',
  name: 'Arjun',
} as const;

/**
 * Log in through the real BFF form and land on the dashboard.
 *
 * The dashboard wait is deliberately generous. Against `next dev` with a cold `.next`, the first
 * test of a run pays for compiling /login, the BFF route and /dashboard on top of the round trip
 * — reliably more than the 30s default, and it fails as a *navigation* timeout, which reads like
 * a broken login rather than a slow compiler. Every subsequent login in the run takes ~1s.
 */
export async function login(
  page: Page,
  user: { email: string; password: string } = TEST_USER,
): Promise<void> {
  await page.goto('/login');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  // The inputs are React-controlled: a fill that lands before hydration is discarded on mount,
  // and the submit then posts empty credentials.
  await expect(page.locator('#email')).toHaveValue(user.email);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL('**/dashboard', { timeout: 60_000 });
}

/**
 * The API's own address, for the few flows whose *setup* has no BFF route yet.
 *
 * Almost every spec should go through `/api/...` like the browser does. Creating a user
 * invitation is the exception: it is an admin API call with no admin screen yet (the
 * redemption journey is what this suite proves), so the test plays the part of that screen.
 */
export const API_URL = process.env.API_URL ?? 'http://localhost:4100';

/** Log in directly against the API and return a bearer token for setup calls. */
export async function apiToken(
  request: APIRequestContext,
  user: { email: string; password: string } = TEST_USER,
): Promise<string> {
  const res = await request.post(`${API_URL}/v1/auth/login`, {
    data: { email: user.email, password: user.password },
  });
  expect(res.ok(), `API login failed: ${res.status()}`).toBe(true);
  const body = (await res.json()) as { data: { accessToken?: string } };
  const token = body.data.accessToken;
  expect(token, 'API login returned no access token').toBeTruthy();
  return token as string;
}

/** Clear the session so a test can sign in as a different role in the same browser context. */
export async function logout(page: Page): Promise<void> {
  await page.request.post('/api/auth/logout');
  await page.context().clearCookies();
}
