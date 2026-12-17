import { randomUUID } from 'node:crypto';
import {
  EMPLOYEE,
  test,
  expect,
  book,
  createSlot,
  dayFromToday,
  emailDate,
  loginAs,
  referenceOf,
  setPartySize,
  timeButton,
  waitForEmail,
} from './helpers';

// User story MH-14 - Receive updates.
// When the staff change a registered hiker's reservation, the hiker gets an email with the new details
// and sees them in "My bookings". (A guest without an account gets no email: integration tests check it.)
//
// The test works on today + 410: the warden creates its own slots there, and a hiker registered for the test books.

const DAY = dayFromToday(410);

test.describe('Receive updates', () => {
  test("the staff change a hiker's reservation: the hiker gets an email with the new details and sees them in My bookings", async ({
    page,
    warden,
    newHiker,
  }) => {
    await createSlot(warden, DAY, '08:00');
    await createSlot(warden, DAY, '09:00');
    const hiker = await newHiker(`Updates ${randomUUID().slice(0, 8)}`);
    const { id } = await book(hiker.api, DAY, '08:00', 2, [{ hasAllergies: false, details: '1 person: vegan' }]);
    const reference = referenceOf(id);

    // The employee finds the hiker by email and is told the hiker will be emailed
    await loginAs(page, EMPLOYEE);
    await page.goto('/staff/reservations');
    await page.getByRole('searchbox', { name: 'Find the hiker' }).fill(hiker.email);
    await page.getByRole('button', { name: `Show the reservations of ${hiker.fullname}` }).click();
    const staffCard = page.getByRole('listitem').filter({ hasText: `Reservation ${reference}` });
    await expect(staffCard.getByText('The hiker is told of the change by email.')).toBeVisible();

    // Another time and a bigger party
    await staffCard.getByRole('button', { name: 'Change reservation' }).click();
    await expect(staffCard.getByRole('heading', { name: 'Change the reservation' })).toBeVisible();
    await timeButton(staffCard, '09:00').click();
    await setPartySize(staffCard, 3);
    await staffCard.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Reservation changed' })).toContainText(
      'The hiker was told by email.',
    );

    // The hiker's email has the reservation as it is now
    const email = await waitForEmail(hiker.api, hiker.email, `Booking changed: ${reference}`);
    expect(email.Text).toContain(`Date: ${emailDate(DAY)}`);
    expect(email.Text).toContain('Time slot: 09:00–10:00');
    expect(email.Text).toContain('Party size: 3 people');
    expect(email.Text).toContain('1 person: vegan');

    // The hiker sees the same in My bookings
    await loginAs(page, hiker.email);
    await page.goto('/my-bookings');
    const hikerCard = page.getByRole('listitem').filter({ hasText: `Booking ${reference}` });
    await expect(hikerCard.locator('dt', { hasText: 'Time' }).locator('xpath=following-sibling::dd[1]')).toHaveText('09:00');
    await expect(hikerCard.locator('dt', { hasText: 'Party' }).locator('xpath=following-sibling::dd[1]')).toHaveText('3 people');
    await expect(hikerCard.getByText('1 person: vegan')).toBeVisible();
  });
});
