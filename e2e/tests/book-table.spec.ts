import { test, expect, loginAs, createSlot, bookingsOf, dayFromToday, pickDate, timeButton, setPartySize, EMPLOYEE } from './helpers';

// User story MH-01 - Book a table.
// A hiker picks a day, a time and the party size and books a table; visitors are sent to the
// login page and staff do not see the booking link. Works on today + 5, where each test creates
// its own slot.

const DAY = dayFromToday(5);

test.describe('Book a table', () => {
  test('a visitor is sent to the login page', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Book a Table' }).first().click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('a hiker books a table and sees the confirmation', async ({ page, warden, newHiker }) => {
    await createSlot(warden, DAY, '13:00');
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/book-table');

    const bookButton = page.getByRole('button', { name: 'Book Table' });
    await expect(bookButton).toBeDisabled();
    await pickDate(page, DAY);
    await timeButton(page, '13:00').click();
    await setPartySize(page, 2);
    await bookButton.click();
    await expect(page.getByText(/Booking #\d+ confirmed/)).toBeVisible();

    expect(await bookingsOf(hiker.api)).toContainEqual(
      expect.objectContaining({ date: DAY, slot: '13:00', partySize: 2 }),
    );
  });

  test('staff do not see the Book a Table link', async ({ page }) => {
    await loginAs(page, EMPLOYEE);
    await page.goto('/');
    const banner = page.getByRole('banner');
    // Why: wait for the header to know the user, or the missing link would prove nothing
    await expect(banner.getByRole('link', { name: 'Staff workspace' })).toBeVisible();
    await expect(banner.getByRole('link', { name: 'Book a Table' })).toHaveCount(0);
  });
});
