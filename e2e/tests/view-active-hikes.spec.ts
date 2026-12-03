import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { API, EMPLOYEE, expect, loginAs, test } from './helpers';

// User story MH-21 - View active hikes.
// An employee sees every hiker who is out on a hike, with destination, route, passage points and the time
// they are expected back, so the staff can monitor their return. Overdue hikes come first.
// Hikers and visitors cannot open the page.
//
// Data: the API cannot register a hike that has already left, so the tests read the fixed seed
// (backend/src/tests/fixtures/seed.sql), whose times are relative to the start of the backend.
// Seed hike 3 (Laura, overdue) and seed hike 6 (Elena, in progress): read only. Seed hike 1 (Mario) is
// reserved for the confirm-arrival spec (MH-186). None of them may be confirmed here.
// Laura's hike was due back one hour before the backend started, while any hike registered through the
// API is due back in the future: no other test can put a hike before it. The page shows every hike in
// progress, so the tests never count the cards.

const LAURA_OVERDUE_HIKE = 3;
const ELENA_IN_PROGRESS_HIKE = 6;

type ActiveHike = { id: number; plannedDepartureAt: string; expectedReturnAt: string };

// Same format as the page: "Sat 5 Dec, 08:30" at the hut, built from the parts
const hutTime = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome',
});

/** A UTC time of the API as the page shows it, at the hut. */
const shownAtHut = (utc: string) => {
  const parts = hutTime.formatToParts(new Date(utc));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${part('weekday')} ${part('day')} ${part('month')}, ${part('hour')}:${part('minute')}`;
};

/** An active hike as the staff API has it now. */
const activeHike = async (staff: APIRequestContext, id: number): Promise<ActiveHike> => {
  const response = await staff.get(`${API}/hikes/active`);
  expect(response.ok()).toBeTruthy();
  const hike = ((await response.json()) as ActiveHike[]).find((h) => h.id === id);
  expect(hike, `active hike ${id}`).toBeDefined();
  return hike!;
};

/** The card of a hike, named after its hiker. */
const hikeCard = (page: Page, fullname: string) => page.getByRole('listitem', { name: `Hike of ${fullname}` });

/** The value shown under a label ("Left at", "Expected back") in a hike card. */
const figure = (card: Locator, label: string) =>
  card.locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]');

test.describe('View active hikes', () => {
  test('an employee opens Active hikes from the staff menu and sees the hikers out, the overdue one first, with its itinerary, times and contacts', async ({ page, newApi }) => {
    // The staff watch who is out and when they should be back; the late ones come first.
    // Arrange: the times of the seed hikes, which depend on when the backend started
    const staff = await newApi(EMPLOYEE);
    const hike = await activeHike(staff, LAURA_OVERDUE_HIKE);
    const inProgress = await activeHike(staff, ELENA_IN_PROGRESS_HIKE);
    await loginAs(page, EMPLOYEE);
    await page.goto('/staff/reserve');

    // Act
    const menuLink = page.getByRole('navigation', { name: 'Staff' }).getByRole('link', { name: 'Active hikes' });
    await menuLink.click();

    // Assert: the page
    await expect(page).toHaveURL(/\/staff\/hikes$/);
    await expect(page.getByRole('heading', { name: 'Active hikes', level: 1 })).toBeVisible();
    await expect(menuLink).toHaveAttribute('aria-current', 'page');

    // Assert: the overdue hike is the first card, and a hike still in time is listed after it
    await expect(page.getByRole('listitem', { name: /^Hike of / }).first()).toHaveAccessibleName('Hike of Laura Bianchi');
    const inTime = hikeCard(page, 'Elena Conti');
    await expect(inTime).toBeVisible();
    await expect(inTime.getByText('Punta Udine', { exact: true })).toBeVisible();
    await expect(figure(inTime, 'Expected back')).toHaveText(shownAtHut(inProgress.expectedReturnAt));
    await expect(inTime.getByText(/^Back in /)).toBeVisible();

    // Assert: its itinerary, in route order
    const card = hikeCard(page, 'Laura Bianchi');
    await expect(card.getByRole('heading', { name: 'Laura Bianchi' })).toBeVisible();
    await expect(card.getByText('Colle delle Traversette', { exact: true })).toBeVisible();
    await expect(card.getByText('Route: via the Po springs', { exact: true })).toBeVisible();
    await expect(card.getByRole('listitem')).toHaveText(['1. Pian del Re', '2. Fiorenza lake']);

    // Assert: its times at the hut, and how late it is
    await expect(figure(card, 'Left at')).toHaveText(shownAtHut(hike.plannedDepartureAt));
    await expect(figure(card, 'Expected back')).toHaveText(shownAtHut(hike.expectedReturnAt));
    await expect(card.getByText(/^Overdue by /)).toBeVisible();

    // Assert: how to reach the hiker
    await expect(card.getByRole('link', { name: '+39 347 987 6543' })).toHaveAttribute('href', 'tel:+393479876543');
    await expect(card.locator('p').filter({ hasText: 'Emergency contact' })).toContainText('Not provided');
  });
});

test.describe('View active hikes - who can open the page', () => {
  test('only staff can open Active hikes: a visitor is sent to sign in, a hiker back to the home page', async ({ page, newHiker }) => {
    // The hikers' itineraries and contacts are for the staff only.
    // A visitor who is not logged in
    await page.goto('/staff/hikes');
    await expect(page).toHaveURL(/\/login$/);

    // A hiker has no link to the page
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/');
    await expect(page.getByRole('banner').getByRole('button', { name: 'Account menu' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Active hikes' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Staff workspace' })).toHaveCount(0);

    // ...and is sent back to the home page when typing its address
    await page.goto('/staff/hikes');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Active hikes', level: 1 })).toHaveCount(0);
  });
});
