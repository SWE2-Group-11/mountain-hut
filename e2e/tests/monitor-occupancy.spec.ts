import type { Locator, Page } from '@playwright/test';
import { EMPLOYEE, book, createSlot, dayFromToday, expect, loginAs, test } from './helpers';

// User story MH-12 - Monitor occupancy.
// An employee sees, for every slot of a day, how many seats are booked and how many are left,
// to follow the demand and prepare accordingly. Hikers and visitors cannot open the page.
//
// Data: every test that needs slots works on a day of its own among +360..+362 (see tests/helpers.ts),
// so the "Whole day" totals of one test never include the slots of another. The warden creates the
// slots and registered hikers book them, all through the API: only the Occupancy page is used in the browser.

const BUSY_DAY = dayFromToday(360);
const FULL_DAY = dayFromToday(361);
const EMPTY_DAY = dayFromToday(362);

/** Opens the Occupancy page (it opens on today) and picks a day. */
const openOccupancy = async (page: Page, day: string) => {
  await page.goto('/staff/occupancy');
  await expect(page.getByRole('heading', { name: 'Occupancy', level: 1 })).toBeVisible();
  await page.getByLabel('Day', { exact: true }).fill(day);
};

/** The card of a slot, named after its time range. */
const slotCard = (page: Page, range: string) => page.getByRole('listitem', { name: `Slot ${range}` });

/** The value shown under a label ("Booked", "Remaining", "Capacity") in a slot card. */
const figure = (card: Locator, label: string) =>
  card.locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]');

const expectSeats = async (card: Locator, booked: string, remaining: string, capacity: string) => {
  await expect(figure(card, 'Booked')).toHaveText(booked);
  await expect(figure(card, 'Remaining')).toHaveText(remaining);
  await expect(figure(card, 'Capacity')).toHaveText(capacity);
};

test.describe('Monitor occupancy', () => {
  test('an employee opens Occupancy from the staff menu and sees the booked and remaining seats of every slot, updated by Refresh', async ({ page, warden, newHiker }) => {
    // Why: the employee follows the demand of a day; new bookings show up when the page is refreshed.
    // Arrange: the evening slot is created first, so the page order is not the creation order
    await createSlot(warden, BUSY_DAY, '19:00', {
      tables: [{ tableNumber: 1, seats: 6 }, { tableNumber: 2, seats: 4 }],
    });
    await createSlot(warden, BUSY_DAY, '12:00');
    const first = await newHiker();
    await book(first.api, BUSY_DAY, '12:00', 3);
    await loginAs(page, EMPLOYEE);
    await page.goto('/staff/reserve');

    // Act
    await page.getByRole('navigation', { name: 'Staff' }).getByRole('link', { name: 'Occupancy' }).click();
    await expect(page).toHaveURL(/\/staff\/occupancy$/);
    await expect(page.getByRole('heading', { name: 'Occupancy', level: 1 })).toBeVisible();
    await page.getByLabel('Day', { exact: true }).fill(BUSY_DAY);

    // Assert: every slot, earliest first, with its seats
    const cards = page.getByRole('listitem', { name: /^Slot / });
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toHaveAccessibleName('Slot 12:00 - 13:00');
    await expect(cards.nth(1)).toHaveAccessibleName('Slot 19:00 - 20:00');
    const lunch = slotCard(page, '12:00 - 13:00');
    const dinner = slotCard(page, '19:00 - 20:00');
    await expectSeats(lunch, '3 seats', '13 seats', '16 seats');
    await expect(lunch.getByText('Seats available', { exact: true })).toBeVisible();
    await expectSeats(dinner, '0 seats', '10 seats', '10 seats');
    const wholeDay = page.getByRole('region', { name: 'Whole day' });
    await expect(wholeDay).toContainText('3 seats booked of 26');
    await expect(wholeDay).toContainText('23 seats remaining in 2 slots');

    // Act: a new booking arrives while the page is open
    const second = await newHiker();
    await book(second.api, BUSY_DAY, '19:00', 8);
    await page.getByRole('button', { name: 'Refresh' }).click();

    // Assert
    await expectSeats(dinner, '8 seats', '2 seats', '10 seats');
    await expect(dinner.getByText('Almost full', { exact: true })).toBeVisible();
    await expectSeats(lunch, '3 seats', '13 seats', '16 seats');
    await expect(wholeDay).toContainText('11 seats booked of 26');
    await expect(wholeDay).toContainText('15 seats remaining in 2 slots');
  });

  test('a full slot is still listed, marked Full with no seats remaining', async ({ page, warden, newHiker }) => {
    // Why: the hikers' pages hide a full slot, but the staff must still see it to prepare for it.
    // Arrange
    await createSlot(warden, FULL_DAY, '12:00', { tables: [{ tableNumber: 1, seats: 2 }] });
    const hiker = await newHiker();
    await book(hiker.api, FULL_DAY, '12:00', 2);
    await loginAs(page, EMPLOYEE);

    // Act
    await openOccupancy(page, FULL_DAY);

    // Assert
    const card = slotCard(page, '12:00 - 13:00');
    await expect(card.getByText('Full', { exact: true })).toBeVisible();
    await expectSeats(card, '2 seats', '0 seats', '2 seats');
  });

  test('a day without slots says so and offers to create them', async ({ page }) => {
    // Why: an empty day must not look like a page still loading, and the employee can set it up from here.
    // Arrange
    await loginAs(page, EMPLOYEE);

    // Act
    await openOccupancy(page, EMPTY_DAY);

    // Assert
    await expect(page.getByText('There are no slots on this day.')).toBeVisible();
    await expect(page.getByRole('listitem', { name: /^Slot / })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Whole day' })).toHaveCount(0);

    // Act + Assert: the link opens the slot setup on that day
    await page.getByRole('link', { name: 'Create slots' }).click();
    await expect(page).toHaveURL(new RegExp(`/staff/slots\\?date=${EMPTY_DAY}$`));
  });
});

test.describe('Monitor occupancy - who can open the page', () => {
  test('only staff can open Occupancy: a visitor is sent to sign in, a hiker back to the home page', async ({ page, newHiker }) => {
    // Why: the occupancy of the hut is for the staff only.
    // A visitor who is not logged in
    await page.goto('/staff/occupancy');
    await expect(page).toHaveURL(/\/login$/);

    // A hiker has no link to the page
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/');
    await expect(page.getByRole('banner').getByRole('button', { name: 'Account menu' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Occupancy' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Staff workspace' })).toHaveCount(0);

    // ...and is sent back to the home page when typing its address
    await page.goto('/staff/occupancy');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Occupancy', level: 1 })).toHaveCount(0);
  });
});
