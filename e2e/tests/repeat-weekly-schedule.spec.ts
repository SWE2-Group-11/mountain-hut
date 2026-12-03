import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { API, EMPLOYEE, WARDEN, book, bookingsOf, expect, loginAs, test } from './helpers';

// User story MH-09 - Repeat a weekly schedule.
// The employee (or the warden) copies the slots of one week into other weeks; the target weeks
// are replaced entirely, unless one of them already has bookings, in which case nothing is copied.
//
// Every test works on weeks of its own, far in the future, so no other test (of this spec or of
// another) has slots in them; bookings are made by hikers registered in the test:
//   weeks +22, +31, +32   copy into two weeks
//   weeks +25, +35, +36   booked target
//   weeks +37..+46        targets and source picker: the page's clock is moved to week +41, because
//                         the page counts its weeks ("The next 4 weeks", the past ones) from today

const REPEAT_PAGE = '/staff/slots/repeat';
const HUT_TIMEZONE = 'Europe/Rome';

test.use({ timezoneId: HUT_TIMEZONE });

const hutDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: HUT_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function addDays(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

function weekStart(offset: number): string {
  const today = hutDate.format(new Date());
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  return addDays(today, offset * 7 - (weekday + 6) % 7);
}

/** Weeks ahead of the real today that the page's clock is moved by, in the target picker test. */
const CLOCK_WEEKS = 41;

type SlotInput = {
  date: string;
  startTime: string;
  endTime: string;
  tables: { tableNumber: number; seats: number }[];
};

async function openRepeatPage(page: Page, email = EMPLOYEE) {
  await loginAs(page, email);
  await page.goto(REPEAT_PAGE);
  await expect(page.getByRole('heading', { name: 'Repeat a week' })).toBeVisible();
}

async function createSlot(request: APIRequestContext, slot: SlotInput) {
  const response = await request.post(`${API}/slots`, { data: slot });
  await expect(response).toBeOK();
}

async function configurations(request: APIRequestContext, week: string) {
  const response = await request.get(`${API}/slots/configurations`, {
    params: { from: week, to: addDays(week, 6), limit: 100 },
  });
  await expect(response).toBeOK();
  return await response.json() as (SlotInput & { totalSeats: number })[];
}

const sourceCalendar = (page: Page) => page.getByRole('group', { name: 'Week to copy' });

/** Shows the month of a week on the calendar with its month buttons, and returns the row of that week. */
async function showWeek(calendar: Locator, week: string) {
  const wanted = week.slice(0, 7); // a week is listed in the month of its Monday
  for (let step = 0; step < 60; step++) {
    const shown = (await calendar.getAttribute('data-month'))!;
    if (shown === wanted) break;
    await calendar.getByRole('button', { name: shown < wanted ? 'Next month' : 'Previous month' }).click();
  }
  return calendar.locator(`[data-week="${week}"]`);
}

/** Clicks a week on the calendar: the whole week is the source. */
async function pickWeek(calendar: Locator, week: string) {
  await (await showWeek(calendar, week)).click();
}

const targetWeek = (page: Page, week: string) => page.locator(`#target-${week}`);
const copyButton = (page: Page) => page.getByRole('button', { name: /^Copy to \d+ weeks?$/ });
const confirmation = (page: Page) => page.getByRole('alertdialog', { name: 'Before you copy' });
const confirmCopy = (page: Page) =>
  confirmation(page).getByRole('button', { name: /^Yes, copy to \d+ weeks?$/ }).click();

test.describe('Repeat a weekly schedule (MH-09)', () => {
  test('staff select and clear future targets, excluding the source week, and an empty week cannot be copied', async ({
    page,
  }) => {
    // The page thinks today is the Monday of week +41 (noon in the hut, so it stays Monday in any time zone
    // the browser may use): its weeks are the ones this test owns. Only the page's clock moves, not the server's.
    await page.clock.setFixedTime(new Date(`${weekStart(CLOCK_WEEKS)}T12:00:00+01:00`));
    const week = (offset: number) => weekStart(CLOCK_WEEKS + offset);
    await loginAs(page, EMPLOYEE);
    await page.goto('/staff/slots');
    await page.getByRole('navigation', { name: 'Staff' }).getByRole('link', { name: 'Copy a week' }).click();
    await expect(page).toHaveURL(/\/staff\/slots\/repeat$/);
    await expect(page.getByRole('heading', { name: 'Repeat a week' })).toBeVisible();

    // The calendar opens on the current week and goes from four weeks ago to 26 weeks ahead
    const source = sourceCalendar(page);
    await expect(source.locator(`[data-week="${week(0)}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(source).toHaveAttribute('data-min', week(-4));
    await expect(source).toHaveAttribute('data-max', week(26));

    await pickWeek(source, week(-4));
    await expect(page.getByText('This week has no slots', { exact: false })).toBeVisible();
    await targetWeek(page, week(1)).check();
    await expect(copyButton(page)).toBeDisabled();

    const targets = page.getByRole('group', { name: 'Weeks that will get the schedule' });
    const nextWeek = week(1);
    await pickWeek(source, nextWeek);

    // A click chooses one whole week
    await expect(source.locator(`[data-week="${nextWeek}"]`)).toHaveAttribute('aria-pressed', 'true');
    await expect(source.locator('[data-week][aria-pressed="true"]')).toHaveCount(1);

    await expect(targetWeek(page, week(0))).toHaveCount(0);
    await expect(targetWeek(page, nextWeek)).toBeDisabled();
    await page.getByRole('button', { name: 'The next 4 weeks' }).click();
    await expect(targets.getByRole('checkbox', { checked: true })).toHaveCount(4);
    for (const offset of [2, 3, 4, 5]) {
      await expect(targetWeek(page, week(offset))).toBeChecked();
    }
    await pickWeek(source, week(2));
    await expect(targetWeek(page, week(2))).not.toBeChecked();
    await expect(targetWeek(page, week(2))).toBeDisabled();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(targets.getByRole('checkbox', { checked: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copy schedule' })).toBeDisabled();
  });

  test('an employee copies multiple days into two future weeks and replaces an unbooked schedule', async ({
    page, newHiker,
  }) => {
    const source = weekStart(22);
    const emptyTarget = weekStart(31);
    const existingTarget = weekStart(32);
    const mondaySlot = {
      date: source, startTime: '11:30', endTime: '13:00',
      tables: [{ tableNumber: 1, seats: 4 }, { tableNumber: 3, seats: 6 }],
    };
    const sundaySlot = {
      date: addDays(source, 6), startTime: '19:00', endTime: '21:00',
      tables: [{ tableNumber: 2, seats: 5 }],
    };
    const oldSlot = {
      date: addDays(existingTarget, 2), startTime: '14:00', endTime: '15:00',
      tables: [{ tableNumber: 1, seats: 2 }],
    };

    await openRepeatPage(page);
    await createSlot(page.request, mondaySlot);
    await createSlot(page.request, sundaySlot);
    await createSlot(page.request, oldSlot);
    const hiker = await newHiker();
    const booking = await book(hiker.api, mondaySlot.date, mondaySlot.startTime, 2);
    const originalBookings = await bookingsOf(hiker.api);
    expect(originalBookings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: booking.id, date: source, slot: mondaySlot.startTime }),
    ]));

    await pickWeek(sourceCalendar(page), source);
    await expect(page.getByText('2 slots on 2 days will be copied', { exact: false })).toBeVisible();
    await expect(page.getByText('11:30 - 13:00', { exact: true })).toBeVisible();
    await expect(page.getByText('19:00 - 21:00', { exact: true })).toBeVisible();
    await targetWeek(page, emptyTarget).check();
    await targetWeek(page, existingTarget).check();
    await copyButton(page).click();
    await expect(confirmation(page)).toContainText('completely replaced');

    await confirmation(page).getByRole('button', { name: 'Go back' }).click();
    await expect(confirmation(page)).toHaveCount(0);
    expect(await configurations(page.request, emptyTarget)).toEqual([]);
    expect(await configurations(page.request, existingTarget)).toEqual([{ ...oldSlot, totalSeats: 2 }]);

    await copyButton(page).click();
    await confirmCopy(page);
    const status = page.getByRole('status').filter({ hasText: 'Schedule copied' });
    await expect(status).toContainText('2 slots copied into 2 weeks.');

    for (const target of [emptyTarget, existingTarget]) {
      expect(await configurations(page.request, target)).toEqual([
        { ...sundaySlot, date: addDays(target, 6), totalSeats: 5 },
        { ...mondaySlot, date: target, totalSeats: 10 },
      ]);
    }
    expect(await configurations(page.request, source)).toEqual([
      { ...sundaySlot, totalSeats: 5 },
      { ...mondaySlot, totalSeats: 10 },
    ]);
    expect(await bookingsOf(hiker.api)).toEqual(originalBookings);
  });

  test('a booked target prevents the entire copy and removing it allows the copy', async ({
    page, newHiker,
  }) => {
    const source = weekStart(25);
    const unbookedTarget = weekStart(35);
    const bookedTarget = weekStart(36);
    const sourceSlot = {
      date: addDays(source, 1), startTime: '12:15', endTime: '13:45',
      tables: [{ tableNumber: 3, seats: 7 }],
    };
    const unbookedSlot = {
      date: unbookedTarget, startTime: '11:00', endTime: '12:00',
      tables: [{ tableNumber: 1, seats: 6 }],
    };
    const bookedSlot = { ...unbookedSlot, date: addDays(bookedTarget, 6) };

    await openRepeatPage(page, WARDEN);
    await createSlot(page.request, sourceSlot);
    await createSlot(page.request, unbookedSlot);
    await createSlot(page.request, bookedSlot);
    const hiker = await newHiker();
    const booking = await book(hiker.api, bookedSlot.date, bookedSlot.startTime, 2);

    await pickWeek(sourceCalendar(page), source);
    await expect(page.getByText('12:15 - 13:45', { exact: true })).toBeVisible();
    await targetWeek(page, unbookedTarget).check();
    await targetWeek(page, bookedTarget).check();
    await copyButton(page).click();
    await confirmCopy(page);

    const error = page.getByRole('alertdialog').filter({ hasText: 'Schedule not copied' });
    await expect(error).toContainText('already has bookings');
    await expect(error).toContainText('Nothing was copied');
    const originalBookedWeek = [{ ...bookedSlot, totalSeats: 6 }];
    expect(await configurations(page.request, unbookedTarget)).toEqual([{ ...unbookedSlot, totalSeats: 6 }]);
    expect(await configurations(page.request, bookedTarget)).toEqual(originalBookedWeek);

    await error.getByRole('button', { name: 'Got it' }).click();
    await targetWeek(page, bookedTarget).uncheck();
    await copyButton(page).click();
    await confirmCopy(page);

    const status = page.getByRole('status').filter({ hasText: 'Schedule copied' });
    await expect(status).toContainText('1 slot copied into 1 week.');
    expect(await configurations(page.request, unbookedTarget)).toEqual([
      { ...sourceSlot, date: addDays(unbookedTarget, 1), totalSeats: 7 },
    ]);
    expect(await configurations(page.request, bookedTarget)).toEqual(originalBookedWeek);
    expect(await bookingsOf(hiker.api)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: booking.id, date: bookedSlot.date, slot: bookedSlot.startTime }),
    ]));
  });
});