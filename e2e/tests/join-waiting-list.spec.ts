import {
  test, expect, API, book, bookingIdOf, createSlot, dayFromToday, loginAs,
  pickDate, referenceOf, setPartySize, timeButton, waitForEmail,
} from './helpers';

// User story MH-16 - Join a waiting list.
// A hiker requests seats for a full meal, receives an offer by email and accepts it in My bookings.
// Both tests work on today + 392, with a different slot for each test.
const DAY = dayFromToday(392);
const TABLES = [{ tableNumber: 1, seats: 4 }];

test.describe('Join a waiting list', () => {
  test('a hiker joins a full meal and accepts the seats when they become available', async ({ page, warden, newHiker }) => {
    const time = '12:00';
    await createSlot(warden, DAY, time, { tables: TABLES });
    const firstHiker = await newHiker();
    const fullBooking = await book(firstHiker.api, DAY, time, 4);
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/book-table');

    await pickDate(page, DAY);
    const meal = timeButton(page, time);
    await expect(meal).toContainText('Full · waiting list');
    await meal.click();
    await setPartySize(page, 3);
    await page.getByRole('button', { name: 'Add someone with a food need' }).click();
    await page.getByRole('group', { name: 'Food needs, need 1' }).getByRole('button', { name: 'Vegetarian' }).click();
    await page.getByRole('button', { name: 'Join the waiting list' }).click();

    const receipt = page.getByText(/Waiting list request #\d+ received/);
    await expect(receipt).toBeVisible();
    const reference = referenceOf(await bookingIdOf(receipt));

    await page.goto('/my-bookings');
    const card = page.getByRole('listitem').filter({ hasText: reference });
    await expect(card.getByText('On the waiting list', { exact: true })).toBeVisible();
    await expect(card.getByText('1 person: vegetarian', { exact: true })).toBeVisible();

    const cancelled = await firstHiker.api.delete(`${API}/reservations/${fullBooking.id}`);
    expect(cancelled.status()).toBe(204);
    const email = await waitForEmail(hiker.api, hiker.email, `Mountain Hut waiting list offer · ${reference}`);
    expect(email.Text).toContain(`on ${DAY} at ${time}`);

    await page.reload();
    const offer = card.getByRole('group', { name: 'Seats offered' });
    await expect(offer).toContainText(`We are holding a table for 3 people at ${time}.`);
    await expect(offer.getByText(/^Accept before /)).toBeVisible();
    await offer.getByRole('button', { name: 'Accept the seats' }).click();

    await expect(page.getByRole('status').filter({ hasText: 'Table booked' })).toBeVisible();
    await expect(card.getByText('Confirmed', { exact: true })).toBeVisible();
    await expect(card.getByText('1 person: vegetarian', { exact: true })).toBeVisible();
    await waitForEmail(hiker.api, hiker.email, `Booking confirmed: ${reference}`);
  });

  test('a hiker can join the waiting list if the meal fills during checkout', async ({ page, warden, newHiker }) => {
    const time = '13:00';
    await createSlot(warden, DAY, time, { tables: TABLES });
    const hiker = await newHiker();
    const otherHiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/book-table');

    await pickDate(page, DAY);
    await timeButton(page, time).click();
    const bookButton = page.getByRole('button', { name: 'Book Table' });
    await expect(bookButton).toBeEnabled();

    // Another hiker takes the remaining seats after the first hiker chose the time.
    await book(otherHiker.api, DAY, time, 4);
    await bookButton.click();
    const error = page.getByRole('alertdialog');
    await expect(error.getByRole('heading', { name: 'Booking not completed' })).toBeVisible();
    await expect(error).toContainText('The requested capacity is no longer available');
    await error.getByRole('button', { name: 'Got it' }).click();

    await page.getByRole('button', { name: 'Join the waiting list' }).click();
    await expect(page.getByText(/Waiting list request #\d+ received/)).toBeVisible();
  });
});