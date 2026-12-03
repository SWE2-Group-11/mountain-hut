import type { Page } from '@playwright/test';
import { test, expect, loginAs, createSlot, bookingsOf, dayFromToday, pickDate, timeButton, setPartySize } from './helpers';

// User story MH-58 - Provide party requirements.
// While booking, a hiker may say which people of the party have food needs or allergies
// ("Food needs" step of the booking form); the receipt shows them as the server saved them. The
// confirmation email that lists them is tested in booking-confirmation-email.spec.ts.
// Works on today + 40: each test creates its own slot there and books with its own hiker.

const DAY = dayFromToday(40);

/** Logs the hiker in and fills date, time and party size of the booking form. */
const openBookingForm = async (page: Page, email: string, start: string, partySize: number) => {
  await loginAs(page, email);
  await page.goto('/book-table');
  await pickDate(page, DAY);
  await timeButton(page, start).click();
  await setPartySize(page, partySize);
};

const bookButton = (page: Page) => page.getByRole('button', { name: 'Book Table' });
const tag = (page: Page, need: number, name: string) =>
  page.getByRole('group', { name: `Food needs, need ${need}` }).getByRole('button', { name, exact: true });
const allergyBox = (page: Page, need: number) =>
  page.getByRole('checkbox', { name: /This is an allergy/ }).nth(need - 1);
/** The people counter of a note, between its - and + buttons. */
const noteCount = (page: Page, need: number) =>
  page.getByRole('group', { name: 'How many people?' }).nth(need - 1).locator('[aria-live="polite"]');

test('a hiker books with the food needs of the party and the receipt shows them', async ({ page, warden, newHiker }) => {
  await createSlot(warden, DAY, '11:00');
  const hiker = await newHiker();
  await openBookingForm(page, hiker.email, '11:00', 3);

  await page.getByRole('button', { name: 'Add someone with a food need' }).click();
  await page.getByRole('button', { name: 'More people, need 1' }).click();
  await tag(page, 1, 'Vegetarian').click();
  await page.getByRole('button', { name: 'Add another' }).click();
  await tag(page, 2, 'Nut allergy').click();
  await page.getByLabel('Anything else? (optional)').nth(1).fill('no sesame');
  await bookButton(page).click();

  await expect(page.getByText(/Booking #\d+ confirmed/)).toBeVisible();
  await expect(page.getByText('Dietary needs').locator('xpath=following-sibling::ul[1]/li')).toHaveText([
    '2 people: vegetarian',
    'Allergy: 1 person: nut allergy, no sesame',
  ]);
  const booking = (await bookingsOf(hiker.api)).find((b) => b.date === DAY && b.slot === '11:00');
  expect(booking?.requirements).toEqual([
    { hasAllergies: false, details: '2 people: vegetarian' },
    { hasAllergies: true, details: '1 person: nut allergy, no sesame' },
  ]);
});

test('the notes never cover more people than the party', async ({ page, warden, newHiker }) => {
  // Why: each note says how many people it is for, and together they cannot exceed the party.
  await createSlot(warden, DAY, '08:00');
  const hiker = await newHiker();
  await openBookingForm(page, hiker.email, '08:00', 3);

  await page.getByRole('button', { name: 'Add someone with a food need' }).click();
  await page.getByRole('button', { name: 'More people, need 1' }).click();
  await expect(noteCount(page, 1)).toHaveText('2');
  // Why: an empty note is not sent, so only a filled one counts against the party
  await tag(page, 1, 'Vegetarian').click();

  // The second note gets the one person left, and cannot grow past it
  await page.getByRole('button', { name: 'Add another' }).click();
  await expect(noteCount(page, 2)).toHaveText('1');
  await expect(page.getByRole('button', { name: 'More people, need 2' })).toBeDisabled();
  await expect(page.getByRole('status').filter({ hasText: 'All 3 people are covered.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add another' })).toBeDisabled();

  // Removing a note frees its people again
  await page.getByRole('button', { name: 'Remove need 2' }).click();
  await expect(page.getByRole('button', { name: 'Add another' })).toBeEnabled();

  // A smaller party than the notes describe cannot be booked
  await setPartySize(page, 1);
  await expect(
    page.getByRole('alert').filter({ hasText: 'You listed 2 people, but your party has 1.' }),
  ).toBeVisible();
  await expect(bookButton(page)).toBeDisabled();

  // Lowering the note fixes it
  await page.getByRole('button', { name: 'Fewer people, need 1' }).click();
  await expect(page.getByText(/^You listed/)).toHaveCount(0);
  await expect(bookButton(page)).toBeEnabled();
});

test('an allergy cannot be booked without saying which one', async ({ page, warden, newHiker }) => {
  // Why: the kitchen must know the allergy; an allergy note without a description is not accepted.
  await createSlot(warden, DAY, '09:00');
  const hiker = await newHiker();
  await openBookingForm(page, hiker.email, '09:00', 2);
  const missingAllergy = page
    .getByRole('alert')
    .filter({ hasText: 'Tell us which allergy it is: pick one above or write it.' });

  await page.getByRole('button', { name: 'Add someone with a food need' }).click();
  await allergyBox(page, 1).check();
  await expect(missingAllergy).toBeVisible();
  await expect(bookButton(page)).toBeDisabled();

  // Writing it is enough
  await page.getByLabel('Anything else? (optional)').first().fill('sesame');
  await expect(missingAllergy).toHaveCount(0);
  await expect(bookButton(page)).toBeEnabled();

  // Picking an allergy ticks the box by itself
  await page.getByRole('button', { name: 'Add another' }).click();
  await expect(allergyBox(page, 2)).not.toBeChecked();
  await tag(page, 2, 'Egg allergy').click();
  await expect(allergyBox(page, 2)).toBeChecked();
  await expect(missingAllergy).toHaveCount(0);
});
