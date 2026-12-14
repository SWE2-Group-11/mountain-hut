import type { APIRequestContext, Page } from '@playwright/test';
import { API, EMPLOYEE, WARDEN, createSlot, dayFromToday, expect, loginAs, test } from './helpers';

// User story MH-10 - Define menus.
// An employee or the warden writes the menu of each slot (bold, italic, lists and sub items), can reuse
// the menu of another slot as a draft, and can change or remove it until the slot starts.
//
// Every test creates the slots it needs, on a day of its own among +340..+355, and reads or changes
// only those, so the tests can run at the same time (see tests/helpers.ts). The reuse test also puts the
// menu to copy on +401, the furthest day of the suite: the page lists the latest slot first, so that
// menu is always among the previous menus it shows.
// "Today" in the tests that depend on it is the day at the hut (Europe/Rome), like on the page.

/** YYYY-MM-DD of today + n days at the hut, as the Menus page counts them. */
const hutDayFromToday = (n: number): string => {
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Rome',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [year, month, day] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + n)).toISOString().slice(0, 10);
};

const LUNCH = '**Lunch**\n- Soup\n  - barley';
const OTHER = '**Other**\n- Cheese';
const REUSE = '**Reuse me**\n- One\n- Two';
const POLENTA = '**Polenta concia**\n- Zzvenison stew';
const CREME = '**Crème brûlée**\n- Zzchestnut';

/** Creates one-hour slots on a day, each starting at the given time. */
const createSlots = async (staff: APIRequestContext, date: string, ...starts: string[]) => {
  for (const start of starts) await createSlot(staff, date, start);
};

/** Sets (or, with null, removes) the menu of a slot, as the server stores it. */
const setMenu = async (staff: APIRequestContext, date: string, startTime: string, menu: string | null) => {
  const response = await staff.put(`${API}/slots/menu`, { data: { date, startTime, menu } });
  expect(response.ok(), `menu of ${date} ${startTime}`).toBeTruthy();
};

/** The menu stored for a slot (the availability answer carries the menu of any slot). */
const menuOf = async (staff: APIRequestContext, date: string, startTime: string): Promise<string | null> => {
  const response = await staff.get(`${API}/slots/availability?date=${date}&slot=${startTime}&partySize=1`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()).menu;
};

/** Opens the Menus page on a day (the page opens on today). */
const openMenus = async (page: Page, day: string) => {
  await page.goto('/staff/menus');
  await expect(page.getByRole('heading', { name: 'Menus', level: 1 })).toBeVisible();
  await page.getByLabel('Day', { exact: true }).fill(day);
};

const card = (page: Page, start: string, end: string) =>
  page.getByRole('listitem').filter({ hasText: `${start} - ${end}` });

const editor = (page: Page) => page.getByRole('textbox', { name: 'Menu text' });
const saveButton = (page: Page) => page.getByRole('button', { name: 'Save menu' });
const toast = (page: Page, title: string) => page.getByRole('status').filter({ hasText: title });
const tool = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.describe('Define menus - access', () => {
  test('a visitor who is not logged in is sent to sign in', async ({ page }) => {
    await page.goto('/staff/menus');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('a signed-in hiker cannot open the page', async ({ page, newHiker }) => {
    const hiker = await newHiker();
    await loginAs(page, hiker.email);
    await page.goto('/staff/menus');
    await expect(page).not.toHaveURL(/\/staff\/menus$/);
    await expect(page.getByRole('heading', { name: 'Menus', level: 1 })).toHaveCount(0);
  });

  for (const [who, email] of [
    ['an employee', EMPLOYEE],
    ['the warden', WARDEN],
  ] as const) {
    test(`${who} opens the page from the staff menu`, async ({ page }) => {
      await loginAs(page, email);
      await page.goto('/staff/reserve');
      await page.getByRole('navigation', { name: 'Staff' }).getByRole('link', { name: 'Menus' }).click();
      await expect(page).toHaveURL(/\/staff\/menus$/);
      await expect(page.getByRole('heading', { name: 'Menus', level: 1 })).toBeVisible();
    });
  }

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 390, height: 800 } });

    test('the staff menu is one button that opens the list of pages', async ({ page }) => {
      await loginAs(page, EMPLOYEE);
      await page.goto('/staff/menus');
      const nav = page.getByRole('navigation', { name: 'Staff' });

      // The button shows the current page and the list is closed
      await expect(nav.getByRole('button', { name: 'Menus' })).toBeVisible();
      await expect(nav.getByRole('link', { name: 'Manage slots' })).toBeHidden();

      await nav.getByRole('button', { name: 'Menus' }).click();
      await expect(nav.getByRole('link', { name: 'Manage slots' })).toBeVisible();
      await nav.getByRole('link', { name: 'Manage slots' }).click();

      await expect(page).toHaveURL(/\/staff\/slots$/);
      await expect(nav.getByRole('button', { name: 'Manage slots' })).toBeVisible();
      await expect(nav.getByRole('link', { name: 'Menus' })).toBeHidden();
    });
  });
});

test.describe('Define menus - the day', () => {
  test('the page opens on today and past days cannot be chosen', async ({ page }) => {
    await loginAs(page, EMPLOYEE);
    await page.goto('/staff/menus');
    const day = page.getByLabel('Day', { exact: true });
    const today = hutDayFromToday(0);

    await expect(day).toHaveValue(today);
    await expect(day).toHaveAttribute('min', today);
    await expect(page.getByText('Today', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Previous day' })).toBeDisabled();

    // A past day typed by hand is ignored
    await day.fill(hutDayFromToday(-3));
    await expect(day).toHaveValue(today);
  });

  test('the next day and the way back to today', async ({ page }) => {
    await loginAs(page, EMPLOYEE);
    await page.goto('/staff/menus');
    const day = page.getByLabel('Day', { exact: true });

    await page.getByRole('button', { name: 'Next day' }).click();
    await expect(day).toHaveValue(hutDayFromToday(1));
    await expect(page.getByText('Today', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Previous day' })).toBeEnabled();

    await page.getByRole('button', { name: 'Back to today' }).click();
    await expect(day).toHaveValue(hutDayFromToday(0));
    await expect(page.getByText('Today', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Back to today' })).toHaveCount(0);
  });

  test.describe('on a computer that is already on the next day at the hut', () => {
    // Kiritimati is UTC+14. At 12:00 UTC it is the next day there, while at the hut (Rome) it is still
    // the day of the test, at 13:00 or 14:00: the 12:00 slot has started and the 20:00 slot has not.
    test.use({ timezoneId: 'Pacific/Kiritimati' });

    test('the page follows the day of the hut and keeps its upcoming slots reachable', async ({ page, warden }) => {
      const date = dayFromToday(340);
      await createSlots(warden, date, '12:00', '20:00');
      await loginAs(page, EMPLOYEE);
      await page.clock.setFixedTime(new Date(`${date}T12:00:00Z`));
      await page.goto('/staff/menus');
      const day = page.getByLabel('Day', { exact: true });

      await expect(day).toHaveValue(date);
      await expect(day).toHaveAttribute('min', date);
      await expect(page.getByText('Today', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Previous day' })).toBeDisabled();
      await expect(card(page, '12:00', '13:00').getByText('Started', { exact: true })).toBeVisible();
      await expect(card(page, '20:00', '21:00').getByRole('button', { name: 'Add menu' })).toBeEnabled();
    });
  });

  test('a day without slots offers to create them on that day', async ({ page }) => {
    const date = dayFromToday(341);
    await loginAs(page, EMPLOYEE);
    await openMenus(page, date);

    await expect(page.getByText('There are no slots on this day')).toBeVisible();
    await page.getByRole('link', { name: 'Create slots' }).click();

    await expect(page).toHaveURL(new RegExp(`/staff/slots\\?date=${date}$`));
    await expect(page.getByLabel('Date', { exact: true })).toHaveValue(date);
  });

  test('a day with slots lists each slot with its menu status', async ({ page, warden }) => {
    const date = dayFromToday(342);
    await createSlots(warden, date, '12:00', '13:00', '14:00', '20:00');
    await setMenu(warden, date, '13:00', LUNCH);
    await loginAs(page, EMPLOYEE);
    await openMenus(page, date);

    await expect(page.getByRole('listitem').filter({ hasText: /\d\d:\d\d - \d\d:\d\d/ })).toHaveCount(4);
    await expect(card(page, '12:00', '13:00').getByText('No menu', { exact: true })).toBeVisible();
    await expect(card(page, '13:00', '14:00').getByText('Menu set', { exact: true })).toBeVisible();
    await expect(card(page, '13:00', '14:00').locator('strong')).toHaveText('Lunch');
  });
});

test.describe('Define menus - write and change', () => {
  test('an employee writes a menu with bold, italic, a list and a sub item', async ({ page, warden }) => {
    const date = dayFromToday(343);
    await createSlots(warden, date, '12:00', '13:00');
    await loginAs(page, EMPLOYEE);
    await openMenus(page, date);
    const slot = card(page, '12:00', '13:00');

    await slot.getByRole('button', { name: 'Add menu' }).click();
    await expect(saveButton(page)).toBeDisabled();

    await editor(page).click();
    await tool(page, 'Bold (Ctrl+B)').click();
    await page.keyboard.type('Dinner');
    await tool(page, 'Bold (Ctrl+B)').click();
    await page.keyboard.press('Enter');
    await tool(page, 'Bulleted list').click();
    await page.keyboard.type('Soup');
    await page.keyboard.press('Enter');
    await tool(page, 'Make a sub item').click();
    await page.keyboard.type('barley');
    await page.keyboard.press('Enter');
    await tool(page, 'Move out one level').click();
    await tool(page, 'Italic (Ctrl+I)').click();
    await page.keyboard.type('Cake');

    // What is typed is shown formatted, not as symbols
    await expect(editor(page)).not.toContainText('**');
    await expect(editor(page).locator('strong')).toHaveText('Dinner');
    await expect(editor(page).locator('li')).toHaveCount(3);
    await expect(saveButton(page)).toBeEnabled();
    await saveButton(page).click();

    await expect(toast(page, 'Menu saved')).toBeVisible();
    await expect(slot.getByText('Menu set', { exact: true })).toBeVisible();
    await expect(slot.locator('strong')).toHaveText('Dinner');
    await expect(slot.locator('em')).toHaveText('Cake');
    await expect(slot.locator('li')).toHaveCount(3);

    // The menu is stored as Markdown, only for this slot, and is still there after a reload
    const stored = await menuOf(warden, date, '12:00');
    expect(stored).toMatch(/^\*\*Dinner\*\*/);
    expect(stored).toContain('- Soup\n  - barley\n- *Cake*');
    expect(await menuOf(warden, date, '13:00')).toBeNull();
    await openMenus(page, date);
    await expect(slot.locator('strong')).toHaveText('Dinner');
  });

  test('the warden can write a menu too', async ({ page, warden }) => {
    const date = dayFromToday(344);
    await createSlots(warden, date, '14:00');
    await loginAs(page, WARDEN);
    await openMenus(page, date);
    const slot = card(page, '14:00', '15:00');

    await slot.getByRole('button', { name: 'Add menu' }).click();
    await editor(page).click();
    await page.keyboard.type('Tea and cake');
    await saveButton(page).click();

    await expect(toast(page, 'Menu saved')).toBeVisible();
    expect(await menuOf(warden, date, '14:00')).toBe('Tea and cake');
  });

  test('an existing menu opens formatted, and saving needs a change', async ({ page, warden }) => {
    const date = dayFromToday(345);
    await createSlots(warden, date, '12:00', '13:00');
    await setMenu(warden, date, '13:00', LUNCH);
    await setMenu(warden, date, '12:00', OTHER);
    await loginAs(page, EMPLOYEE);
    await openMenus(page, date);
    const slot = card(page, '13:00', '14:00');

    await slot.getByRole('button', { name: 'Edit menu' }).click();
    await expect(editor(page)).not.toContainText('**');
    await expect(editor(page).locator('strong')).toHaveText('Lunch');
    await expect(editor(page).locator('li')).toHaveCount(2);
    await expect(saveButton(page)).toBeDisabled();

    // A click after the last line puts the cursor at its end
    await editor(page).locator('li').last().click();
    await page.keyboard.type(' and rye');
    await expect(saveButton(page)).toBeEnabled();
    await saveButton(page).click();

    await expect(toast(page, 'Menu saved')).toBeVisible();
    await expect(slot).toContainText('barley and rye');
    expect(await menuOf(warden, date, '13:00')).toContain('barley and rye');
    expect(await menuOf(warden, date, '12:00')).toBe(OTHER);
  });

  test('changing a menu that two slots share changes only that slot', async ({ page, warden }) => {
    const date = dayFromToday(346);
    await createSlots(warden, date, '12:00', '13:00');
    await setMenu(warden, date, '12:00', LUNCH);
    await setMenu(warden, date, '13:00', LUNCH);
    await loginAs(page, EMPLOYEE);
    await openMenus(page, date);

    await card(page, '13:00', '14:00').getByRole('button', { name: 'Edit menu' }).click();
    await expect(page.getByText(/Other slots that use the same menu are not changed/)).toBeVisible();
    await editor(page).locator('li').last().click();
    await page.keyboard.type(' (changed)');
    await saveButton(page).click();

    await expect(toast(page, 'Menu saved')).toBeVisible();
    await expect(card(page, '13:00', '14:00')).toContainText('(changed)');
    await expect(card(page, '12:00', '13:00')).not.toContainText('(changed)');
    expect(await menuOf(warden, date, '13:00')).toContain('(changed)');
    expect(await menuOf(warden, date, '12:00')).toBe(LUNCH);
  });

  test('Cancel closes the editor and saves nothing', async ({ page, warden }) => {
    const date = dayFromToday(347);
    await createSlots(warden, date, '14:00');
    await loginAs(page, EMPLOYEE);
    await openMenus(page, date);
    const slot = card(page, '14:00', '15:00');

    await slot.getByRole('button', { name: 'Add menu' }).click();
    await editor(page).click();
    await page.keyboard.type('A draft');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();

    await expect(editor(page)).toHaveCount(0);
    await expect(slot.getByText('No menu', { exact: true })).toBeVisible();
    expect(await menuOf(warden, date, '14:00')).toBeNull();
  });

  test('a save that ends after the day was changed does not touch or close the editor of the new day', async ({
    page,
    warden,
  }) => {
    // The same time (12:00) exists on two days. The save of the first day is held back while the user
    // moves to the second day and opens its editor; when the answer comes, that editor must stay as it is.
    const firstDay = dayFromToday(348);
    const secondDay = dayFromToday(349);
    await createSlots(warden, firstDay, '12:00');
    await createSlots(warden, secondDay, '12:00');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/v1/slots/menu', async (route) => {
      if (route.request().method() === 'PUT') await gate;
      await route.continue();
    });
    await loginAs(page, EMPLOYEE);
    await openMenus(page, firstDay);

    await card(page, '12:00', '13:00').getByRole('button', { name: 'Add menu' }).click();
    await editor(page).click();
    await page.keyboard.type('First day menu');
    await saveButton(page).click();

    await page.getByLabel('Day', { exact: true }).fill(secondDay);
    const second = card(page, '12:00', '13:00');
    await second.getByRole('button', { name: 'Add menu' }).click();
    await editor(page).click();
    await page.keyboard.type('Second day draft');

    release();
    await expect(toast(page, 'Menu saved')).toBeVisible();

    // The editor of the second day is still open with its text, and its slot has no menu
    await expect(editor(page)).toContainText('Second day draft');
    await expect(second.getByText('No menu', { exact: true })).toBeVisible();
    expect(await menuOf(warden, firstDay, '12:00')).toBe('First day menu');
    expect(await menuOf(warden, secondDay, '12:00')).toBeNull();
  });

  test('only one slot can be edited at a time', async ({ page, warden }) => {
    const date = dayFromToday(350);
    await createSlots(warden, date, '12:00', '13:00', '14:00');
    await setMenu(warden, date, '13:00', LUNCH);
    await loginAs(page, EMPLOYEE);
    await openMenus(page, date);

    await card(page, '12:00', '13:00').getByRole('button', { name: 'Add menu' }).click();

    await expect(card(page, '13:00', '14:00').getByRole('button', { name: 'Edit menu' })).toBeDisabled();
    await expect(card(page, '14:00', '15:00').getByRole('button', { name: 'Add menu' })).toBeDisabled();
  });
});

test.describe('Define menus - reuse a previous menu', () => {
  test('a reused menu is a draft: the slot it came from does not change', async ({ page, warden }) => {
    // The menu to copy is on the furthest day of the suite, so the page lists it first
    const sourceDay = dayFromToday(401);
    const date = dayFromToday(351);
    await createSlots(warden, sourceDay, '12:00');
    await setMenu(warden, sourceDay, '12:00', REUSE);
    await createSlots(warden, date, '14:00');
    await loginAs(page, EMPLOYEE);
    await openMenus(page, date);
    const slot = card(page, '14:00', '15:00');

    await slot.getByRole('button', { name: 'Add menu' }).click();
    await page.getByRole('button', { name: 'Reuse a previous menu' }).click();
    await page
      .getByRole('list', { name: 'Previous menus' })
      .getByRole('listitem')
      .filter({ hasText: 'Reuse me' })
      .first()
      .getByRole('button', { name: 'Use this menu' })
      .click();

    // The text is copied into the editor, formatted, and can still be changed
    await expect(editor(page).locator('strong')).toHaveText('Reuse me');
    await expect(editor(page).locator('li')).toHaveCount(2);
    await editor(page).locator('li').last().click();
    await page.keyboard.type(' and Three');
    await saveButton(page).click();

    await expect(toast(page, 'Menu saved')).toBeVisible();
    const copy = await menuOf(warden, date, '14:00');
    expect(copy).toContain('Reuse me');
    expect(copy).toContain('Two and Three');
    expect(await menuOf(warden, sourceDay, '12:00')).toBe(REUSE);
    await openMenus(page, sourceDay);
    await expect(card(page, '12:00', '13:00')).not.toContainText('Three');
  });

  test('the employee searches the previous menus by any word, without accents or Markdown signs', async ({ page, warden }) => {
    // Two menus on the furthest day, so the page lists them among the previous menus
    const sourceDay = dayFromToday(401);
    const date = dayFromToday(355);
    await createSlots(warden, sourceDay, '16:00', '17:00');
    await setMenu(warden, sourceDay, '16:00', POLENTA);
    await setMenu(warden, sourceDay, '17:00', CREME);
    await createSlots(warden, date, '14:00');
    await loginAs(page, EMPLOYEE);
    await openMenus(page, date);
    await card(page, '14:00', '15:00').getByRole('button', { name: 'Add menu' }).click();
    await page.getByRole('button', { name: 'Reuse a previous menu' }).click();

    const search = page.getByRole('searchbox', { name: 'Search the previous menus' });
    const list = page.getByRole('list', { name: 'Previous menus' });
    const found = (text: string) => list.getByRole('listitem').filter({ hasText: text });
    await expect(found('Polenta concia')).toBeVisible();
    await expect(found('Crème brûlée')).toBeVisible();

    // A word of the menu finds it, whatever the case and the accents, and the other menu is hidden
    await search.fill('CREME');
    await expect(found('Crème brûlée')).toBeVisible();
    await expect(found('Polenta concia')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: /^1 of \d+ menus$/ })).toBeVisible();

    // Every word must be in the menu, in any order, also words inside a list item
    await search.fill('zzvenison polenta');
    await expect(found('Polenta concia')).toBeVisible();
    await expect(found('Crème brûlée')).toHaveCount(0);
    await search.fill('zz');
    await expect(found('Polenta concia')).toBeVisible();
    await expect(found('Crème brûlée')).toBeVisible();

    // Nothing found says so, and clearing the search brings the menus back
    await search.fill('zzvenison brûlée');
    await expect(page.getByText('No menu matches your search.')).toBeVisible();
    await expect(list).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear the search' }).click();
    await expect(search).toHaveValue('');
    await expect(found('Polenta concia')).toBeVisible();

    // A found menu is used like any other: it is copied into the editor
    await search.fill('chestnut');
    await found('Crème brûlée').getByRole('button', { name: 'Use this menu' }).click();
    await expect(editor(page).locator('strong')).toHaveText('Crème brûlée');
  });
});

test.describe('Define menus - remove', () => {
  test('Keep menu changes nothing, Yes, remove menu removes only that slot menu', async ({ page, warden }) => {
    const date = dayFromToday(352);
    await createSlots(warden, date, '12:00', '13:00');
    await setMenu(warden, date, '12:00', LUNCH);
    await setMenu(warden, date, '13:00', OTHER);
    await loginAs(page, EMPLOYEE);
    await openMenus(page, date);
    const slot = card(page, '12:00', '13:00');
    const question = page.getByRole('alertdialog', { name: 'Remove this menu' });

    await slot.getByRole('button', { name: 'Remove menu' }).click();
    await expect(question).toBeVisible();
    await question.getByRole('button', { name: 'Keep menu' }).click();
    await expect(question).toHaveCount(0);
    await expect(slot.getByText('Menu set', { exact: true })).toBeVisible();
    expect(await menuOf(warden, date, '12:00')).toBe(LUNCH);

    await slot.getByRole('button', { name: 'Remove menu' }).click();
    await question.getByRole('button', { name: 'Yes, remove menu' }).click();

    await expect(toast(page, 'Menu removed')).toBeVisible();
    await expect(slot.getByText('No menu', { exact: true })).toBeVisible();
    await expect(slot.getByRole('button', { name: 'Add menu' })).toBeVisible();
    expect(await menuOf(warden, date, '12:00')).toBeNull();
    expect(await menuOf(warden, date, '13:00')).toBe(OTHER);
  });
});

test.describe('Define menus - a slot that has started', () => {
  // The page uses the hut time. 14:30 UTC is 15:30 or 16:30 in the hut: the 12:00, 13:00 and 14:00 slots
  // have started, the 20:00 slot has not. The clock is fixed in the browser only (the server keeps the real
  // one: it does not refuse the change, only the page does).
  test('its menu is shown but can no longer be changed or removed', async ({ page, warden }) => {
    const date = dayFromToday(353);
    await createSlots(warden, date, '12:00', '13:00', '14:00', '20:00');
    await setMenu(warden, date, '12:00', LUNCH);
    await setMenu(warden, date, '14:00', OTHER);
    await loginAs(page, EMPLOYEE);
    await page.clock.setFixedTime(new Date(`${date}T14:30:00Z`));
    await page.goto('/staff/menus');
    await expect(page.getByLabel('Day', { exact: true })).toHaveValue(date);

    const started = card(page, '12:00', '13:00');
    await expect(started.getByText('Started', { exact: true })).toBeVisible();
    await expect(started.locator('strong')).toHaveText('Lunch');
    await expect(started.getByText(/can no longer be changed or removed/)).toBeVisible();
    await expect(started.getByRole('button')).toHaveCount(0);

    await expect(card(page, '13:00', '14:00').getByText('Started', { exact: true })).toBeVisible();
    await expect(card(page, '13:00', '14:00').getByText('This slot had no menu.')).toBeVisible();
    await expect(card(page, '13:00', '14:00').getByRole('button')).toHaveCount(0);
    await expect(card(page, '14:00', '15:00').getByRole('button')).toHaveCount(0);

    // A slot that has not started yet can still be edited
    const later = card(page, '20:00', '21:00');
    await expect(later.getByText('No menu', { exact: true })).toBeVisible();
    await expect(later.getByRole('button', { name: 'Add menu' })).toBeEnabled();

    expect(await menuOf(warden, date, '12:00')).toBe(LUNCH);
    expect(await menuOf(warden, date, '14:00')).toBe(OTHER);
  });

  test('a slot that has not started yet is edited as usual on the same day', async ({ page, warden }) => {
    const date = dayFromToday(354);
    await createSlots(warden, date, '20:00');
    await loginAs(page, EMPLOYEE);
    await page.clock.setFixedTime(new Date(`${date}T14:30:00Z`));
    await page.goto('/staff/menus');
    const later = card(page, '20:00', '21:00');

    await later.getByRole('button', { name: 'Add menu' }).click();
    await editor(page).click();
    await page.keyboard.type('Late dinner');
    await saveButton(page).click();

    await expect(toast(page, 'Menu saved')).toBeVisible();
    expect(await menuOf(warden, date, '20:00')).toBe('Late dinner');
  });
});