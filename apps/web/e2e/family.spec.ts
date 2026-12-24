import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL, TEST_STUDENT, apiToken, expectNoAxeViolations, login, logout } from './helpers';

/**
 * The people directory is a *server* read — `GET /api/users` is deliberately not on the BFF
 * allowlist, which only carries the writes — so a test that needs somebody's id asks the API
 * directly, exactly as the admin page's server component does.
 */
async function findUserId(request: APIRequestContext, email: string): Promise<string> {
  const token = await apiToken(request);
  const res = await request.get(`${API_URL}/v1/users?limit=200`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.ok(), `directory read failed: ${res.status()}`).toBe(true);
  const body = (await res.json()) as { data: { items: { id: string; email: string }[] } };
  const found = body.data.items.find((item) => item.email === email);
  expect(found, `${email} is not in the seeded directory`).toBeTruthy();
  return (found as { id: string }).id;
}

/**
 * The parent portal (FR-IDN-13) end to end.
 *
 * Vikram is the seeded parent, linked to Sana. Before this epic he could sign in and reach
 * nothing at all: `learn.progress.view` was his only grant and no route enforced it. What this
 * proves is that the persona now works *and* that the key alone does not open anyone else's
 * child — the scoping is the guardian link, checked on the server.
 */
const TEST_PARENT = {
  email: 'vikram@sunrise.local',
  password: 'Akechi!2026',
  name: 'Vikram Rao',
} as const;

test.describe('parent portal', () => {
  test('a parent sees their own child, and cannot open anyone else', async ({ page, request }) => {
    const strangerId = await findUserId(request, 'arjun@sunrise.local');

    await login(page, TEST_PARENT);

    // The nav entry exists for them at all — it is their only destination.
    await page.goto('/family');
    await expect(page.getByRole('heading', { name: 'My children', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sana Khan', level: 2 })).toBeVisible();

    await expectNoAxeViolations(page, '/family');

    await page.getByRole('link', { name: /View Sana Khan/ }).click();
    await page.waitForURL('**/family/*');
    await expect(page.getByRole('heading', { name: 'Sana Khan', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Marks' })).toBeVisible();

    await expectNoAxeViolations(page, '/family/[childId]');

    // Another real member of this institute, named by id. The parent's page for them must be a
    // not-found — the permission they hold says "may read progress", and only the guardian link
    // says whose. This is the assertion the whole feature turns on.
    await page.goto(`/family/${strangerId}`);
    await expect(page.getByText(/not found/i).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Marks' })).toHaveCount(0);
  });

  test('an administrator links and unlinks a guardian, and access follows immediately', async ({
    page,
    request,
  }) => {
    const learnerId = await findUserId(request, TEST_STUDENT.email);

    await login(page); // institute admin
    await page.goto(`/admin/users/${learnerId}`);
    const panel = page.getByRole('region', { name: 'Parents and guardians' });
    await expect(panel).toBeVisible();
    // The seed links Vikram to Sana, so he is here before anything is done.
    await expect(panel.getByText(TEST_PARENT.name)).toBeVisible();

    await expectNoAxeViolations(page, '/admin/users/[id] guardians');

    // Unlink, and the parent's page empties out.
    await panel.getByRole('button', { name: 'Unlink' }).first().click();
    await panel.getByRole('button', { name: 'Unlink' }).last().click();
    await expect(panel.getByText(/Nobody is recorded as a guardian/)).toBeVisible();

    await logout(page);
    await login(page, TEST_PARENT);
    await page.goto('/family');
    await expect(page.getByText(/No children linked yet/)).toBeVisible();

    // Put it back, so the run is repeatable and the demo data survives.
    await logout(page);
    await login(page);
    await page.goto(`/admin/users/${learnerId}`);
    const again = page.getByRole('region', { name: 'Parents and guardians' });
    await again.getByLabel('Person').selectOption({ label: `${TEST_PARENT.name} (${TEST_PARENT.email})` });
    await again.getByLabel('Relationship').fill('Father');
    await again.getByRole('button', { name: 'Link guardian' }).click();
    await expect(again.getByText(TEST_PARENT.name)).toBeVisible();
  });
});
