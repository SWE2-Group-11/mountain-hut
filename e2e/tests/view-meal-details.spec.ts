import type { APIRequestContext, Page } from '@playwright/test';
import { API, book, createSlot, dayFromToday, expect, loginAs, test, timeButton } from './helpers';

// User story MH-11 - View meal details.
// A visitor or a hiker reads the menu of a meal on the availability check, on the booking page and
// in My bookings. A meal the hut has not described says so.
//
// Data: OWN_DAY (today + 90) gets, per test and at the test's own start times, the slots it needs,
// with a menu written through the API (or none on purpose). Each test uses start times that no other
// test of this file uses, and a hiker registered for the test.

const OWN_DAY = dayFromToday(90);

const LUNCH_MENU = '**Mountain lunch**\n- Mushroom soup\n- *Blueberry cake*';
const AFTERNOON_MENU = '**Afternoon menu**\n- Venison stew';
const NO_MENU = 'The hut has not published a menu for this meal yet.';

/** Creates a slot of OWN_DAY at `start`, with a menu when one is given. */
const meal = async (warden: APIRequestContext, start: string, menu?: string) => {
  await createSlot(warden, OWN_DAY, start);
  if (menu) {
    const response = await warden.put(`${API}/slots/menu`, { data: { date: OWN_DAY, startTime: start, menu } });
    expect(response.ok(), `menu of ${start}`).toBeTruthy();
  }
};

/** The menu box of a time: it is a region named after the time. */
const menuAt = (scope: Page | ReturnType<Page['locator']>, start: string) =>
  scope.getByRole('region', { name: `Menu at ${start}` });

const HINT = 'Choose a time to see its menu.';

test.describe('View meal details - a visitor', () => {
  test('the availability check shows the menu of the chosen time, and says so when a meal has none', async ({ page, warden }) => {
    // Why: anyone can read the menu before booking; it must be readable text, and a meal without
    // a menu must be told apart from a menu still loading.
    // Arrange
    await meal(warden, '08:00', LUNCH_MENU);
    await meal(warden, '09:00');
    await page.goto('/availability');
    await page.getByLabel('Day', { exact: true }).fill(OWN_DAY);
    await expect(page.getByText(HINT)).toBeVisible();

    // Act
    await page.getByRole('radio', { name: /^08:00/ }).click();

    // Assert: formatted text, not Markdown symbols
    const lunch = menuAt(page, '08:00');
    await expect(lunch).toContainText('Mushroom soup');
    await expect(lunch).toContainText('Blueberry cake');
    await expect(lunch.locator('strong')).toHaveText('Mountain lunch');
    await expect(lunch).not.toContainText('**');
    await expect(page.getByText(HINT)).toHaveCount(0);

    // Act + Assert: a meal with no menu
    await page.getByRole('radio', { name: /^09:00/ }).click();
    await expect(menuAt(page, '09:00')).toContainText(NO_MENU);
    await expect(menuAt(page, '08:00')).toHaveCount(0);
  });
});

test.describe('View meal details - a hiker', () => {
  test('the booking page shows the menu of the chosen time', async ({ page, warden, newHiker }) => {
    // Why: the hiker chooses the meal knowing what is served.
    // Arrange
    await meal(warden, '14:00', AFTERNOON_MENU);
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto(`/book-table?date=${OWN_DAY}`);
    await expect(page.getByText(HINT)).toBeVisible();

    // Act
    await timeButton(page, '14:00').click();

    // Assert
    await expect(menuAt(page, '14:00')).toContainText('Venison stew');
    await expect(page.getByText(HINT)).toHaveCount(0);
  });

  test('My bookings shows the menu of each booked meal', async ({ page, warden, newHiker }) => {
    // Why: the hiker can read again what the booked meal serves, also for a meal with no menu.
    // The bookings are only set up here, through the API: booking is not what this test checks.
    // Arrange
    await meal(warden, '16:00', LUNCH_MENU);
    await meal(warden, '18:00');
    const hiker = await newHiker();
    await book(hiker.api, OWN_DAY, '16:00', 1);
    await book(hiker.api, OWN_DAY, '18:00', 1);
    await loginAs(page, hiker.email);

    // Act
    await page.goto('/my-bookings');
    await expect(page.getByRole('heading', { name: 'My bookings' })).toBeVisible();

    // Assert
    await expect(menuAt(page, '16:00')).toContainText('Mushroom soup');
    await expect(menuAt(page, '18:00')).toContainText(NO_MENU);
  });
});