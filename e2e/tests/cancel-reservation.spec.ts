import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import {
  test,
  expect,
  API,
  createSlot,
  book,
  bookingsOf,
  freeSeats,
  referenceOf,
  loginAs,
  dayFromToday,
  waitForEmail,
  EMPLOYEE,
  WARDEN,
  type Hiker,
} from './helpers';

// User story MH-15 - Cancel a reservation.
// The warden finds a hiker on "Reservations", cancels one of their reservations after a confirmation, the
// seats become free again and the hiker is told by email. Employees can change reservations, not cancel them.
//
// These tests work on their own day (today + 390). Each test has the warden create its own slot there
// (T1 = 4, T2 = 4: 8 seats) at a start time of its own, and a hiker registered for the test books it:
//   12:00  employee sees no cancel button      13:00  warden keeps, then cancels
//   14:00  cancelled elsewhere first           15:00, 16:00  a guest with two reservations
//   17:00, 18:00, 19:00  the search tells when a hiker comes

const OWN_DAY = dayFromToday(390);
const TABLES = [
  { tableNumber: 1, seats: 4 },
  { tableNumber: 2, seats: 4 },
];

/** Signs in as `email`, finds the hiker on the Reservations page and returns the card of one reservation. */
const openCard = async (page: Page, staffEmail: string, hiker: Hiker, bookingId: number) => {
  await loginAs(page, staffEmail);
  await page.goto('/staff/reservations');
  await page.getByLabel('Find the hiker').fill(hiker.email);
  await page.getByRole('button', { name: `Show the reservations of ${hiker.fullname}` }).click();
  const card = page.getByRole('listitem').filter({ hasText: `Reservation ${referenceOf(bookingId)}` });
  await expect(card).toBeVisible();
  return card;
};

const confirmation = (page: Page) => page.getByRole('alertdialog', { name: 'Cancel this booking' });

test.describe('Cancel a reservation', () => {
  test('an employee can change a reservation but has no button to cancel it', async ({ page, warden, newHiker }) => {
    await createSlot(warden, OWN_DAY, '12:00', { tables: TABLES });
    const hiker = await newHiker('Cancel Elena');
    const { id } = await book(hiker.api, OWN_DAY, '12:00', 2);
    const card = await openCard(page, EMPLOYEE, hiker, id);

    await expect(card.getByRole('button', { name: 'Change reservation' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Cancel reservation' })).toHaveCount(0);
  });

  test('the warden cancels a reservation: the seats are free again and the hiker is told by email', async ({
    page,
    warden,
    newHiker,
  }) => {
    await createSlot(warden, OWN_DAY, '13:00', { tables: TABLES });
    const hiker = await newHiker('Cancel Carla');
    const { id } = await book(hiker.api, OWN_DAY, '13:00', 2);
    const card = await openCard(page, WARDEN, hiker, id);

    // Keep booking closes the question and cancels nothing
    await card.getByRole('button', { name: 'Cancel reservation' }).click();
    await expect(confirmation(page)).toContainText('The hiker is told by email.');
    await expect(confirmation(page).getByRole('button', { name: 'Keep booking' })).toBeFocused();
    await confirmation(page).getByRole('button', { name: 'Keep booking' }).click();
    await expect(confirmation(page)).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Cancel reservation' })).toBeVisible();
    expect(await freeSeats(hiker.api, OWN_DAY, '13:00')).toBe(6);

    await card.getByRole('button', { name: 'Cancel reservation' }).click();
    await confirmation(page).getByRole('button', { name: 'Yes, cancel booking' }).click();

    // The pop-up confirms, and the reservation leaves the list: it was the hiker's only one
    await expect(page.getByRole('status').filter({ hasText: 'Reservation cancelled' })).toContainText(
      `Reservation ${referenceOf(id)} was cancelled`,
    );
    await expect(card).toHaveCount(0);
    await expect(page.getByText('has no upcoming reservations.')).toBeVisible();

    // The seats are free again, for everybody, and the hiker has the cancellation email
    expect(await bookingsOf(hiker.api)).not.toContainEqual(expect.objectContaining({ id }));
    expect(await freeSeats(hiker.api, OWN_DAY, '13:00')).toBe(8);
    await waitForEmail(hiker.api, hiker.email, `Your Mountain Hut reservation has been cancelled · ${referenceOf(id)}`);
  });

  test('a reservation already cancelled in another window is reported as such', async ({ page, warden, newHiker }) => {
    await createSlot(warden, OWN_DAY, '14:00', { tables: TABLES });
    const hiker = await newHiker('Cancel Dario');
    const { id } = await book(hiker.api, OWN_DAY, '14:00', 2);
    const card = await openCard(page, WARDEN, hiker, id);

    // The hiker cancels it meanwhile
    const response = await hiker.api.delete(`${API}/reservations/${id}`);
    expect(response.status()).toBe(204);

    await card.getByRole('button', { name: 'Cancel reservation' }).click();
    await confirmation(page).getByRole('button', { name: 'Yes, cancel booking' }).click();

    await expect(page.getByRole('status').filter({ hasText: 'Reservation already cancelled' })).toBeVisible();
    await expect(card).toHaveCount(0);
  });

  test('a guest with several reservations is found once for each, with the day, time and party of each', async ({
    page,
    warden,
  }) => {
    await createSlot(warden, OWN_DAY, '15:00', { tables: TABLES });
    await createSlot(warden, OWN_DAY, '16:00', { tables: TABLES });
    // The same guest, without an account, booked twice by the staff
    const fullname = `Guest ${randomUUID().slice(0, 8)}`;
    const reserveForGuest = async (slot: string, partySize: number) => {
      const response = await warden.post(`${API}/reservations`, {
        data: { date: OWN_DAY, slot, partySize, hiker: { mode: 'temporary', fullname } },
      });
      expect(response.status(), `guest booking at ${slot}`).toBe(201);
      return (await response.json()).id as number;
    };
    await reserveForGuest('15:00', 2);
    const later = await reserveForGuest('16:00', 3);

    await loginAs(page, WARDEN);
    await page.goto('/staff/reservations');
    await page.getByLabel('Find the hiker').fill(fullname);

    // Two results with the same name: the time and the party tell them apart
    const results = page.getByRole('list', { name: 'Matching hikers' }).getByRole('listitem');
    await expect(results).toHaveCount(2);
    await expect(results.filter({ hasText: 'at 15:00 · 2 people' })).toHaveCount(1);
    const second = results.filter({ hasText: 'at 16:00 · 3 people' });
    await expect(second).toHaveCount(1);

    // The one picked is the one shown
    await second.getByRole('button', { name: `Show the reservations of ${fullname}` }).click();
    await expect(page.getByRole('listitem').filter({ hasText: `Reservation ${referenceOf(later)}` })).toBeVisible();
  });

  test('the search lists the upcoming reservations of each hiker: one, several, or none', async ({ page, warden, newHiker }) => {
    await createSlot(warden, OWN_DAY, '17:00', { tables: TABLES });
    await createSlot(warden, OWN_DAY, '18:00', { tables: TABLES });
    await createSlot(warden, OWN_DAY, '19:00', { tables: TABLES });
    const onlyOne = await newHiker('Cancel Olga');
    await book(onlyOne.api, OWN_DAY, '19:00', 1);
    const several = await newHiker('Cancel Sara');
    await book(several.api, OWN_DAY, '18:00', 3);
    await book(several.api, OWN_DAY, '17:00', 2);
    const nobody = await newHiker('Cancel Nico');

    await loginAs(page, WARDEN);
    await page.goto('/staff/reservations');
    const results = page.getByRole('list', { name: 'Matching hikers' }).getByRole('listitem');
    const search = page.getByLabel('Find the hiker');

    await search.fill(onlyOne.email);
    await expect(results).toHaveCount(1);
    await expect(results.first()).toContainText('at 19:00 · 1 person');

    // With several, each one has its line, the next first
    await search.fill(several.email);
    await expect(results).toHaveCount(1);
    await expect(results.first()).toContainText(/at 17:00 · 2 people[\s\S]*at 18:00 · 3 people/);

    await search.fill(nobody.email);
    await expect(results).toHaveCount(1);
    await expect(results.first()).toContainText('No upcoming reservations');
  });
});