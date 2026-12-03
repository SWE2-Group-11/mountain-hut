import {
  test, expect, loginAs, createSlot, dayFromToday, pickDate, timeButton, setPartySize,
  bookingIdOf, referenceOf, waitForEmail, emailDate,
} from './helpers';

// User story MH-03 - Booking confirmation email.
// A hiker who books a table receives an email with the booking details and the food needs of the
// party, allergies standing out in red. Works on today + 50, with a slot created by the test.

const DAY = dayFromToday(50);

test('a hiker who books a table receives the confirmation email with the booking and its food needs', async ({ page, warden, newHiker }) => {
  await createSlot(warden, DAY, '12:00', { end: '13:30' });
  const hiker = await newHiker('Giulia Verdi');
  await loginAs(page, hiker.email);
  await page.goto('/book-table');
  await pickDate(page, DAY);
  await timeButton(page, '12:00').click();
  await setPartySize(page, 3);

  // Two people vegetarian, one with a nut allergy who also avoids sesame
  await page.getByRole('button', { name: 'Add someone with a food need' }).click();
  await page.getByRole('button', { name: 'More people, need 1' }).click();
  await page.getByRole('group', { name: 'Food needs, need 1' }).getByRole('button', { name: 'Vegetarian' }).click();
  await page.getByRole('button', { name: 'Add another' }).click();
  await page.getByRole('group', { name: 'Food needs, need 2' }).getByRole('button', { name: 'Nut allergy' }).click();
  await page.getByLabel('Anything else? (optional)').nth(1).fill('no sesame');
  await page.getByRole('button', { name: 'Book Table' }).click();

  const receipt = page.getByText(/Booking #\d+ confirmed/);
  await expect(receipt).toBeVisible();
  const reference = referenceOf(await bookingIdOf(receipt));

  const email = await waitForEmail(hiker.api, hiker.email, `Booking confirmed: ${reference}`);

  expect(email.From.Address).toBe('no-reply@mountainhut.local');
  expect(email.Text).toContain('Your booking is confirmed');
  expect(email.Text).toContain('Hello Giulia Verdi,');
  expect(email.Text).toContain(`Booking reference: ${reference}`);
  expect(email.Text).toContain(`Date: ${emailDate(DAY)}`);
  expect(email.Text).toContain('Time slot: 12:00–13:30');
  expect(email.Text).toContain('Party size: 3 people');
  expect(email.Text).toContain(
    'Party requirements:\n- 2 people: vegetarian\n- [ALLERGY] 1 person: nut allergy, no sesame\n',
  );

  // The HTML version, as an email client would show it. Its layout tables are presentational,
  // so each detail is read as the value right below its label.
  await page.setContent(email.HTML);
  const detail = (label: string) =>
    page.getByText(label, { exact: true }).locator('xpath=following-sibling::div[1]');
  const requirements = page
    .getByRole('heading', { name: 'Party requirements' })
    .locator('xpath=following-sibling::table[1]')
    .locator('td > div');
  await expect(page.getByRole('heading', { name: 'Your booking is confirmed' })).toBeVisible();
  await expect(page.getByText('Hello Giulia Verdi,')).toBeVisible();
  await expect(detail('Booking reference')).toHaveText(reference);
  await expect(detail('Date')).toHaveText(emailDate(DAY));
  await expect(detail('Time slot')).toHaveText('12:00–13:30');
  await expect(detail('Party size')).toHaveText('3 people');
  await expect(requirements).toHaveText([
    '2 people: vegetarian',
    'ALLERGY: 1 person: nut allergy, no sesame',
  ]);
  await expect(requirements.nth(1)).toHaveCSS('color', 'rgb(176, 0, 32)');
  await expect(requirements.nth(0)).not.toHaveCSS('color', 'rgb(176, 0, 32)');
});
