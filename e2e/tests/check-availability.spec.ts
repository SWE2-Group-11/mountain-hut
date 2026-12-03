import type { APIRequestContext, Page } from '@playwright/test';
import {
  createSlot,
  book,
  dayFromToday,
  expect,
  loginAs,
  setPartySize,
  test,
  WARDEN,
  type Hiker,
} from './helpers';

// User story MH-04 - Check availability.
// Anyone (logged in or not) picks a day, one of that day's times and a party size, and the hut
// answers whether the party can be seated, showing which tables and how many seats on each.
//
// Data: OWN_DAY (today + 30) gets, per test and at the test's own start time, a slot with T1 = 4 and
// T2 = 4 seats where a hiker registered for the test already booked 1 seat, so 7 of 8 seats are free
// (T1 3 + T2 4). EMPTY_DAY (today + 31) has no slots at all. The first test only reads the seeded
// slots of tomorrow.

const OWN_DAY = dayFromToday(30);
const EMPTY_DAY = dayFromToday(31);

/**
 * Creates a slot of OWN_DAY at `start` with T1 = 4 and T2 = 4, and books 1 seat in it, so 7 seats
 * are free. Why the booked seat: the + button stops at the total seats (8), so "one too many" needs
 * fewer free seats than that. The single guest goes to table 1.
 */
const lunchWithOneSeatTaken = async (warden: APIRequestContext, newHiker: () => Promise<Hiker>, start: string) => {
  await createSlot(warden, OWN_DAY, start, {
    tables: [
      { tableNumber: 1, seats: 4 },
      { tableNumber: 2, seats: 4 },
    ],
  });
  await book((await newHiker()).api, OWN_DAY, start, 1);
};

/** Opens the check page from the header link (or the staff navigation) and waits for it. */
const openCheckFromHeader = async (page: Page) => {
  await page
    .getByRole('banner')
    .or(page.getByRole('navigation', { name: 'Staff' }))
    .getByRole('link', { name: 'Check availability' })
    .click();
  await expect(page).toHaveURL(/\/availability$/);
  // Staff see the page inside their workspace, with its own title
  await expect(
    page.getByRole('heading', { name: 'Is there a table for us?' }).or(page.getByRole('heading', { name: 'Check availability', level: 1 })),
  ).toBeVisible();
};

/** The "HH:mm – HH:mm" choice of a start time, inside the "Time" group. */
const timeOption = (page: Page, start: string) =>
  page.getByRole('radiogroup', { name: 'Time' }).getByRole('radio', { name: new RegExp(`^${start}`) });

/** Picks a day in the date field and one of its times. */
const chooseSlot = async (page: Page, day: string, start: string) => {
  await page.getByLabel('Day', { exact: true }).fill(day);
  await timeOption(page, start).click();
  await expect(timeOption(page, start)).toHaveAttribute('aria-checked', 'true');
};

const checkButton = (page: Page) => page.getByRole('button', { name: 'Check availability' });

/** The answer box: both "Yes, there is room…" and "No room…" are announced as a status. */
const answer = (page: Page) => page.getByRole('status');

const placeholder = (page: Page) => page.getByText(/^Choose a day, a time and the size of your party/);

test.describe('Check availability - a visitor', () => {
  test("a visitor opens the check from the header and sees tomorrow's times", async ({ page }) => {
    // Why: the page is public, reachable from the header, starts on tomorrow and offers the real slots.
    // Arrange
    await page.goto('/');

    // Act
    await openCheckFromHeader(page);

    // Assert
    await expect(page.getByLabel('Day', { exact: true })).toHaveValue(dayFromToday(1));
    await expect(timeOption(page, '12:00')).toBeVisible();
    await expect(timeOption(page, '13:00')).toBeVisible();
    await expect(timeOption(page, '19:30')).toBeVisible();
    await expect(checkButton(page)).toBeDisabled();
  });

  test('a party that fits at one table is shown that table, and changing the choice clears the answer', async ({ page, warden, newHiker }) => {
    // Why: the answer shows which table and how many seats; an old answer next to new choices would mislead.
    // Arrange
    await lunchWithOneSeatTaken(warden, newHiker, '08:00');
    await createSlot(warden, OWN_DAY, '19:00', { tables: [{ tableNumber: 1, seats: 4 }] });
    await page.goto('/availability');
    await chooseSlot(page, OWN_DAY, '08:00');
    await setPartySize(page, 2, { lowercase: true });

    // Act
    await checkButton(page).click();

    // Assert: the smallest table that fits is table 1 (3 free seats)
    await expect(answer(page)).toContainText('Yes, there is room for 2 people');
    const tables = answer(page).getByRole('listitem');
    await expect(tables).toHaveCount(1);
    await expect(tables).toContainText('Table 1');
    await expect(tables).toContainText('2 seats');

    // Act + Assert: a new party size
    await page.getByRole('button', { name: 'Increase party size' }).click();
    await expect(answer(page)).toHaveCount(0);
    await expect(placeholder(page)).toBeVisible();

    // Act + Assert: a new time
    await checkButton(page).click();
    await expect(answer(page)).toContainText('Yes, there is room for 3 people');
    await timeOption(page, '19:00').click();
    await expect(answer(page)).toHaveCount(0);
    await expect(placeholder(page)).toBeVisible();
  });

  test('a party that fills every free seat is split over two tables, one more gets "no room"', async ({ page, warden, newHiker }) => {
    // Why: the story asks to show the split; an empty answer must become a clear "no" with no booking link.
    // Arrange
    await lunchWithOneSeatTaken(warden, newHiker, '10:00');
    await page.goto('/availability');
    await chooseSlot(page, OWN_DAY, '10:00');
    await setPartySize(page, 7, { lowercase: true });

    // Act
    await checkButton(page).click();

    // Assert: 4 on table 2 and 3 on table 1, which adds up to the 7 people
    await expect(answer(page)).toContainText('Yes, there is room for 7 people');
    await expect(answer(page)).toContainText('4 + 3 seats');
    const tables = answer(page).getByRole('listitem');
    await expect(tables).toHaveCount(2);
    await expect(tables.filter({ hasText: 'Table 2' })).toContainText('4 seats');
    await expect(tables.filter({ hasText: 'Table 1' })).toContainText('3 seats');

    // Act: one person more than the free seats
    await setPartySize(page, 8, { lowercase: true });
    await checkButton(page).click();

    // Assert
    await expect(answer(page)).toContainText('No room for 8 people');
    await expect(answer(page).getByRole('listitem')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Book a table', exact: true })).toHaveCount(0);
  });

  test('a day without meal service says so and cannot be checked', async ({ page }) => {
    // Why: a day with no slots must be told apart from a day still loading.
    // Arrange
    await page.goto('/availability');

    // Act
    await page.getByLabel('Day', { exact: true }).fill(EMPTY_DAY);

    // Assert
    await expect(page.getByText('No meal service on this day. Try another day.')).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
    await expect(checkButton(page)).toBeDisabled();
  });

  test('a network failure shows a readable error', async ({ page, warden }) => {
    // Why: if the server can't be reached the user gets a message, not a silent or broken page.
    // Arrange: this one request is made to fail ("mocked"); the rest of the page uses the real backend
    await createSlot(warden, OWN_DAY, '16:00');
    await page.route(/\/slots\/availability\?/, (route) => route.abort());
    await page.goto('/availability');
    await chooseSlot(page, OWN_DAY, '16:00');

    // Act
    await checkButton(page).click();

    // Assert
    await expect(page.getByRole('alert')).toHaveText('Could not check the availability. Please try again.');
    await expect(answer(page)).toHaveCount(0);
  });
});

test.describe('Check availability - logged in', () => {
  test('a hiker can check and go on to the booking page', async ({ page, warden, newHiker }) => {
    // Why: the check also works when logged in, and a hiker goes straight to booking.
    // Arrange
    await lunchWithOneSeatTaken(warden, newHiker, '12:00');
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/');
    await openCheckFromHeader(page);
    await chooseSlot(page, OWN_DAY, '12:00');
    await setPartySize(page, 2, { lowercase: true });

    // Act
    await checkButton(page).click();
    await expect(answer(page)).toContainText('Yes, there is room for 2 people');
    await answer(page).getByRole('link', { name: 'Book a table' }).click();

    // Assert
    await expect(page).toHaveURL(/\/book-table(\?.*)?$/);
    await expect(page.getByRole('heading', { name: 'Reserve your table' })).toBeVisible();
  });

  test('the warden can use the check too', async ({ page, warden, newHiker }) => {
    // Why: the check is public, so staff can answer a hiker's question with it from their workspace.
    // Arrange
    await lunchWithOneSeatTaken(warden, newHiker, '14:00');
    await loginAs(page, WARDEN);
    await page.goto('/staff/slots');
    await openCheckFromHeader(page);
    await chooseSlot(page, OWN_DAY, '14:00');
    await setPartySize(page, 2, { lowercase: true });

    // Act
    await checkButton(page).click();

    // Assert
    await expect(answer(page)).toContainText('Yes, there is room for 2 people');
    await expect(answer(page).getByRole('listitem')).toContainText('Table 1');
  });
});

test.describe('Check availability - on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the check is in the header menu', async ({ page }) => {
    // Why: on small screens the header links are inside the menu, and this one must be there too.
    // Arrange
    await page.goto('/');
    const menuButton = page.getByRole('button', { name: 'Toggle menu' });

    // Act
    await menuButton.click();
    await page.getByRole('banner').getByRole('link', { name: 'Check availability' }).click();

    // Assert
    await expect(page).toHaveURL(/\/availability$/);
    await expect(page.getByRole('heading', { name: 'Is there a table for us?' })).toBeVisible();
    await expect(menuButton).toHaveAttribute('aria-expanded', 'false');
  });
});
