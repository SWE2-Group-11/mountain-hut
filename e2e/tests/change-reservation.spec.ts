import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import {
  API, EMPLOYEE, WARDEN, test, expect, book, bookingsOf, createSlot, dayFromToday, freeSeats, loginAs,
  pickDate, referenceOf, setPartySize, timeButton, type Booking, type Hiker, type Seating,
} from './helpers';

// User story MH-13 - Change a reservation (by the staff).
// An employee or the warden finds a hiker, sees their upcoming reservations and changes the day, the
// time, the party size or the food needs of one, until its slot starts. The hiker is told by email.
//
// The tests work on today + 380. Each test has the warden create its own slots there, at start times of
// its own, and works on hikers registered (or guests booked) for the test.

const DAY = dayFromToday(380);

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "11 February 2027"-like text of a day, as the card shows it at the end of its long date. */
const longDatePattern = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  return new RegExp(`\\b${day} ${MONTHS[month - 1]} ${year}$`);
};

/** The seats as the card shows them, in table order: "Table 2: 3 · Table 3: 6". */
const seatsText = (seatings: Seating[]) =>
  [...seatings]
    .sort((a, b) => a.table_number - b.table_number)
    .map((s) => `Table ${s.table_number}: ${s.assigned_seats}`)
    .join(' · ');

const uniqueName = (label: string) => `${label} ${randomUUID().slice(0, 8)}`;

/** A guest without an account, booked by the staff. */
const bookGuest = async (staff: Hiker['api'], fullname: string, date: string, slot: string, partySize: number) => {
  const response = await staff.post(`${API}/reservations`, {
    data: { date, slot, partySize, hiker: { mode: 'temporary', fullname } },
  });
  expect(response.status(), `book for ${fullname}`).toBe(201);
  return (await response.json()) as Booking;
};

const openReservations = async (page: Page, email = EMPLOYEE) => {
  await loginAs(page, email);
  await page.goto('/staff/reservations');
  await expect(page.getByRole('heading', { name: 'Reservations', level: 1 })).toBeVisible();
};

/** Searches the hiker by name and shows their reservations. */
const showReservationsOf = async (page: Page, name: string) => {
  await page.getByRole('searchbox', { name: 'Find the hiker' }).fill(name);
  await page
    .getByRole('list', { name: 'Matching hikers' })
    .getByRole('listitem')
    .filter({ hasText: name })
    .getByRole('button', { name: /^Show the reservations of/ })
    .click();
  await expect(page.getByText('Loading the reservations...')).toHaveCount(0);
};

const card = (page: Page, id: number) => page.getByRole('listitem').filter({ hasText: `Reservation ${referenceOf(id)}` });

/** The value shown under a label of the card ("Time", "Party", "Seats"). */
const detail = (reservationCard: Locator, label: string) =>
  reservationCard.locator('dt', { hasText: label }).locator('xpath=following-sibling::dd[1]');

const startChange = async (page: Page, id: number) => {
  const reservationCard = card(page, id);
  await reservationCard.getByRole('button', { name: 'Change reservation' }).click();
  await expect(reservationCard.getByRole('heading', { name: 'Change the reservation' })).toBeVisible();
  return reservationCard;
};

const saveChanges = (reservationCard: Locator) => reservationCard.getByRole('button', { name: 'Save changes' }).click();
const changedPopup = (page: Page) => page.getByRole('status').filter({ hasText: 'Reservation changed' });

test.describe('Change a reservation', () => {
  test('only the staff can open the page', async ({ page, newHiker }) => {
    await page.goto('/staff/reservations');
    await expect(page).toHaveURL(/\/login$/);

    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/staff/reservations');
    await expect(page).not.toHaveURL(/\/staff\/reservations$/);
    await expect(page.getByRole('heading', { name: 'Reservations', level: 1 })).toHaveCount(0);
  });

  for (const [who, email] of [
    ['an employee', EMPLOYEE],
    ['the warden', WARDEN],
  ] as const) {
    test(`${who} opens the page from the staff menu`, async ({ page }) => {
      await loginAs(page, email);
      await page.goto('/staff/reserve');
      await page.getByRole('navigation', { name: 'Staff' }).getByRole('link', { name: 'Reservations' }).click();
      await expect(page).toHaveURL(/\/staff\/reservations$/);
      await expect(page.getByRole('heading', { name: 'Reservations', level: 1 })).toBeVisible();
    });
  }

  test('the staff find a hiker, move a reservation to another time and change the party size', async ({
    page, warden, newHiker,
  }) => {
    await createSlot(warden, DAY, '08:00');
    await createSlot(warden, DAY, '09:00');
    const hiker = await newHiker(uniqueName('Change Desk'));
    const booking = await book(hiker.api, DAY, '08:00', 2);
    await openReservations(page);

    await showReservationsOf(page, hiker.fullname);
    const reservationCard = card(page, booking.id);
    await expect(reservationCard.getByRole('heading', { level: 2 })).toHaveText(longDatePattern(DAY));
    await expect(detail(reservationCard, 'Time')).toHaveText('08:00');
    await expect(detail(reservationCard, 'Party')).toHaveText('2 people');
    await expect(detail(reservationCard, 'Seats')).toHaveText(seatsText(booking.seatings));
    await expect(reservationCard.getByText(/told of the change by email/)).toBeVisible();

    await startChange(page, booking.id);
    await expect(reservationCard.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await expect(reservationCard.getByText('Nothing has changed yet.')).toBeVisible();
    await pickDate(reservationCard, DAY);
    await timeButton(reservationCard, '09:00').click();
    await setPartySize(reservationCard, 4);
    await saveChanges(reservationCard);

    await expect(changedPopup(page)).toContainText(`Reservation ${referenceOf(booking.id)} was updated.`);
    await expect(changedPopup(page)).toContainText('The hiker was told by email.');
    await expect(detail(reservationCard, 'Time')).toHaveText('09:00');
    await expect(detail(reservationCard, 'Party')).toHaveText('4 people');

    // The server has the change, and the seats of the first time are free again
    expect((await bookingsOf(hiker.api)).find((b) => b.id === booking.id)).toMatchObject({
      date: DAY, slot: '09:00', partySize: 4,
    });
    expect(await freeSeats(hiker.api, DAY, '08:00')).toBe(16);
    expect(await freeSeats(hiker.api, DAY, '09:00')).toBe(12);

    // Back to the search for another hiker
    await page.getByRole('button', { name: 'Find another hiker' }).click();
    await expect(page.getByRole('searchbox', { name: 'Find the hiker' })).toBeVisible();
  });

  test('the staff edit the food needs of a reservation, then remove them all', async ({ page, warden, newHiker }) => {
    await createSlot(warden, DAY, '10:00');
    const hiker = await newHiker(uniqueName('Change Food'));
    const booking = await book(hiker.api, DAY, '10:00', 3, [{ hasAllergies: false, details: '1 person: vegan' }]);
    await openReservations(page, WARDEN);
    await showReservationsOf(page, hiker.fullname);

    const foodNeeds = (c: Locator) => c.locator('li', { hasText: /person|people/ });
    await expect(foodNeeds(card(page, booking.id))).toHaveText(['1 person: vegan']);
    let reservationCard = await startChange(page, booking.id);
    await reservationCard.getByRole('button', { name: 'Edit food needs' }).click();
    await reservationCard.getByRole('button', { name: 'Add another' }).click();
    await reservationCard
      .getByRole('group', { name: 'Food needs, need 2' })
      .getByRole('button', { name: 'Nut allergy', exact: true })
      .click();
    await saveChanges(reservationCard);
    await expect(changedPopup(page)).toBeVisible();
    await expect(foodNeeds(card(page, booking.id))).toHaveText(['1 person: vegan', 'Allergy: 1 person: nut allergy']);
    expect((await bookingsOf(hiker.api)).find((b) => b.id === booking.id)?.requirements).toEqual([
      { hasAllergies: false, details: '1 person: vegan' },
      { hasAllergies: true, details: '1 person: nut allergy' },
    ]);

    // An empty list removes the food needs, and the seats stay
    reservationCard = await startChange(page, booking.id);
    await reservationCard.getByRole('button', { name: 'Edit food needs' }).click();
    await reservationCard.getByRole('button', { name: 'Remove need 2' }).click();
    await reservationCard.getByRole('button', { name: 'Remove need 1' }).click();
    await saveChanges(reservationCard);
    await expect(foodNeeds(card(page, booking.id))).toHaveCount(0);
    await expect(detail(card(page, booking.id), 'Seats')).toHaveText(seatsText(booking.seatings));
    expect((await bookingsOf(hiker.api)).find((b) => b.id === booking.id)?.requirements).toEqual([]);
  });

  test('a guest without an account is found and changed, and no email is promised', async ({ page, warden }) => {
    await createSlot(warden, DAY, '11:00');
    const name = uniqueName('Change Guest');
    const booking = await bookGuest(warden, name, DAY, '11:00', 2);
    await openReservations(page);

    await page.getByRole('searchbox', { name: 'Find the hiker' }).fill(name);
    await expect(
      page.getByRole('list', { name: 'Matching hikers' }).getByRole('listitem').filter({ hasText: name }),
    ).toContainText('guest without an account');
    await showReservationsOf(page, name);

    await expect(card(page, booking.id).getByText('This guest has no account, so no email is sent.')).toBeVisible();
    const reservationCard = await startChange(page, booking.id);
    await setPartySize(reservationCard, 5);
    await saveChanges(reservationCard);

    await expect(changedPopup(page)).toContainText(`Reservation ${referenceOf(booking.id)} was updated.`);
    await expect(changedPopup(page)).not.toContainText('told by email');
    await expect(detail(reservationCard, 'Party')).toHaveText('5 people');
    const stored = await warden.get(`${API}/reservations/${booking.id}`);
    expect((await stored.json()).partySize).toBe(5);
  });

  test('a reservation whose slot has started can no longer be changed', async ({ page, warden }) => {
    await createSlot(warden, DAY, '12:00');
    const name = uniqueName('Change Started');
    const booking = await bookGuest(warden, name, DAY, '12:00', 2);
    await loginAs(page, EMPLOYEE);
    // The clock is fixed in the browser only: 14:30 UTC is after 12:00 at the hut
    await page.clock.setFixedTime(new Date(`${DAY}T14:30:00Z`));
    await page.goto('/staff/reservations');
    await showReservationsOf(page, name);

    const reservationCard = card(page, booking.id);
    await expect(reservationCard.getByText('Started', { exact: true })).toBeVisible();
    await expect(reservationCard.getByRole('button', { name: 'Change reservation' })).toBeDisabled();
    await expect(reservationCard.getByText(/can no longer be changed/)).toBeVisible();
  });

  test('a change the server refuses is explained and nothing is changed', async ({ page, warden, newHiker }) => {
    await createSlot(warden, DAY, '13:00');
    await createSlot(warden, DAY, '14:00');
    const hiker = await newHiker(uniqueName('Change Refused'));
    const first = await book(hiker.api, DAY, '13:00', 2);
    await book(hiker.api, DAY, '14:00', 2);
    await openReservations(page);
    await showReservationsOf(page, hiker.fullname);

    // The hiker already has a reservation at 14:00
    const reservationCard = await startChange(page, first.id);
    await timeButton(reservationCard, '14:00').click();
    await saveChanges(reservationCard);

    const refusal = reservationCard.getByRole('alert').filter({ hasText: 'Reservation not changed' });
    await expect(refusal).toContainText(/already has a (booking|reservation)/i);
    await expect(refusal).toContainText('The reservation stays as it was.');
    await expect(changedPopup(page)).toHaveCount(0);
    expect((await bookingsOf(hiker.api)).find((b) => b.id === first.id)).toMatchObject({ slot: '13:00', partySize: 2 });

    // Discarding closes the form
    await reservationCard.getByRole('button', { name: 'Discard changes' }).click();
    await expect(reservationCard.getByRole('heading', { name: 'Change the reservation' })).toHaveCount(0);
    await expect(detail(reservationCard, 'Time')).toHaveText('13:00');
  });

  test('a hiker without reservations, and a search with no result, say so', async ({ page, newHiker }) => {
    const hiker = await newHiker(uniqueName('Change Nothing'));
    await openReservations(page);

    await page.getByRole('searchbox', { name: 'Find the hiker' }).fill('Zzqx Nobody Here');
    await expect(page.getByText('No hiker found.')).toBeVisible();
    await expect(page.getByText(/found only until their slot starts/)).toBeVisible();

    await showReservationsOf(page, hiker.fullname);
    await expect(page.getByText(`${hiker.fullname} has no upcoming reservations.`)).toBeVisible();
    await expect(page.getByText(/slot has already started is not shown here/)).toBeVisible();
  });
});