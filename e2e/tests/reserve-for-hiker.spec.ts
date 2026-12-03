import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import {
  API, EMPLOYEE, WARDEN, apiLogin, bookingsOf, createSlot, dayFromToday, expect, freeSeats, loginAs, test,
} from './helpers';

// User story MH-07 - Reserve for a hiker.
// At the desk, an employee (or the warden) books a table for a hiker who is already registered,
// for a quick guest without an account, or for a new hiker whose account is created on the spot.
//
// Every test works on day +60, on a slot of its own (its own start time) with one table of 6 seats,
// created by the warden through the API; the existing hikers are registered by the test.

const DAY = dayFromToday(60);
const SLOT_CAPACITY = 6;
const PARTY_SIZE = 3;

async function openDesk(page: Page, email = EMPLOYEE) {
  await loginAs(page, email);
  await page.goto('/staff/reserve');
  await expect(page.getByRole('heading', { name: 'Reserve for a hiker' })).toBeVisible();
}

const prepareSlot = (warden: Parameters<typeof createSlot>[0], start: string) =>
  createSlot(warden, DAY, start, { tables: [{ tableNumber: 1, seats: SLOT_CAPACITY }] });

async function chooseService(page: Page, start: string) {
  await page.getByLabel('Day', { exact: true }).fill(DAY);
  await page.getByRole('radiogroup', { name: 'Service' }).getByRole('radio', { name: new RegExp(`^${start}`) }).click();
  await page.getByRole('group', { name: 'Quick party size' }).getByRole('button', { name: String(PARTY_SIZE), exact: true }).click();
}

async function selectExistingHiker(page: Page, name: string) {
  await page.getByRole('searchbox', { name: 'Search hiker' }).fill(name);
  const result = page.getByRole('list', { name: 'Matching hikers' }).getByRole('listitem').filter({ hasText: name });
  await result.getByRole('button', { name: 'Select', exact: true }).click();
}

const reserve = (page: Page) => page.getByRole('button', { name: 'Reserve table' }).click();

async function expectReceipt(page: Page, name: string) {
  await expect(page.getByRole('heading', { name: 'Reservation made' })).toBeVisible();
  await expect(page.getByText(`for ${name}`, { exact: false })).toBeVisible();
}

test.describe('Reserve for a hiker (MH-07)', () => {
  test('an employee books for an existing hiker found by name, and the same booking twice is refused', async ({
    page, warden, newHiker,
  }) => {
    const start = '12:00';
    const hiker = await newHiker(`Desk Hiker ${randomUUID().slice(0, 8)}`);
    await prepareSlot(warden, start);
    await openDesk(page);
    await chooseService(page, start);
    await selectExistingHiker(page, hiker.fullname);
    await reserve(page);

    await expectReceipt(page, hiker.fullname);
    await expect(page.getByText('Initial password', { exact: true })).toHaveCount(0);
    expect(await bookingsOf(hiker.api)).toEqual([
      expect.objectContaining({ date: DAY, slot: start, partySize: PARTY_SIZE }),
    ]);

    await page.getByRole('button', { name: 'New reservation' }).click();
    await chooseService(page, start);
    await selectExistingHiker(page, hiker.fullname);
    await reserve(page);

    const error = page.getByRole('alertdialog');
    await expect(error.getByRole('heading', { name: 'Reservation not made' })).toBeVisible();
    await expect(error).toContainText(/already has a booking/i);
    expect(await freeSeats(page.request, DAY, start)).toBe(SLOT_CAPACITY - PARTY_SIZE);
  });

  test('a warden books for a quick guest without creating an account', async ({ page, warden }) => {
    const start = '13:00';
    const name = `Quick Guest ${randomUUID()}`;
    await prepareSlot(warden, start);
    await openDesk(page, WARDEN);
    await chooseService(page, start);
    await page.getByRole('tab', { name: 'Quick guest' }).click();
    await expect(page.getByRole('button', { name: 'Reserve table' })).toBeDisabled();
    await page.getByLabel('Full name', { exact: true }).fill(name);
    await reserve(page);

    await expectReceipt(page, name);
    await expect(page.getByText('Initial password', { exact: true })).toHaveCount(0);
  });

  test('an employee creates an account and books for that hiker', async ({ page, warden, newApi }) => {
    const start = '14:00';
    const name = 'New Mountain Guest';
    const email = `guest-${randomUUID()}@mountainhut.test`;
    await prepareSlot(warden, start);
    await openDesk(page);
    await chooseService(page, start);
    await page.getByRole('tab', { name: 'New account' }).click();
    await page.getByLabel('Full name', { exact: true }).fill(name);
    await page.getByLabel('Mobile number', { exact: true }).fill('+39 333 123 4567');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await reserve(page);

    await expectReceipt(page, name);
    const box = page.getByRole('status').filter({ hasText: 'Initial password' });
    await expect(box).toContainText('they must change it at the first login');
    const password = box.locator('code');
    await expect(password).toHaveText(/\S+/);

    const hiker = await newApi();
    const initialPassword = await password.innerText();
    expect(await apiLogin(hiker, email, initialPassword)).toMatchObject({ must_change_password: true });
    // Why: until the initial password is changed the server refuses every other request (403)
    const change = await hiker.put(`${API}/accounts/current/password`, {
      data: { current_password: initialPassword, new_password: `Guest-${randomUUID()}` },
    });
    expect(change.ok()).toBeTruthy();
    expect(await bookingsOf(hiker)).toEqual([
      expect.objectContaining({ date: DAY, slot: start, partySize: PARTY_SIZE }),
    ]);
  });
});
