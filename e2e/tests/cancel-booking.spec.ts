import type { Page } from '@playwright/test';
import { test, expect, API, createSlot, book, bookingsOf, freeSeats, referenceOf, loginAs, dayFromToday } from './helpers';

// User story MH-08 - Cancel a booking.
// A hiker opens "My bookings", cancels one of their upcoming bookings after a confirmation, and the
// seats become free again. A cancellation is allowed at any time.
//
// These tests work on their own day (today + 120). Each test has the warden create its own slots
// there (T1 = 4, T2 = 4: 8 seats) at start times of its own, and a hiker registered for the test books them:
//   12:00  keep, then cancel        14:00  cancelled elsewhere first
//   15:00, 16:00  cancel when changes are closed and after the slot has ended

const OWN_DAY = dayFromToday(120);
const TABLES = [
  { tableNumber: 1, seats: 4 },
  { tableNumber: 2, seats: 4 },
];

/** Opens "My bookings" and returns the card of one booking. */
const openCard = async (page: Page, bookingId: number) => {
  await page.goto('/my-bookings');
  const card = page.getByRole('listitem').filter({ hasText: `Booking ${referenceOf(bookingId)}` });
  await expect(card).toBeVisible();
  return card;
};

const confirmation = (page: Page) => page.getByRole('alertdialog', { name: 'Cancel this booking' });

test.describe('Cancel a booking', () => {
  test('a visitor who is not logged in cannot open My bookings', async ({ page }) => {
    await page.goto('/my-bookings');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('cancelling marks the booking, frees the seats and the booking is gone after a reload', async ({
    page,
    warden,
    newHiker,
  }) => {
    await createSlot(warden, OWN_DAY, '12:00', { tables: TABLES });
    const hiker = await newHiker();
    const { id } = await book(hiker.api, OWN_DAY, '12:00', 2);
    await loginAs(page, hiker.email);
    const card = await openCard(page, id);

    // Keep booking closes the question and cancels nothing
    await card.getByRole('button', { name: 'Cancel booking' }).click();
    await expect(confirmation(page)).toContainText('Cancel this booking?');
    await expect(confirmation(page).getByRole('button', { name: 'Keep booking' })).toBeFocused();
    await confirmation(page).getByRole('button', { name: 'Keep booking' }).click();
    await expect(confirmation(page)).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Cancel booking' })).toBeVisible();
    await expect(card.getByText('Cancelled', { exact: true })).toHaveCount(0);

    await card.getByRole('button', { name: 'Cancel booking' }).click();
    await confirmation(page).getByRole('button', { name: 'Yes, cancel booking' }).click();

    // The pop-up confirms, and the card stays on the page, marked as cancelled, with no buttons left
    await expect(page.getByRole('status').filter({ hasText: 'Booking cancelled' })).toBeVisible();
    await expect(card.getByText('Cancelled', { exact: true })).toBeVisible();
    await expect(card.getByText('This booking was cancelled. The places are free again.')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Change booking' })).toHaveCount(0);

    // The seats are free again, for everybody
    expect(await bookingsOf(hiker.api)).not.toContainEqual(expect.objectContaining({ id }));
    expect(await freeSeats(hiker.api, OWN_DAY, '12:00')).toBe(8);

    // After a reload the booking is no longer listed
    await page.reload();
    await expect(page.getByRole('heading', { name: 'My bookings' })).toBeVisible();
    await expect(page.getByText(`Booking ${referenceOf(id)}`)).toHaveCount(0);
  });

  test('a booking already cancelled in another window is reported as such', async ({ page, warden, newHiker }) => {
    await createSlot(warden, OWN_DAY, '14:00', { tables: TABLES });
    const hiker = await newHiker();
    const { id } = await book(hiker.api, OWN_DAY, '14:00', 2);
    await loginAs(page, hiker.email);
    const card = await openCard(page, id);

    // Meanwhile, the same booking is cancelled elsewhere (another tab, another device)
    const other = await hiker.api.delete(`${API}/reservations/${id}`);
    expect(other.status()).toBe(204);

    await card.getByRole('button', { name: 'Cancel booking' }).click();
    await confirmation(page).getByRole('button', { name: 'Yes, cancel booking' }).click();

    await expect(page.getByRole('status').filter({ hasText: 'Booking already cancelled' })).toBeVisible();
    await expect(card.getByText('Cancelled', { exact: true })).toBeVisible();
  });

  test('a booking can be cancelled when it can no longer be changed, even after the slot has ended', async ({
    page,
    warden,
    newHiker,
  }) => {
    await createSlot(warden, OWN_DAY, '15:00', { tables: TABLES });
    await createSlot(warden, OWN_DAY, '16:00', { tables: TABLES });
    const hiker = await newHiker();
    const early = await book(hiker.api, OWN_DAY, '15:00', 2);
    const late = await book(hiker.api, OWN_DAY, '16:00', 2);
    await loginAs(page, hiker.email);

    // A cancellation has no time limit. Only the clock of the page is moved: the server keeps the
    // real one, and it accepts a cancellation at any time anyway.
    const at = (utcTime: string) => new Date(`${OWN_DAY}T${utcTime}:00Z`);
    // 06:00 UTC is 07:00 or 08:00 in the hut, hours before the 15:00 slot
    await page.clock.setFixedTime(at('06:00'));
    let card = await openCard(page, early.id);
    await expect(card.getByRole('button', { name: 'Change booking' })).toBeDisabled();
    await expect(card.getByText(/can no longer be changed/)).toBeVisible();
    await card.getByRole('button', { name: 'Cancel booking' }).click();
    await confirmation(page).getByRole('button', { name: 'Yes, cancel booking' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Booking cancelled' })).toBeVisible();
    await expect(card.getByText('Cancelled', { exact: true })).toBeVisible();

    // 20:00 UTC is 21:00 or 22:00 in the hut, after the 16:00 - 17:00 slot
    await page.clock.setFixedTime(at('20:00'));
    card = await openCard(page, late.id);
    await expect(card.getByRole('button', { name: 'Change booking' })).toBeDisabled();
    await card.getByRole('button', { name: 'Cancel booking' }).click();
    await confirmation(page).getByRole('button', { name: 'Yes, cancel booking' }).click();
    await expect(card.getByText('Cancelled', { exact: true })).toBeVisible();

    expect(await freeSeats(hiker.api, OWN_DAY, '15:00')).toBe(8);
    expect(await freeSeats(hiker.api, OWN_DAY, '16:00')).toBe(8);
  });
});
