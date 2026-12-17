import type { Page } from '@playwright/test';
import {
  book,
  bookingIdOf,
  bookingsOf,
  createSlot,
  dayFromToday,
  EMPLOYEE,
  emailDate,
  expect,
  freeSeats,
  referenceOf,
  setPartySize,
  submitLoginForm,
  test,
  waitForEmail,
  type Booking,
  type Hiker,
} from './helpers';

// MH-91 - Automatic booking after log in ("Prefill info in UI").
// Agreed behaviour (PR #94): "The 'Book a table' button of the availability check now opens the
// booking page with the checked day, time and party size already filled in." A visitor who checks
// (MH-04) and presses "Book a table" logs in and finds the booking form filled in; nothing is booked
// until the hiker presses "Book Table" (MH-01, one booking per hiker and slot), which sends the
// confirmation email (MH-03).
//
// Data: every test creates its own slot of DAY (today + 80) at its own start time, with the seeded
// layout (16 seats), and books with hikers registered just for it, so its bookings and emails are
// its own. Login is what this spec is about, so it goes through the login page.

const DAY = dayFromToday(80);
const SLOT_SEATS = 16;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "7 Feb 2027"-like text of a YYYY-MM-DD day, loose on the month name ("Sep" or "Sept"). Labels touch
 * the values in the text of the summary ("Date7 Feb 2027Time"), so digits, not word edges, bound it. */
const shortDatePattern = (day: string) => {
  const [year, month, date] = day.split('-').map(Number);
  return new RegExp(`(?<!\\d)${date} ${MONTHS[month - 1]}\\w* ${year}(?!\\d)`);
};

/** The hiker's bookings in the given slot. */
const bookingsIn = async (hiker: Hiker, day: string, start: string): Promise<Booking[]> =>
  (await bookingsOf(hiker.api)).filter((b) => b.date === day && b.slot === start);

const checkAnswer = (page: Page) => page.getByRole('status').filter({ hasText: /room for/i });

/**
 * As a visitor (logged out): checks the day, the slot and the party size on the availability page,
 * presses "Book a table" in the answer and arrives on the login page.
 */
const checkAndAskToBook = async (page: Page, day: string, start: string, party: number) => {
  await page.goto('/availability');
  await page.getByLabel('Day', { exact: true }).fill(day);
  const time = page.getByRole('radiogroup', { name: 'Time' }).getByRole('radio', { name: new RegExp(`^${start}`) });
  await time.click();
  await expect(time).toHaveAttribute('aria-checked', 'true');
  await setPartySize(page, party, { lowercase: true });
  await page.getByRole('button', { name: 'Check availability' }).click();
  await expect(checkAnswer(page)).toContainText(new RegExp(`room for ${party} people`, 'i'));
  await checkAnswer(page).getByRole('link', { name: 'Book a table' }).click();
  await expect(page).toHaveURL(/\/login$/);
};

/** Waits for the booking page to have loaded the times of the chosen day. */
const bookingPageReady = async (page: Page) => {
  await expect(page.getByRole('heading', { name: 'Reserve your table' })).toBeVisible();
  await expect(page.getByText('Loading available times...')).toHaveCount(0);
};

const summary = (page: Page) => page.getByRole('heading', { name: 'Your Reservation' }).locator('xpath=..');
const bookButton = (page: Page) => page.getByRole('button', { name: 'Book Table' });
const receipt = (page: Page) => page.getByText(/Booking #\d+ confirmed/);

/** The booking form shows the checked day, time and party size (always more than one here). */
const expectFormFilledWith = async (page: Page, day: string, start: string, party: number) => {
  await bookingPageReady(page);
  await expect(summary(page)).toContainText(shortDatePattern(day));
  await expect(summary(page)).toContainText(start);
  await expect(summary(page)).toContainText(`${party} people`);
  await expect(page.getByText(/^\d+ (Person|People)$/)).toHaveText(`${party} People`);
  await expect(bookButton(page)).toBeEnabled();
};

test.describe('Booking after log in - the booking page is filled in from the check', () => {
  test('a visitor checks, logs in, presses Book Table and is booked for what was checked', async ({ page, warden, newHiker, request }) => {
    // Why: the agreed hand-off - check, log in, find the form filled in (also after reloads),
    // nothing booked until Book Table, then one booking and its confirmation email.
    const start = '07:00';
    await createSlot(warden, DAY, start);
    const hiker = await newHiker('Happy Path');

    await checkAndAskToBook(page, DAY, start, 3);
    await page.reload();
    await expect(page).toHaveURL(/\/login$/);
    await submitLoginForm(page, hiker.email, hiker.password);

    await expect(page).toHaveURL(/\/book-table/);
    await expectFormFilledWith(page, DAY, start, 3);
    await expect(page.getByRole('button', { name: 'Add someone with a food need' })).toBeVisible();
    await expect(page.getByRole('group', { name: /^Food needs, need/ })).toHaveCount(0);
    expect(await bookingsIn(hiker, DAY, start), 'nothing booked before Book Table').toEqual([]);

    await page.reload();
    await expectFormFilledWith(page, DAY, start, 3);
    await bookButton(page).click();

    await expect(receipt(page)).toBeVisible();
    const reference = referenceOf(await bookingIdOf(receipt(page)));
    expect(await bookingsIn(hiker, DAY, start)).toEqual([
      expect.objectContaining({ date: DAY, slot: start, partySize: 3, requirements: [] }),
    ]);
    expect(await freeSeats(request, DAY, start)).toBe(SLOT_SEATS - 3);

    const email = await waitForEmail(request, hiker.email, `Booking confirmed: ${reference}`);
    expect(email.Text).toContain(`Hello ${hiker.fullname},`);
    expect(email.Text).toContain(`Date: ${emailDate(DAY)}`);
    expect(email.Text).toContain(`Time slot: ${start}`);
    expect(email.Text).toContain('Party size: 3 people');
  });
});

test.describe('Booking after log in - the slot changed since the check', () => {
  test('a hiker who already has a booking in that slot is refused and not booked twice', async ({ page, warden, newHiker }) => {
    // Why: a hiker has at most one booking per slot; the hand-off must not get around it.
    const start = '10:00';
    await createSlot(warden, DAY, start);
    const hiker = await newHiker('Already Booked');
    await book(hiker.api, DAY, start, 2);

    await checkAndAskToBook(page, DAY, start, 2);
    await submitLoginForm(page, hiker.email, hiker.password);
    await expectFormFilledWith(page, DAY, start, 2);
    await bookButton(page).click();

    await expect(page.getByRole('alertdialog')).toContainText(/already have a booking/i);
    await expect(receipt(page)).toHaveCount(0);
    expect(await bookingsIn(hiker, DAY, start)).toHaveLength(1);
  });

  test('a slot that filled up meanwhile is not booked and the hiker is told', async ({ page, warden, newHiker }) => {
    // Why: a booking never goes beyond the capacity; the hiker must learn the time is gone.
    const start = '11:00';
    await createSlot(warden, DAY, start);
    const hiker = await newHiker('Slot Gone');

    await checkAndAskToBook(page, DAY, start, 2);
    await book((await newHiker('Someone Else')).api, DAY, start, SLOT_SEATS);

    await submitLoginForm(page, hiker.email, hiker.password);
    await bookingPageReady(page);

    await expect(page.getByRole('status').filter({ hasText: start })).toContainText(/meal is now full/i);
    await expect(page.getByRole('button', { name: 'Join the waiting list' })).toBeEnabled();
    await expect(bookButton(page)).toHaveCount(0);
    expect(await bookingsIn(hiker, DAY, start)).toEqual([]);
  });
});

test.describe('Booking after log in - staff log in instead', () => {
  test("when staff log in from a visitor's check nothing is booked", async ({ page, warden, request }) => {
    // Why: staff cannot book for themselves; the visitor's booking link becomes the staff reservation desk.
    const start = '13:00';
    await createSlot(warden, DAY, start);
    await checkAndAskToBook(page, DAY, start, 3);

    await submitLoginForm(page, EMPLOYEE);

    await expect(page).toHaveURL(/\/staff\/reserve(\?.*)?$/);
    expect(await freeSeats(request, DAY, start)).toBe(SLOT_SEATS);
  });
});
