import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Saved searches (E10.5) and typeahead (E10.4) end to end.
 *
 * The permission trim, the ownership rules and the RLS isolation are proven against real
 * Postgres in apps/api/test/saved-search.int-spec.ts. What a browser adds is the round trip:
 * a search saved from the palette comes back as a one-click entry, is manageable from
 * Settings, and — the part worth seeing rather than asserting — a shared search shows up for a
 * colleague *without* its results coming along.
 */
const SETTINGS_HEADING = 'Saved searches';

test.describe('saved searches', () => {
  test('an admin saves a search from the palette and manages it in Settings', async ({ page }) => {
    const stamp = Date.now();
    const name = `Saved E2E ${stamp}`;
    await login(page);

    await page.getByRole('button', { name: 'Open command palette' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Command palette' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox').fill(`Saved E2E ${stamp}`);

    // Save it under a name of our choosing.
    await dialog.getByTestId('palette-save-search').click();
    await page.locator('#saved-search-name').fill(name);
    await expectNoAxeViolations(page, 'command palette while naming a saved search');
    await dialog.getByTestId('palette-save-confirm').click();
    await expect(dialog.getByTestId('palette-save-search')).toBeVisible(); // back to the button

    // Clearing the box brings it back as a one-click entry — the moment a saved search is
    // actually useful.
    await dialog.getByRole('combobox').fill('');
    const savedOption = dialog.getByRole('option', { name: new RegExp(name) });
    await expect(savedOption).toBeVisible();

    // Choosing it fills the query rather than navigating: the palette stays open and searches.
    await savedOption.click();
    await expect(dialog.getByRole('combobox')).toHaveValue(`Saved E2E ${stamp}`);
    await page.keyboard.press('Escape');

    // Settings is where it is renamed, shared and deleted.
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: SETTINGS_HEADING })).toBeVisible();
    const row = page.locator('li', { hasText: name });
    await expect(row).toBeVisible();
    await expect(row.getByText('Private')).toBeVisible();
    await expectNoAxeViolations(page, 'settings with saved searches');

    // Share it, then confirm the switch reflects the server's answer.
    await row.getByRole('switch').click();
    await expect(row.getByRole('switch')).toHaveAttribute('aria-checked', 'true');

    await page.reload();
    await expect(page.locator('li', { hasText: name }).getByRole('switch')).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  test('a shared search reaches a colleague, but its results are still trimmed for them', async ({
    page,
  }) => {
    const stamp = Date.now();
    const term = `Shared E2E ${stamp}`;
    const name = `Shared saved ${stamp}`;
    await login(page);

    // A draft course only staff may see, and a search for it shared with the whole institute.
    const cr = await page.request.post('/api/courses', {
      data: { title: `${term} Draft`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    expect(cr.ok()).toBeTruthy();
    const created = await page.request.post('/api/saved-searches', {
      data: { name, query: term, visibility: 'SHARED' },
    });
    expect(created.ok()).toBeTruthy();

    await logout(page);
    await login(page, TEST_STUDENT);

    // The student sees the saved search, attributed — and no edit or delete controls, because
    // the server said it is not theirs.
    await page.goto('/settings');
    const row = page.locator('li', { hasText: name });
    await expect(row).toBeVisible();
    await expect(row.getByText('Rajesh Kumar')).toBeVisible();
    await expect(row.getByRole('switch')).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Delete' })).toHaveCount(0);

    // And running it finds nothing: sharing shared the *query*, not the draft course.
    await page.getByRole('button', { name: 'Open command palette' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Command palette' });
    await dialog.getByRole('option', { name: new RegExp(name) }).click();
    await expect(dialog.getByRole('combobox')).toHaveValue(term);
    await expect(dialog.getByRole('option', { name: new RegExp(`${term} Draft`) })).toHaveCount(0);
  });

  test('one character offers suggestions, below the floor where search itself refuses', async ({ page }) => {
    const stamp = Date.now();
    const title = `Ztypeahead${stamp}`;
    await login(page);
    const cr = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    expect(cr.ok()).toBeTruthy();

    await page.getByRole('button', { name: 'Open command palette' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Command palette' });

    // A single character: `GET /search` refuses this, so without the typeahead the palette
    // would have nothing to show. Choosing a suggestion completes the query.
    await dialog.getByRole('combobox').fill('Z');
    const suggestion = dialog.getByRole('option', { name: title });
    await expect(suggestion).toBeVisible({ timeout: 10_000 });
    await suggestion.click();
    await expect(dialog.getByRole('combobox')).toHaveValue(title);

    // Now above the floor, real results arrive for the completed query.
    await expect(dialog.getByRole('option', { name: new RegExp(title) }).first()).toBeVisible();
  });
});
