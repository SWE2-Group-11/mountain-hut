import { DatabaseSync } from 'node:sqlite';
import { API, EMPLOYEE, PASSWORD, WARDEN, apiLogin, expect, loginAs, test, uniqueEmail } from './helpers';
import { BACKEND_DB } from './helpers/backend-db';

const PAGE = '/staff/emergency';
const TITLE = 'Emergency details';
const atHours = (now: number, hours: number) => new Date(now + hours * 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Sets the test hike's times in the past, which the hike API cannot do. */
const backdateHike = (id: number, departureAt: string, expectedReturnAt: string): void => {
  const db = new DatabaseSync(BACKEND_DB, { timeout: 5_000 });
  try {
    const result = db.prepare('UPDATE hike SET planned_departure_at = ?, expected_return_at = ? WHERE id = ?')
      .run(departureAt, expectedReturnAt, id);
    expect(result.changes).toBe(1);
  } finally {
    db.close();
  }
};

test.describe('Access emergency details (MH-25)', () => {
  test('the warden can read and copy a missing hike’s details and refresh after the hiker returns', async ({ page, newApi }) => {
    const hiker = {
      fullname: 'Sofia Emergency Details',
      email: uniqueEmail('emergency'),
      password: PASSWORD,
      mobile_number: '+39 333 1010101',
      emergency_contact: 'Ada Neri, +39 333 2020202',
      notes: 'Allergic to bee stings',
    };
    const api = await newApi();
    const account = await api.post(`${API}/accounts`, { data: hiker });
    expect(account.status()).toBe(201);
    await apiLogin(api, hiker.email);

    const now = Date.now();
    const itinerary = {
      destination: 'Viso Mozzo',
      route: 'Via the Chiaretto lake',
      passagePoints: ['Pian del Re', 'Chiaretto lake'],
      partySize: 4,
      partyMembers: [
        { fullName: 'Luca Neri', mobileNumber: '+39 333 3030303' },
        { fullName: 'Anna Neri' },
      ],
    };
    const registration = await api.post(`${API}/hikes`, {
      data: { ...itinerary, plannedDepartureAt: atHours(now, 1), expectedReturnAt: atHours(now, 5) },
    });
    expect(registration.status()).toBe(201);
    const { id } = (await registration.json()) as { id: number };

    // The hike is still missing after the last alert window. It won't add pop-ups to the other specs.
    backdateHike(id, atHours(now, -12), atHours(now, -8));

    const card = page.getByRole('listitem', { name: `Missing hike of ${hiker.fullname}`, exact: true });
    try {
      await loginAs(page, WARDEN);
      await page.goto('/staff/hikes');
      const link = page.getByRole('navigation', { name: 'Staff' }).getByRole('link', { name: TITLE, exact: true });
      await link.click();
      await expect(page).toHaveURL(/\/staff\/emergency$/);
      await expect(page.getByRole('heading', { name: TITLE, level: 1 })).toBeVisible();

      await expect(card.getByText(itinerary.destination, { exact: true })).toBeVisible();
      await expect(card.getByText(`Route: ${itinerary.route}`)).toBeVisible();
      await expect(card.getByRole('region', { name: 'Hike' }).getByRole('listitem')).toHaveText([
        '1. Pian del Re', '2. Chiaretto lake',
      ]);
      await expect(card.getByText('Party of 4, 1 not named')).toBeVisible();
      const party = card.getByRole('region', { name: 'Party' });
      await expect(party.getByRole('link', { name: '+39 333 3030303' })).toHaveAttribute('href', 'tel:+393333030303');
      await expect(party.getByRole('listitem').filter({ hasText: 'Anna Neri' })).toContainText('Not provided');
      await expect(card.getByRole('link', { name: hiker.email })).toHaveAttribute('href', `mailto:${hiker.email}`);
      await expect(card.getByText(hiker.emergency_contact, { exact: true })).toBeVisible();
      await expect(card.getByText(hiker.notes, { exact: true })).toBeVisible();

      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
      await card.getByRole('button', { name: 'Copy details' }).click();
      await expect(card.getByRole('status')).toContainText('Copied. You can paste it into a message.');
      const summary = await page.evaluate(() => navigator.clipboard.readText());
      expect(summary.split('\n')).toEqual(expect.arrayContaining([
        `MISSING HIKER: ${hiker.fullname}`,
        `Route: ${itinerary.route}`,
        `Emergency contact: ${hiker.emergency_contact}`,
        '- Luca Neri, mobile +39 333 3030303',
      ]));
    } finally {
      const returned = await api.post(`${API}/hikes/${id}/completion`, { data: { action: 'confirm_return' } });
      expect(returned.status()).toBe(200);
    }

    const refresh = page.getByRole('button', { name: 'Refresh', exact: true });
    await refresh.click();
    await expect(page.getByRole('main').getByRole('status').filter({ hasText: /^Updated at / })).toBeVisible();
    await expect(card).toHaveCount(0);
  });

  test('an employee has no emergency-details menu link and cannot open the page directly', async ({ page }) => {
    await loginAs(page, EMPLOYEE);
    await page.goto('/staff/hikes');
    const menu = page.getByRole('navigation', { name: 'Staff' });
    await expect(menu.getByRole('link', { name: 'Active hikes' })).toBeVisible();
    await expect(menu.getByRole('link', { name: TITLE, exact: true })).toHaveCount(0);

    await page.goto(PAGE);
    await expect(page).toHaveURL((url) => url.pathname === '/');
    await expect(page.getByRole('heading', { name: TITLE, level: 1 })).toHaveCount(0);
  });
});
