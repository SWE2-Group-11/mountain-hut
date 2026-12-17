import type { APIRequestContext, Page } from '@playwright/test';
import { API, EMPLOYEE, createSlot, dayFromToday, expect, loginAs, submitLoginForm, test } from './helpers';

// User story MH-02 - Define slot capacity.
// The employee (or the warden) opens a slot for a day and time and says which tables, with how
// many seats, are available in it - either by typing them or by reusing a previous setup.
//
// Each test works on its own day among +10..+19; the previous-setup test also puts a slot on
// day +400, the furthest day of the suite, so that it comes first in the list of previous setups.

const openSlotSetup = async (page: Page, email = EMPLOYEE) => {
  await loginAs(page, email);
  await page.goto('/staff/slots');
  await expect(page.getByRole('heading', { name: 'Set up slots' })).toBeVisible();
};

const setWhen = async (page: Page, date: string, from: string, to: string) => {
  await page.locator('#slot-date').fill(date);
  await page.locator('#slot-start').fill(from);
  await page.locator('#slot-end').fill(to);
};

/** Types one table in the given row (1-based). */
const fillTable = async (page: Page, row: number, tableNumber: number, seats: number) => {
  await page.getByLabel(`Table number, row ${row}`).fill(String(tableNumber));
  await page.getByLabel(`Seats, row ${row}`).fill(String(seats));
};

const pressCreate = (page: Page) => page.getByRole('button', { name: 'Create slot' }).click();

/** The slots of a day as the hikers see them (public endpoint). */
const slotsOf = async (api: APIRequestContext, date: string) => {
  const response = await api.get(`${API}/slots?date=${date}`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Array<{
    start_time: string;
    duration: number;
    total_seats: number;
    available_seats: number;
    menu: string | null;
  }>;
};

test.describe('Define slot capacity - who can open the page', () => {
  test('a visitor is sent to the login page', async ({ page }) => {
    await page.goto('/staff/slots');

    await expect(page).toHaveURL(/\/login$/);
  });

  test('a hiker cannot use the page and has no link to it', async ({ page, newHiker }) => {
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/book-table');
    await expect(page.getByRole('banner').getByRole('link', { name: 'Manage slots' })).toHaveCount(0);

    await page.goto('/staff/slots');

    await expect(page).not.toHaveURL(/\/staff\/slots$/);
    await expect(page.getByRole('heading', { name: 'Set up slots' })).toHaveCount(0);
  });
});

test.describe('Define slot capacity - define the tables', () => {
  test('the employee opens a slot with its tables and the hikers can see its capacity', async ({ page }) => {
    const day = dayFromToday(10);
    await page.goto('/login');
    await submitLoginForm(page, EMPLOYEE);
    await expect(page).toHaveURL(/\/staff\/slots$/);
    await expect(page.getByRole('heading', { name: 'Set up slots' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Staff' }).getByRole('link', { name: 'Manage slots' })).toBeVisible();

    await setWhen(page, day, '12:00', '13:30');
    await fillTable(page, 1, 1, 4);
    await page.getByRole('button', { name: 'Add table' }).click();
    await fillTable(page, 2, 2, 6);
    await expect(page.getByText('Total:')).toContainText('10');
    await pressCreate(page);

    await expect(page.getByText('Created in this session')).toBeVisible();
    await expect(page.getByText(`${day} · 12:00-13:30`)).toBeVisible();
    await expect(page.getByText('2 tables · 10 seats')).toBeVisible();

    // The slot really exists: it is what the hikers get from the booking page
    expect(await slotsOf(page.request, day)).toEqual([
      { date: day, start_time: '12:00', duration: 90, total_seats: 10, available_seats: 10, menu: null },
    ]);
  });

  test('slots of the same day can follow each other, start at any time and have different tables', async ({ page }) => {
    const day = dayFromToday(11);
    await openSlotSetup(page);

    await setWhen(page, day, '11:15', '12:00');
    await fillTable(page, 1, 1, 4);
    await pressCreate(page);
    await expect(page.getByText(`${day} · 11:15-12:00`)).toBeVisible();

    // The form keeps the day and the tables and starts the next slot when the first one ends
    await expect(page.locator('#slot-date')).toHaveValue(day);
    await expect(page.locator('#slot-start')).toHaveValue('12:00');
    await expect(page.getByLabel('Seats, row 1')).toHaveValue('4');
    await page.locator('#slot-end').fill('13:00');
    await pressCreate(page);
    await expect(page.getByText(`${day} · 12:00-13:00`)).toBeVisible();

    // Dinner: the form still holds the lunch tables, which are changed here
    await setWhen(page, day, '17:30', '21:00');
    await fillTable(page, 1, 1, 6);
    await page.getByRole('button', { name: 'Add table' }).click();
    await fillTable(page, 2, 2, 2);
    await pressCreate(page);
    await expect(page.getByText(`${day} · 17:30-21:00`)).toBeVisible();

    const slots = await slotsOf(page.request, day);
    expect(slots.map((s) => [s.start_time, s.duration, s.total_seats])).toEqual([
      ['11:15', 45, 4],
      ['12:00', 60, 4],
      ['17:30', 210, 8],
    ]);
  });
});

test.describe('Define slot capacity - reuse a previous setup', () => {
  test('a previous setup must be chosen, can be copied into a new slot or edited as new', async ({ page, warden }) => {
    const day = dayFromToday(12);
    await createSlot(warden, dayFromToday(400), '12:00', {
      tables: [
        { tableNumber: 1, seats: 5 },
        { tableNumber: 2, seats: 5 },
        { tableNumber: 3, seats: 3 },
      ],
    });
    await openSlotSetup(page);

    await page.getByRole('tab', { name: 'Use a previous setup' }).click();
    await expect(page.getByRole('radio').first()).toBeVisible();
    await setWhen(page, day, '19:00', '20:30');
    await pressCreate(page);
    await expect(page.getByRole('main').getByRole('alert')).toHaveText('Choose one of the previous setups.');
    expect(await slotsOf(page.request, day)).toEqual([]);

    // Day +400 is the furthest of the suite, so its setup is the first of the list
    const setup = page.getByRole('radio').filter({ hasText: '3 tables · 13 seats' }).first();
    await expect(setup).toContainText('T1: 5');
    await expect(setup).toContainText('T3: 3');
    await setup.click();
    await expect(setup).toHaveAttribute('aria-checked', 'true');
    await pressCreate(page);

    await expect(page.getByText(`${day} · 19:00-20:30`)).toBeVisible();
    expect(await slotsOf(page.request, day)).toEqual([
      { date: day, start_time: '19:00', duration: 90, total_seats: 13, available_seats: 13, menu: null },
    ]);

    await page.getByRole('tab', { name: 'Use a previous setup' }).click();
    const item = page.getByRole('listitem').filter({ hasText: '3 tables · 13 seats' }).first();
    await item.getByRole('button', { name: 'Edit as new' }).click();

    await expect(page.getByRole('tab', { name: 'Define the tables' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByLabel('Table number, row 1')).toHaveValue('1');
    await expect(page.getByLabel('Seats, row 1')).toHaveValue('5');
    await expect(page.getByLabel('Table number, row 3')).toHaveValue('3');
    await expect(page.getByLabel('Seats, row 3')).toHaveValue('3');
    await expect(page.getByText('Total:')).toContainText('13');
  });
});

test.describe('Define slot capacity - mistakes are explained', () => {
  test('wrong times and tables are explained before sending', async ({ page }) => {
    const day = dayFromToday(14);
    await openSlotSetup(page);
    // Inside the page: a missing hiker's pop-up may be shown too (see tests/helpers.ts)
    const alert = page.getByRole('main').getByRole('alert');

    await setWhen(page, day, '13:00', '12:00');
    await fillTable(page, 1, 1, 4);
    await pressCreate(page);
    await expect(alert).toHaveText('The end time must be after the start time.');

    await setWhen(page, day, '12:00', '13:00');
    await page.getByLabel('Seats, row 1').fill('');
    await pressCreate(page);
    await expect(alert).toHaveText('Row 1: the seats must be a positive whole number.');

    await fillTable(page, 1, 1, 4);
    await page.getByRole('button', { name: 'Add table' }).click();
    await fillTable(page, 2, 1, 6);
    await pressCreate(page);
    await expect(alert).toHaveText('Table 1 appears more than once.');

    expect(await slotsOf(page.request, day)).toEqual([]);
  });

  test('a slot that overlaps an existing one is refused by the server', async ({ page, warden }) => {
    const day = dayFromToday(15);
    await createSlot(warden, day, '12:00');
    await openSlotSetup(page);

    await setWhen(page, day, '12:30', '13:30');
    await fillTable(page, 1, 1, 4);
    await pressCreate(page);

    const popup = page.getByRole('alertdialog');
    await expect(popup).toContainText('Slot not created');
    await expect(popup).toContainText('overlaps an existing slot');
    await popup.getByRole('button', { name: 'Got it' }).click();
    await expect(popup).toHaveCount(0);

    expect((await slotsOf(page.request, day)).map((s) => s.start_time)).toEqual(['12:00']);
  });
});
