import type { Locator, Page } from '@playwright/test';
import {
  test,
  expect,
  createSlot,
  book,
  bookingsOf,
  freeSeats,
  referenceOf,
  emailDate,
  waitForEmail,
  loginAs,
  dayFromToday,
  pickDate,
  timeButton,
  setPartySize,
  type Hiker,
  type Seating,
} from './helpers';

// User story MH-06 - Change a booking.
// A hiker changes the date, time, party size or food needs of a booking from "My bookings".
// These tests work on their own days, today + 140 (DAY_A) and + 141 (DAY_B): each test has the warden
// create its own slots there at start times of its own, and books with hikers registered for the test.
// Every slot has the tables of the seeded slots: T1 = 4, T2 = 4, T3 = 6, T4 = 2 (16 seats). T1 and T2
// have the same size, so when the seating may pick either, the test accepts either.

const DAY_A = dayFromToday(140);
const DAY_B = dayFromToday(141);
const HIKER_NAME = 'Mia Change';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "16 Nov 2026"-like text of a day, as the long date of the card contains it. */
const longDatePattern = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new RegExp(`\\b${day} ${MONTHS[month - 1]} ${year}$`);
};

const bookingOf = async (hiker: Hiker, id: number) => (await bookingsOf(hiker.api)).find((b) => b.id === id);

const openMyBookings = async (page: Page) => {
  await page.goto('/my-bookings');
  await expect(page.getByRole('heading', { name: 'My bookings' })).toBeVisible();
  await expect(page.getByText('Loading your bookings...')).toHaveCount(0);
};

/** The card of a booking in "My bookings". */
const card = (page: Page, id: number) =>
  page.getByRole('listitem').filter({ hasText: `Booking ${referenceOf(id)}` });

/** The seats as the card shows them, in table order: "Table 2: 3 · Table 3: 6". */
const seatsText = (seatings: Seating[]) =>
  [...seatings]
    .sort((a, b) => a.table_number - b.table_number)
    .map((s) => `Table ${s.table_number}: ${s.assigned_seats}`)
    .join(' · ');

/** The value shown under a label of the card ("Time", "Party", "Seats"). */
const detail = (bookingCard: Locator, label: string) =>
  bookingCard.locator('dt', { hasText: label }).locator('xpath=following-sibling::dd[1]');

/** The food needs listed on the card. */
const foodNeeds = (bookingCard: Locator) => bookingCard.getByRole('listitem');

const startChange = async (page: Page, id: number) => {
  const bookingCard = card(page, id);
  await bookingCard.getByRole('button', { name: 'Change booking' }).click();
  await expect(bookingCard.getByRole('heading', { name: 'Change your booking' })).toBeVisible();
  return bookingCard;
};

const saveChanges = (bookingCard: Locator) => bookingCard.getByRole('button', { name: 'Save changes' }).click();

const changedPopup = (page: Page) => page.getByRole('status').filter({ hasText: 'Booking changed' });
const notChangedAlert = (bookingCard: Locator) => bookingCard.getByRole('alert').filter({ hasText: 'Booking not changed' });

/** Reloads "My bookings", so the cards show what the server saved. */
const reloadMyBookings = async (page: Page) => {
  await page.reload();
  await expect(page.getByRole('heading', { name: 'My bookings' })).toBeVisible();
  await expect(page.getByText('Loading your bookings...')).toHaveCount(0);
};

test.describe('Change a booking', () => {
  test('a hiker opens a booking from My bookings and moves it to another day and time', async ({
    page,
    warden,
    newHiker,
  }) => {
    await createSlot(warden, DAY_A, '08:00');
    await createSlot(warden, DAY_B, '09:00');
    const hiker = await newHiker(HIKER_NAME);
    const booking = await book(hiker.api, DAY_A, '08:00', 2);
    const reference = referenceOf(booking.id);

    await loginAs(page, hiker.email);
    await page.goto('/');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'My bookings' }).click();
    await expect(page).toHaveURL(/\/my-bookings$/);

    const bookingCard = card(page, booking.id);
    await expect(bookingCard.getByRole('heading', { level: 2 })).toHaveText(longDatePattern(DAY_A));
    await expect(detail(bookingCard, 'Time')).toHaveText('08:00');
    await expect(detail(bookingCard, 'Party')).toHaveText('2 people');
    await expect(detail(bookingCard, 'Seats')).toHaveText('Table 4: 2');
    await expect(bookingCard.getByText(/^You can change this booking until /)).toBeVisible();

    await startChange(page, booking.id);
    await expect(bookingCard.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await expect(bookingCard.getByText('Nothing has changed yet.')).toBeVisible();
    await pickDate(bookingCard, DAY_B);
    await timeButton(bookingCard, '09:00').click();
    await saveChanges(bookingCard);
    await expect(changedPopup(page)).toContainText(`Booking ${reference} was updated.`);

    await reloadMyBookings(page);
    const moved = card(page, booking.id);
    await expect(moved.getByRole('heading', { level: 2 })).toHaveText(longDatePattern(DAY_B));
    await expect(detail(moved, 'Time')).toHaveText('09:00');
    expect(await bookingOf(hiker, booking.id)).toMatchObject({ date: DAY_B, slot: '09:00', partySize: 2 });
    expect(await freeSeats(hiker.api, DAY_A, '08:00')).toBe(16);
    expect(await freeSeats(hiker.api, DAY_B, '09:00')).toBe(14);

    // The hiker receives an email with the booking as it is now
    const email = await waitForEmail(hiker.api, hiker.email, `Booking changed: ${reference}`);
    expect(email.Text).toContain(`Hello ${HIKER_NAME},`);
    expect(email.Text).toContain(`Booking reference: ${reference}`);
    expect(email.Text).toContain(`Date: ${emailDate(DAY_B)}`);
    expect(email.Text).toContain('Time slot: 09:00–10:00');
    expect(email.Text).toContain('Party size: 2 people');

    // The HTML version, as an email client shows it
    await page.setContent(email.HTML);
    const emailDetail = (label: string) =>
      page.getByText(label, { exact: true }).locator('xpath=following-sibling::div[1]');
    await expect(page.getByRole('heading', { name: 'Your booking has been changed' })).toBeVisible();
    await expect(emailDetail('Booking reference')).toHaveText(reference);
    await expect(emailDetail('Date')).toHaveText(emailDate(DAY_B));
    await expect(emailDetail('Time slot')).toHaveText('09:00–10:00');
    await expect(emailDetail('Party size')).toHaveText('2 people');
  });

  test('a bigger party gets the smallest table that seats everyone', async ({ page, warden, newHiker }) => {
    // 4 people are seated like a new booking of 4: the smallest single table that fits
    // (T1 or T2, both have 4 seats), not T4 plus another table.
    await createSlot(warden, DAY_A, '12:00');
    const hiker = await newHiker(HIKER_NAME);
    const booking = await book(hiker.api, DAY_A, '12:00', 2);
    expect(booking.seatings).toEqual([{ table_number: 4, assigned_seats: 2 }]);

    await loginAs(page, hiker.email);
    await openMyBookings(page);
    const bookingCard = await startChange(page, booking.id);
    await setPartySize(bookingCard, 4);
    await saveChanges(bookingCard);
    await expect(changedPopup(page)).toBeVisible();

    await reloadMyBookings(page);
    await expect(detail(card(page, booking.id), 'Party')).toHaveText('4 people');
    await expect(detail(card(page, booking.id), 'Seats')).toHaveText(/^Table [12]: 4$/);
    expect(await freeSeats(hiker.api, DAY_A, '12:00')).toBe(12);
  });

  test('a hiker edits the food needs of a booking, then removes them all', async ({ page, warden, newHiker }) => {
    // The requirements are part of the booking; the new list replaces the old one, the seats stay.
    await createSlot(warden, DAY_A, '18:00');
    const hiker = await newHiker(HIKER_NAME);
    const booking = await book(hiker.api, DAY_A, '18:00', 3, [{ hasAllergies: false, details: '1 person: vegan' }]);

    await loginAs(page, hiker.email);
    await openMyBookings(page);
    await expect(foodNeeds(card(page, booking.id))).toHaveText(['1 person: vegan']);
    let bookingCard = await startChange(page, booking.id);
    await bookingCard.getByRole('button', { name: 'Edit food needs' }).click();
    await bookingCard.getByRole('button', { name: 'More people, need 1' }).click();
    await bookingCard.getByRole('button', { name: 'Add another' }).click();
    await bookingCard
      .getByRole('group', { name: 'Food needs, need 2' })
      .getByRole('button', { name: 'Nut allergy', exact: true })
      .click();
    await saveChanges(bookingCard);
    await expect(changedPopup(page)).toBeVisible();

    await reloadMyBookings(page);
    await expect(foodNeeds(card(page, booking.id))).toHaveText(['2 people: vegan', 'Allergy: 1 person: nut allergy']);
    await expect(detail(card(page, booking.id), 'Seats')).toHaveText(seatsText(booking.seatings));
    expect((await bookingOf(hiker, booking.id))?.requirements).toEqual([
      { hasAllergies: false, details: '2 people: vegan' },
      { hasAllergies: true, details: '1 person: nut allergy' },
    ]);

    // An empty list removes the requirements, and nothing else of the booking changes
    bookingCard = await startChange(page, booking.id);
    await bookingCard.getByRole('button', { name: 'Edit food needs' }).click();
    await bookingCard.getByRole('button', { name: 'Remove need 2' }).click();
    await bookingCard.getByRole('button', { name: 'Remove need 1' }).click();
    await saveChanges(bookingCard);
    await expect(changedPopup(page)).toBeVisible();

    await reloadMyBookings(page);
    await expect(foodNeeds(card(page, booking.id))).toHaveCount(0);
    await expect(detail(card(page, booking.id), 'Seats')).toHaveText(seatsText(booking.seatings));
    expect((await bookingOf(hiker, booking.id))?.requirements).toEqual([]);
  });

  test('a booking less than 48 hours away cannot be changed', async ({ page, warden, newHiker }) => {
    await createSlot(warden, DAY_A, '14:00');
    const hiker = await newHiker(HIKER_NAME);
    const booking = await book(hiker.api, DAY_A, '14:00', 1);

    await loginAs(page, hiker.email);
    // Only the clock of the page is moved, to noon (UTC) of the day before the slot, about one day
    // before it; the server keeps its real clock.
    await page.clock.setFixedTime(new Date(`${dayFromToday(139)}T12:00:00Z`));
    await openMyBookings(page);
    const bookingCard = card(page, booking.id);
    await expect(bookingCard.getByRole('button', { name: 'Change booking' })).toBeDisabled();
    await expect(
      bookingCard.getByText('This booking can no longer be changed: changes close 48 hours before it starts.'),
    ).toBeVisible();
  });

  test('a bigger party is refused when the seats were taken meanwhile, and the booking stays as it was', async ({
    page,
    warden,
    newHiker,
  }) => {
    // No room means no change at all.
    await createSlot(warden, DAY_A, '17:00');
    const hiker = await newHiker(HIKER_NAME);
    const crowd = await newHiker();
    const latecomer = await newHiker();
    const booking = await book(hiker.api, DAY_A, '17:00', 2); // T4
    await book(crowd.api, DAY_A, '17:00', 13); // T3 6 + 4 + 3 on the 4-seat tables: one seat left
    expect(await freeSeats(hiker.api, DAY_A, '17:00')).toBe(1);

    await loginAs(page, hiker.email);
    await openMyBookings(page);
    const bookingCard = await startChange(page, booking.id);
    // The form offers the hiker's own 2 seats plus the free one, not more
    await setPartySize(bookingCard, 3);
    await expect(bookingCard.getByRole('button', { name: 'Increase party size' })).toBeDisabled();

    // Someone else books the last seat while the form is open
    await book(latecomer.api, DAY_A, '17:00', 1);
    await saveChanges(bookingCard);
    await expect(notChangedAlert(bookingCard)).toContainText('no longer available');
    await expect(notChangedAlert(bookingCard)).toContainText('Your booking stays as it was.');

    await reloadMyBookings(page);
    await expect(detail(card(page, booking.id), 'Party')).toHaveText('2 people');
    await expect(detail(card(page, booking.id), 'Seats')).toHaveText('Table 4: 2');
    expect(await freeSeats(hiker.api, DAY_A, '17:00')).toBe(0);
  });
});
