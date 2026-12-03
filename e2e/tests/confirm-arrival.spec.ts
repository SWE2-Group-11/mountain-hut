import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { API, EMPLOYEE, dayFromToday, expect, loginAs, test } from './helpers';

// User story MH-22 - Confirm safe arrival.
// A hiker marks their hike as safely completed, so the hut knows no follow-up action is required.
// Clarification: a hike declared completed before it started is cancelled.
// The hiker does it from My hikes (account menu); only hikers can open the page.
//
// Data: seed hike 1 (Mario, on the trail; backend/src/tests/fixtures/seed.sql) is reserved for this spec,
// which confirms it: no other spec logs in as Mario or reads that hike. The API cannot register a hike that
// has already left, so the seed is the only hike on the trail a test can use. Every run starts a new backend
// with a fresh seed, so the hike is on the trail again at each run.
// The hike not started yet belongs to a hiker registered for the test, on today + 370 (see tests/helpers.ts).

const MARIO = 'mario@mountainhut.test';
const MARIO_ON_THE_TRAIL = 1;
const DAY = dayFromToday(370);

type Hike = { id: number; plannedDepartureAt: string; expectedReturnAt: string; completedAt: string | null };

/** A local day and time ("08:00") as the API expects it: UTC, "2027-12-08T07:00:00Z". */
const utc = (day: string, time: string) => new Date(`${day}T${time}`).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** A hike of the logged-in hiker, as the server has it now. */
const hikeOf = async (api: APIRequestContext, id: number): Promise<Hike> => {
  const response = await api.get(`${API}/hikes`);
  expect(response.ok()).toBeTruthy();
  const hike = ((await response.json()) as Hike[]).find((h) => h.id === id);
  expect(hike, `hike ${id}`).toBeDefined();
  return hike!;
};

/**
 * A UTC time as the page shows it: "Thursday 3 December 2026 at 14:05". Formatted inside the browser, with
 * the page's options, so it is in the browser's time zone whatever the machine running the tests.
 */
const shown = (page: Page, time: string) =>
  page.evaluate((t) => {
    const d = new Date(t);
    const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
    return `${day.format(d).replace(',', '')} at ${hour.format(d)}`;
  }, time);

/** The card of a hike in My hikes, named by its destination. */
const hikeCard = (page: Page, destination: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { level: 2, name: destination, exact: true }) });

/** Answers yes to the question the card asks before an action that cannot be undone. */
const confirmOnCard = async (
  card: Locator,
  { ask, dialog, text, yes }: { ask: string; dialog: string; text: string; yes: string },
) => {
  await card.getByRole('button', { name: ask }).click();
  const question = card.getByRole('alertdialog', { name: dialog });
  await expect(question).toContainText(text);
  await question.getByRole('button', { name: yes }).click();
};

/**
 * Checks that the card shows the hike as closed: its badge, its times with the moment it was closed (as the
 * server recorded it), and nothing left to do on it.
 */
const expectClosed = async (
  page: Page,
  card: Locator,
  hikeId: number,
  { badge, closedLabel }: { badge: string; closedLabel: string },
) => {
  await expect(card.getByText(badge, { exact: true })).toBeVisible();
  await expect(card.getByRole('button')).toHaveCount(0);
  const hike = await hikeOf(page.request, hikeId);
  expect(hike.completedAt, 'completedAt').not.toBeNull();
  await expect(card.getByRole('term')).toHaveText(['Departure:', 'Expected back:', closedLabel]);
  await expect(card.getByRole('definition')).toHaveText([
    await shown(page, hike.plannedDepartureAt),
    await shown(page, hike.expectedReturnAt),
    await shown(page, hike.completedAt!),
  ]);
};

test.describe('Confirm safe arrival', () => {
  test('a hiker on the trail opens My hikes from the account menu, confirms the safe return, and the hike is shown as completed', async ({ page }) => {
    // Why: once the hiker is back, the hut must know that nobody has to look for them.
    // Arrange
    await loginAs(page, MARIO);
    await page.goto('/');

    // Act: open the page from the account menu
    await page.getByRole('banner').getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'My hikes' }).click();

    // Assert: every hike with its state; only the one on the trail can be confirmed
    await expect(page).toHaveURL(/\/my-hikes$/);
    await expect(page.getByRole('heading', { name: 'My hikes', level: 1 })).toBeVisible();
    const card = hikeCard(page, 'Viso Mozzo');
    await expect(card.getByText('On the trail', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: 'I am back safely' })).toBeVisible();
    for (const [destination, badge] of [['Chiaretto lake', 'Completed'], ['Monte Granero', 'Cancelled']]) {
      await expect(hikeCard(page, destination).getByText(badge, { exact: true })).toBeVisible();
      await expect(hikeCard(page, destination).getByRole('button')).toHaveCount(0);
    }

    // Act
    await confirmOnCard(card, {
      ask: 'I am back safely',
      dialog: 'Confirm your safe return',
      text: 'The hut will know that you are back and that no follow-up action is required. This cannot be undone.',
      yes: 'Yes, I am back',
    });

    // Assert: completed, also after a reload (what the hut has recorded)
    const completed = { badge: 'Completed', closedLabel: 'Back safely:' };
    await expectClosed(page, card, MARIO_ON_THE_TRAIL, completed);
    await page.reload();
    await expectClosed(page, card, MARIO_ON_THE_TRAIL, completed);
  });

  test('a hiker cancels a hike that has not started yet: they are told it will be cancelled, and then see it as cancelled', async ({ page, newHiker }) => {
    // Why: declaring a hike completed before it starts means the hiker is not going (story clarification).
    // Arrange
    const hiker = await newHiker();
    const response = await hiker.api.post(`${API}/hikes`, {
      data: {
        destination: 'Monte Granero',
        route: 'along the ridge from the hut',
        plannedDepartureAt: utc(DAY, '08:00'),
        expectedReturnAt: utc(DAY, '16:00'),
      },
    });
    expect(response.status()).toBe(201);
    const { id } = (await response.json()) as Hike;
    await loginAs(page, hiker.email);

    // Act
    await page.goto('/my-hikes');

    // Assert: a planned hike is offered for cancelling, not for a safe return
    const card = hikeCard(page, 'Monte Granero');
    await expect(card.getByText('Planned', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: 'I am back safely' })).toHaveCount(0);

    // Act + Assert: the question can be left without cancelling
    await card.getByRole('button', { name: 'Cancel this hike' }).click();
    await card.getByRole('alertdialog', { name: 'Cancel this hike' }).getByRole('button', { name: 'Go back' }).click();
    await expect(card.getByRole('alertdialog')).toHaveCount(0);
    await expect(card.getByText('Planned', { exact: true })).toBeVisible();

    // Act
    await confirmOnCard(card, {
      ask: 'Cancel this hike',
      dialog: 'Cancel this hike',
      text: 'The hut will be told that you are not going on this hike. This cannot be undone.',
      yes: 'Yes, cancel hike',
    });

    // Assert: cancelled, also after a reload
    const cancelled = { badge: 'Cancelled', closedLabel: 'Cancelled:' };
    await expectClosed(page, card, id, cancelled);
    await page.reload();
    await expectClosed(page, card, id, cancelled);
  });
});

test.describe('Confirm safe arrival - who can open the page', () => {
  test('only a hiker can open My hikes: a visitor is sent to sign in, staff back to the home page', async ({ page }) => {
    // Why: the page is where a hiker closes their own hikes.
    // A visitor who is not logged in
    await page.goto('/my-hikes');
    await expect(page).toHaveURL(/\/login$/);

    // Staff have no link to the page...
    await loginAs(page, EMPLOYEE);
    await page.goto('/');
    await page.getByRole('banner').getByRole('button', { name: 'Account menu' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'My hikes' })).toHaveCount(0);

    // ...and are sent back to the home page when typing its address
    await page.goto('/my-hikes');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'My hikes', level: 1 })).toHaveCount(0);
  });
});
