import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login } from './helpers';

/**
 * Notification preferences (E11.3) end to end. The student opens Settings, turns an in-app
 * channel off, and the choice persists across a reload and a re-enable.
 *
 * **The kind it toggles is `learn.waitlist.promoted`, and that choice is load-bearing.** These
 * specs share one seeded student, and Playwright runs files in parallel. An earlier version muted
 * `learn.enrollment.created` — the exact kind `notifications.spec` asserts *arrives* — so whenever
 * the two overlapped, that spec failed with a missing notification and no hint that another file
 * had silenced it. Muting a kind nothing else observes removes the race at its source rather than
 * papering over it with serialisation.
 *
 * What is deliberately *not* asserted here: that muting stops the notification being produced.
 * That needs an enrolment round-trip on the shared student, and it is already proven against a
 * real database in apps/api/test/notification.int-spec.ts. A browser can only add flakiness to it.
 */
const TOGGLED_KIND = 'learn.waitlist.promoted';

/**
 * Serial within this file, for the same reason at a smaller scale: the `afterEach` below restores
 * the shared student's preferences, so running the two tests concurrently lets one test's cleanup
 * land in the middle of the other's assertions.
 */
test.describe.configure({ mode: 'serial' });

/**
 * Restore the muted preference no matter how the test ended.
 *
 * This spec turns off a channel for a **shared seeded user**, so a failure part-way through would
 * otherwise leave the student permanently muted for every later run. Cleanup that only runs on the
 * happy path is not cleanup; this hook runs on failure too.
 */
test.afterEach(async ({ request }) => {
  await request.post('/api/auth/login', {
    data: { email: TEST_STUDENT.email, password: TEST_STUDENT.password },
  });
  await request.put('/api/notifications/preferences', {
    data: { kind: TOGGLED_KIND, channel: 'IN_APP', enabled: true },
  });
  // Same reasoning for the cadence (E11.8): leaving the shared student on a digest would
  // silently stop every later spec's email assertions from ever seeing an outbox row.
  await request.put('/api/notifications/preferences/digest', { data: { frequency: 'IMMEDIATE' } });
});

test('a student mutes and unmutes an in-app channel from Settings', async ({ page }) => {
  await login(page, TEST_STUDENT);

  await page.goto('/settings');
  const toggle = page.getByTestId(`pref-${TOGGLED_KIND}-IN_APP`);
  await expect(toggle).toBeVisible();
  await expectNoAxeViolations(page, 'settings page');

  // Ensure a known-off state (idempotent across reruns).
  if ((await toggle.getAttribute('aria-checked')) === 'true') {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
  }

  // The choice is saved without a Save button, so a reload is the only honest proof it persisted
  // server-side rather than living in component state.
  await page.reload();
  const reloaded = page.getByTestId(`pref-${TOGGLED_KIND}-IN_APP`);
  await expect(reloaded).toHaveAttribute('aria-checked', 'false');
  await expect
    .poll(async () => {
      const prefs = (await (await page.request.get('/api/notifications/preferences')).json()) as {
        preferences: { kind: string; channels: { IN_APP: boolean } }[];
      };
      return prefs.preferences.find((p) => p.kind === TOGGLED_KIND)?.channels.IN_APP;
    })
    .toBe(false);

  // And back on again — the default state every other spec assumes.
  await reloaded.click();
  await expect(reloaded).toHaveAttribute('aria-checked', 'true');
});

/**
 * Email cadence (E11.8). The composer and the deferral are proven against a real database
 * in `apps/api/test/notification.int-spec.ts`; what a browser can prove is that the control
 * exists, saves without a Save button, survives a reload, and is reachable and labelled.
 */
test('a student chooses a daily email summary and the choice sticks', async ({ page }) => {
  await login(page, TEST_STUDENT);
  await page.goto('/settings');

  const cadence = page.getByLabel('Email frequency');
  await expect(cadence).toBeVisible();
  await expect(cadence).toHaveValue('IMMEDIATE'); // the default every earlier slice shipped

  await cadence.selectOption('DAILY');
  await expect
    .poll(
      async () => (await (await page.request.get('/api/notifications/preferences')).json()).digest.frequency,
    )
    .toBe('DAILY');

  await page.reload();
  await expect(page.getByLabel('Email frequency')).toHaveValue('DAILY');
  await expectNoAxeViolations(page, 'settings page with a digest cadence');

  await page.getByLabel('Email frequency').selectOption('IMMEDIATE');
  await expect(page.getByLabel('Email frequency')).toHaveValue('IMMEDIATE');
});
