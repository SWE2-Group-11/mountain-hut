import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, API, EMPLOYEE, loginAs, dayFromToday } from './helpers';

// User story MH-20 - Register a hike.
// Before leaving, a hiker tells the hut where they are going (destination, route, passage points)
// and when they leave and expect to be back, typing their own hike or starting from a popular one.
// A hike that overlaps another hike of the same hiker is rejected.
// User story MH-23 - Register party members: the hiker can also give how many people go and the
// details (first name, last name, optional phone number) of some or all of the others.
//
// These tests work on today + 70. Hikes belong to a hiker registered for the test, so the tests
// of this spec can use the same day and times.

const DAY = dayFromToday(70);

type Hike = {
  destination: string;
  route: string;
  passagePoints: string[];
  plannedDepartureAt: string;
  expectedReturnAt: string;
  partySize: number | null;
  partyMembers: { id: number; fullName: string; mobileNumber: string | null }[];
  status: string;
};

/** A local day and time ("08:30") as the server stores it: UTC, "2027-02-11T07:30:00Z". */
const utc = (day: string, time: string) => new Date(`${day}T${time}`).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** A local day and time as the page shows it: "Thursday 11 February 2027 at 08:30". */
const shown = (day: string, time: string) => {
  const date = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `${date.format(new Date(`${day}T${time}`)).replace(',', '')} at ${time}`;
};

/** The hikes of the logged-in hiker, as the server has them now. */
const hikesOf = async (api: APIRequestContext): Promise<Hike[]> => {
  const response = await api.get(`${API}/hikes`);
  expect(response.ok()).toBeTruthy();
  return response.json();
};

/** Fills the departure and the expected return: local times of the same day, DAY unless another is given. */
const fillTimes = async (page: Page, departure: string, back: string, day = DAY) => {
  await page.getByLabel('Planned departure').fill(`${day}T${departure}`);
  await page.getByLabel('Expected return').fill(`${day}T${back}`);
};

const registerButton = (page: Page) => page.getByRole('button', { name: 'Register hike', exact: true });
const popularHike = (page: Page, destination: string) =>
  page.getByRole('list', { name: 'Popular hikes' }).getByRole('button', { name: new RegExp(`^${destination}`) });
const registered = (page: Page) => page.getByRole('status').filter({ hasText: 'Hike registered' });
const rejection = (page: Page) => page.getByRole('alertdialog').filter({ hasText: 'Hike not registered' });

test.describe('Register a hike', () => {
  test('only a hiker can open the page', async ({ page }) => {
    await page.goto('/register-hike');
    await expect(page).toHaveURL(/\/login$/);

    // Staff are sent back to the home page
    await loginAs(page, EMPLOYEE);
    await page.goto('/register-hike');
    await expect(page).toHaveURL(/\/$/);
  });

  test('a hiker registers their own hike and sees what the hut now knows', async ({ page, newHiker }) => {
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Register a hike' }).click();
    await expect(page.getByRole('heading', { name: 'Register your hike' })).toBeVisible();

    await page.getByLabel('Destination').fill('Monte Granero');
    await page.getByLabel('Route', { exact: true }).fill('along the ridge from the hut');
    // Three passage points, then the middle one is removed: the others keep their order
    for (const [i, name] of ['Pian del Re', 'Colle Armoine', 'Rifugio Granero'].entries()) {
      await page.getByRole('button', { name: 'Add a passage point' }).click();
      await page.getByLabel(`Passage point ${i + 1}`, { exact: true }).fill(name);
    }
    await page.getByRole('button', { name: 'Remove passage point 2' }).click();
    await expect(page.getByLabel('Passage point 2', { exact: true })).toHaveValue('Rifugio Granero');
    await expect(page.getByLabel('Passage point 3', { exact: true })).toHaveCount(0);

    await fillTimes(page, '08:30', '18:00');
    await expect(page.getByText('You will be out for 9 h 30 min.')).toBeVisible();
    await registerButton(page).click();

    await expect(registered(page)).toBeVisible();
    await expect(page.getByRole('definition')).toHaveText([
      'Monte Granero',
      'along the ridge from the hut',
      '1. Pian del Re · 2. Rifugio Granero',
      shown(DAY, '08:30'),
      shown(DAY, '18:00'),
      'Not given',
      'None listed',
    ]);

    expect(await hikesOf(hiker.api)).toEqual([
      expect.objectContaining({
        destination: 'Monte Granero',
        route: 'along the ridge from the hut',
        passagePoints: ['Pian del Re', 'Rifugio Granero'],
        plannedDepartureAt: utc(DAY, '08:30'),
        expectedReturnAt: utc(DAY, '18:00'),
        status: 'registered',
      }),
    ]);

    // The hiker can go on with another hike, from an empty form
    await page.getByRole('button', { name: 'Register another hike' }).click();
    await expect(page.getByLabel('Destination')).toHaveValue('');
    await expect(page.getByLabel('Planned departure')).toHaveValue('');
  });

  test('a hiker starts from a popular hike and registers it', async ({ page, newHiker }) => {
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/register-hike');

    // A popular hike fills the form, and a second choice replaces it
    await popularHike(page, 'Colle delle Traversette').click();
    await popularHike(page, 'Viso Mozzo').click();
    await expect(page.getByLabel('Destination')).toHaveValue('Viso Mozzo');
    await expect(page.getByLabel('Route', { exact: true })).toHaveValue('via the Chiaretto lake');
    await expect(page.getByLabel('Passage point 1', { exact: true })).toHaveValue('Pian del Re');
    await expect(page.getByLabel('Passage point 2', { exact: true })).toHaveValue('Chiaretto lake');
    await expect(page.getByLabel('Passage point 3', { exact: true })).toHaveCount(0);
    await expect(popularHike(page, 'Viso Mozzo')).toHaveAttribute('aria-pressed', 'true');
    await expect(popularHike(page, 'Colle delle Traversette')).toHaveAttribute('aria-pressed', 'false');

    // The hiker may still change it: the hike is then their own, no longer the popular one
    await page.getByLabel('Route', { exact: true }).fill('via the Chiaretto lake and the Sella lakes');
    await expect(popularHike(page, 'Viso Mozzo')).toHaveAttribute('aria-pressed', 'false');

    await fillTimes(page, '07:00', '16:15');
    await expect(page.getByText('You will be out for 9 h 15 min.')).toBeVisible();
    await registerButton(page).click();

    await expect(registered(page)).toBeVisible();
    expect(await hikesOf(hiker.api)).toEqual([
      expect.objectContaining({
        destination: 'Viso Mozzo',
        route: 'via the Chiaretto lake and the Sella lakes',
        passagePoints: ['Pian del Re', 'Chiaretto lake'],
        plannedDepartureAt: utc(DAY, '07:00'),
        expectedReturnAt: utc(DAY, '16:15'),
      }),
    ]);
  });

  test('a hiker gives the size of the party and the details of some of the people', async ({ page, newHiker }) => {
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/register-hike');

    await page.getByLabel('Destination').fill('Monte Granero');
    await page.getByLabel('Route', { exact: true }).fill('along the ridge from the hut');
    await fillTimes(page, '08:30', '18:00');

    // Four people go and the hiker knows two of the three others: the empty row is not sent
    await page.getByLabel('Number of people').fill('4');
    await expect(page.getByText('you can add up to 3')).toBeVisible();
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Add a person' }).click();
    await expect(page.getByRole('button', { name: 'Add a person' })).toBeDisabled();
    await page.getByLabel('Person 1 first name').fill('Anna');
    await page.getByLabel('Person 1 last name').fill('Verdi');
    await page.getByLabel('Person 1 phone number').fill('+39 333 111 2222');
    await page.getByLabel('Person 2 first name').fill('Bruno');
    await page.getByLabel('Person 2 last name').fill('Neri');
    await registerButton(page).click();

    await expect(registered(page)).toBeVisible();
    await expect(page.getByText('4 people, you included')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'Anna Verdi' })).toContainText('+39 333 111 2222');
    await expect(page.getByRole('listitem').filter({ hasText: 'Bruno Neri' })).toBeVisible();

    expect(await hikesOf(hiker.api)).toEqual([
      expect.objectContaining({
        partySize: 4,
        partyMembers: [
          { id: expect.any(Number), fullName: 'Anna Verdi', mobileNumber: '+39 333 111 2222' },
          { id: expect.any(Number), fullName: 'Bruno Neri', mobileNumber: null },
        ],
      }),
    ]);

    // The hiker sees the party in My hikes
    await page.goto('/my-hikes');
    const card = page.getByRole('listitem').filter({ hasText: 'Monte Granero' });
    await expect(card).toContainText('4 people, you included');
    await expect(card).toContainText('Anna Verdi');
  });

  test('the page asks for the first and last name of a listed person and for a size that fits', async ({ page, newHiker }) => {
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/register-hike');
    await page.getByLabel('Destination').fill('Monte Granero');
    await page.getByLabel('Route', { exact: true }).fill('along the ridge from the hut');
    await fillTimes(page, '08:30', '18:00');

    // A listed person needs a first and a last name; the phone number is optional
    await page.getByRole('button', { name: 'Add a person' }).click();
    await page.getByLabel('Person 1 first name').fill('Anna');
    await registerButton(page).click();
    await expect(page.getByText('Enter the last name.')).toBeVisible();
    await expect(registered(page)).toHaveCount(0);

    // A hiker who goes alone cannot list other people
    await page.getByLabel('Person 1 last name').fill('Verdi');
    await page.getByLabel('Number of people').fill('1');
    await registerButton(page).click();
    await expect(page.getByText('You are going alone')).toBeVisible();

    // The size must be a whole number of at least 1
    await page.getByLabel('Number of people').fill('0');
    await registerButton(page).click();
    await expect(page.getByText('Enter a whole number of at least 1')).toBeVisible();

    // Nothing was saved
    expect(await hikesOf(hiker.api)).toEqual([]);
  });

  test('a hike that overlaps another hike of the hiker is rejected', async ({ page, newHiker }) => {
    const hiker = await newHiker();
    const first = await hiker.api.post(`${API}/hikes`, {
      data: {
        destination: 'Monte Granero',
        route: 'along the ridge from the hut',
        plannedDepartureAt: utc(DAY, '09:00'),
        expectedReturnAt: utc(DAY, '17:00'),
      },
    });
    expect(first.status()).toBe(201);
    await loginAs(page, hiker.email);
    await page.goto('/register-hike');

    await page.getByLabel('Destination').fill('Viso Mozzo');
    await page.getByLabel('Route', { exact: true }).fill('via the Chiaretto lake');
    await fillTimes(page, '15:00', '20:00');
    await registerButton(page).click();

    await expect(rejection(page)).toContainText('The hike overlaps another registered hike');
    await rejection(page).getByRole('button', { name: 'Got it' }).click();
    await expect(rejection(page)).toHaveCount(0);
    await expect(registered(page)).toHaveCount(0);

    // The form keeps what was typed: leaving after the first hike is back is accepted
    await expect(page.getByLabel('Destination')).toHaveValue('Viso Mozzo');
    await page.getByLabel('Planned departure').fill(`${DAY}T17:30`);
    await registerButton(page).click();
    await expect(registered(page)).toBeVisible();

    expect((await hikesOf(hiker.api)).map((h) => [h.destination, h.plannedDepartureAt])).toEqual([
      ['Viso Mozzo', utc(DAY, '17:30')],
      ['Monte Granero', utc(DAY, '09:00')],
    ]);
  });

  test('the page asks for the missing details and for times that make sense', async ({ page, newHiker }) => {
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/register-hike');

    await registerButton(page).click();
    await expect(page.getByRole('alert')).toHaveText([
      'Enter where you are going.',
      'Describe the route you will take.',
      'Choose the day and time you leave.',
      'Choose the day and time you expect to be back.',
    ]);

    // A hike must be registered before it starts, and the hiker must be back after leaving
    await page.getByLabel('Destination').fill('Viso Mozzo');
    await page.getByLabel('Route', { exact: true }).fill('via the Chiaretto lake');
    const yesterday = dayFromToday(-1);
    await fillTimes(page, '08:00', '07:00', yesterday);
    await registerButton(page).click();
    await expect(page.getByRole('alert')).toHaveText([
      'The departure must be in the future.',
      'You must be back after you leave.',
    ]);
    await expect(page.getByLabel('Planned departure')).toHaveAttribute('aria-invalid', 'true');
    await expect(registered(page)).toHaveCount(0);

    await fillTimes(page, '08:00', '12:00');
    await expect(page.getByRole('alert')).toHaveCount(0);
    await registerButton(page).click();
    await expect(registered(page)).toBeVisible();
  });
});