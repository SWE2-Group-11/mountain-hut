import { randomUUID } from 'node:crypto';
import { test as base, expect, type APIRequestContext, type Locator, type Page } from '@playwright/test';

// Shared by every spec. The backend runs on one database for the whole run (see
// playwright.config.ts), and with fullyParallel every test may run at the same time as any other,
// also those of its own spec. To stay independent:
// - every spec works on its own days (today + an offset that no other spec uses, listed below);
// - inside them, every test creates its own slots, on a day or at start times no other test of the
//   spec uses, and reads or checks only those;
// - bookings and emails belong to hikers registered just for the test.
//
//  +5 book-table
//  +10..+19 define-slot-capacity
//  +30, +31 check-availability
//  +40 party-requirements
//  +50 booking-confirmation-email
//  +60 reserve-for-hiker
//  +70 register-hike
//  +80 auto-booking-after-login
//  +90 view-meal-details
//  +100 first-login
//  +120 cancel-booking
//  +140, +141 change-booking
//  +148..+328 (weeks +22..+46, Monday to Sunday) repeat-weekly-schedule
//  +340..+354 define-menu
//  +360..+362 monitor-occupancy
//  +370 confirm-arrival
//  +380 change-reservation
//  +390 cancel-reservation
//  +392 join-waiting-list
//  +400 define-slot-capacity: the furthest day, so its slot is first among the previous setups
//  +401 define-menu: the furthest day with a menu, so it is first among the previous menus
//  +410 receive-updates
//  +411 edit-party-members
//
// identify-overdue-hikers uses no day: it writes a missing hike in the backend's database (helpers/backend-db.ts).
// Until it confirms that hike, every staff page also shows the alert pop-up (role "alert", top right), then for
// a while the pop-up of the return (role "status"). The `page` fixture closes them whenever they get in the way
// (see `keepHikeAlerts`); on a staff page, still look for the page's own alerts inside its main content.
//
// Tomorrow and the day after hold the seeded slots (backend/src/tests/fixtures/seed.sql): read them,
// never book them or add slots to them.

export { expect };

export const API = 'http://localhost:3000/api/v1';
const MAILPIT_API = 'http://localhost:8025/api/v1';
export const PASSWORD = 'password';
export const EMPLOYEE = 'employee@mountainhut.test';
export const WARDEN = 'warden@mountainhut.test';

/** The tables of the seeded slots: 16 seats. */
export const SEEDED_TABLES = [
  { tableNumber: 1, seats: 4 },
  { tableNumber: 2, seats: 4 },
  { tableNumber: 3, seats: 6 },
  { tableNumber: 4, seats: 2 },
];

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export type Table = { tableNumber: number; seats: number };
export type Requirement = { hasAllergies: boolean; details: string };
export type Seating = { table_number: number; assigned_seats: number };
export type Booking = {
  id: number;
  date: string;
  slot: string;
  partySize: number;
  seatings: Seating[];
  requirements: Requirement[];
};
export type Hiker = { email: string; fullname: string; password: string; api: APIRequestContext };
export type Email = { Subject: string; From: { Address: string }; Text: string; HTML: string };

type Options = {
  /**
   * Leaves the pop-ups of the missing hikers on the staff pages. Off by default: the page closes them
   * whenever they would cover what the test acts on or checks. For the tests about those pop-ups.
   */
  keepHikeAlerts: boolean;
};

type Fixtures = {
  /** Opens an API session of its own (no browser), logged in as `email` when given; closed after the test. */
  newApi: (email?: string, password?: string) => Promise<APIRequestContext>;
  /** An API session of the warden, to prepare slots. */
  warden: APIRequestContext;
  /** Registers a hiker with a unique email and returns them with their logged-in API session. */
  newHiker: (fullname?: string) => Promise<Hiker>;
};

export const test = base.extend<Fixtures & Options>({
  keepHikeAlerts: [false, { option: true }],
  page: async ({ page, keepHikeAlerts }, use) => {
    if (!keepHikeAlerts) {
      const popup = page
        .getByRole('alert').filter({ hasText: /^Hiker not back: / })
        .or(page.getByRole('status').filter({ hasText: /^Hiker back safely: / }));
      // "Close all" comes before the pop-ups, and is offered when more than one is open
      const close = page
        .getByRole('button', { name: 'Close all', exact: true })
        .or(page.getByRole('button', { name: /^Close the (alert for|message about) / }))
        .first();
      await page.addLocatorHandler(popup.first(), async () => {
        // The pop-up may be gone meanwhile, when the test has just left the staff pages. If it is still
        // there, Playwright waits for it to be hidden after the handler, and fails the test if it is not.
        await close.click({ timeout: 2_000 }).catch(() => {});
      });
    }
    await use(page);
  },
  newApi: async ({ playwright }, use) => {
    const opened: APIRequestContext[] = [];
    await use(async (email, password = PASSWORD) => {
      const api = await playwright.request.newContext();
      opened.push(api);
      if (email) await apiLogin(api, email, password);
      return api;
    });
    await Promise.all(opened.map((api) => api.dispose()));
  },
  warden: async ({ newApi }, use) => {
    await use(await newApi(WARDEN));
  },
  newHiker: async ({ newApi }, use) => {
    await use(async (fullname = 'Test Hiker') => {
      const email = uniqueEmail();
      const api = await newApi();
      const created = await api.post(`${API}/accounts`, {
        data: { fullname, mobile_number: '+39 333 000 0000', email, password: PASSWORD },
      });
      expect(created.status(), `register ${email}`).toBe(201);
      await apiLogin(api, email);
      return { email, fullname, password: PASSWORD, api };
    });
  },
});

/** An email address no other test uses. */
export const uniqueEmail = (label = 'hiker') => `${label}-${randomUUID()}@mountainhut.test`;

/** Logs an API session in; returns the session (email, role, must_change_password). */
export const apiLogin = async (api: APIRequestContext, email: string, password = PASSWORD) => {
  const response = await api.post(`${API}/session`, { data: { email, password } });
  expect(response.ok(), `login as ${email}`).toBeTruthy();
  return response.json();
};

/**
 * Logs the browser in through the API: the session cookie lands in the page's context. For the
 * tests where login is not what is tested; open a page afterwards.
 */
export const loginAs = async (page: Page, email: string, password = PASSWORD) => {
  await apiLogin(page.context().request, email, password);
};

/** Fills and sends the login form already on the page, like a user. */
export const submitLoginForm = async (page: Page, email: string, password = PASSWORD) => {
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
};

/** YYYY-MM-DD of today + n days, in the local time zone (as the pages use it). */
export const dayFromToday = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
};

/** "MH-000042" from the booking id, as the pages and the emails show it. */
export const referenceOf = (id: number) => `MH-${String(id).padStart(6, '0')}`;

/** The booking id in a "Booking #42 confirmed" receipt. */
export const bookingIdOf = async (receipt: Locator) => Number((await receipt.textContent())!.match(/#(\d+)/)![1]);

/** The date as the emails write it: "Sun 7 Feb 2027". */
export const emailDate = (date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  const parts = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  }).formatToParts(new Date(Date.UTC(year, month - 1, day)));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${part('weekday')} ${part('day')} ${part('month')} ${part('year')}`;
};

/** Creates a slot through the API (the session must be staff); one hour long unless `end` is given. */
export const createSlot = async (
  api: APIRequestContext,
  date: string,
  start: string,
  { end, tables = SEEDED_TABLES }: { end?: string; tables?: Table[] } = {},
) => {
  const [hours, minutes] = start.split(':');
  const endTime = end ?? `${String(Number(hours) + 1).padStart(2, '0')}:${minutes}`;
  const response = await api.post(`${API}/slots`, { data: { date, startTime: start, endTime, tables } });
  expect(response.status(), `slot ${date} ${start}`).toBe(201);
};

/** Books a slot through the API for the logged-in hiker. */
export const book = async (
  api: APIRequestContext,
  date: string,
  slot: string,
  partySize: number,
  requirements?: Requirement[],
): Promise<Booking> => {
  const response = await api.post(`${API}/reservations`, { data: { date, slot, partySize, requirements } });
  expect(response.status(), `book ${date} ${slot} for ${partySize}`).toBe(201);
  return response.json();
};

/** The bookings of the logged-in hiker, as the server has them now. */
export const bookingsOf = async (api: APIRequestContext): Promise<Booking[]> => {
  const response = await api.get(`${API}/reservations`);
  expect(response.ok()).toBeTruthy();
  return response.json();
};

/** Free seats of a slot as everyone sees them; 0 when the public list hides it (full). */
export const freeSeats = async (api: APIRequestContext, date: string, start: string): Promise<number> => {
  const response = await api.get(`${API}/slots`, { params: { date } });
  expect(response.ok()).toBeTruthy();
  const slots = (await response.json()) as { start_time: string; available_seats: number }[];
  return slots.find((s) => s.start_time === start)?.available_seats ?? 0;
};

/**
 * Waits for the email with this subject sent to `to`, and returns it (text body with LF line
 * endings). Every test sends to addresses of its own, so the address finds its emails. An address that
 * every run shares, like the warden's, also has the emails of the earlier runs (Mailpit keeps them):
 * `containing` then picks the email whose text has it, e.g. a time of this run.
 */
export const waitForEmail = async (
  api: APIRequestContext,
  to: string,
  subject: string,
  containing?: string,
): Promise<Email> => {
  let email: Email | undefined;
  await expect
    .poll(async () => {
      const response = await api.get(`${MAILPIT_API}/search`, { params: { query: `to:"${to}"`, limit: 50 } });
      const { messages } = (await response.json()) as { messages: { ID: string; Subject: string }[] };
      for (const { ID } of messages.filter((m) => m.Subject === subject)) {
        const message = (await (await api.get(`${MAILPIT_API}/message/${ID}`)).json()) as Email;
        // SMTP delivers the text body with CRLF line endings
        const text = message.Text.replace(/\r\n/g, '\n');
        if (containing === undefined || text.includes(containing)) {
          email = { ...message, Text: text };
          return true;
        }
      }
      return false;
    }, { message: `email "${subject}" to ${to}${containing ? ` with "${containing}"` : ''}`, timeout: 10_000 })
    .toBe(true);
  return email!;
};

/**
 * A UTC time as the hike pages show it: "Thursday 3 December 2026 at 14:05". Formatted inside the browser,
 * with the page's options, so it is in the browser's time zone whatever the machine running the tests.
 */
export const shownMoment = (page: Page, time: string) =>
  page.evaluate((t) => {
    const d = new Date(t);
    const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
    return `${day.format(d).replace(',', '')} at ${hour.format(d)}`;
  }, time);

/** Picks a day in a calendar (booking form or change form), moving month by month from the one shown. */
export const pickDate = async (scope: Page | Locator, date: string) => {
  const [year, month, day] = date.split('-').map(Number);
  const target = year * 12 + month - 1;
  const shownMonth = scope.getByText(new RegExp(`^(${MONTHS.join('|')}) \\d{4}$`));
  for (let i = 0; i < 24; i++) {
    const text = (await shownMonth.textContent()) ?? '';
    const [name, shownYear] = text.split(' ');
    const shown = Number(shownYear) * 12 + MONTHS.indexOf(name);
    if (shown === target) break;
    await scope.getByRole('button', { name: shown < target ? 'Next month' : 'Previous month' }).click();
    await expect(shownMonth).not.toHaveText(text);
  }
  await scope.getByRole('button', { name: String(day), exact: true }).click();
};

/** The button of a start time in the booking or change form. */
export const timeButton = (scope: Page | Locator, start: string) =>
  scope.getByRole('button', { name: new RegExp(`^${start}`) });

/**
 * Presses - or + until the party counter shows n. The booking and change forms write "3 People"
 * (their summary also says "3 people"), the availability check writes "3 people".
 */
export const setPartySize = async (scope: Page | Locator, n: number, { lowercase = false } = {}) => {
  const [one, many] = lowercase ? ['person', 'people'] : ['Person', 'People'];
  const counter = scope.getByText(new RegExp(`^\\d+ (${one}|${many})$`));
  let current = Number.parseInt((await counter.textContent()) ?? '', 10);
  while (current !== n) {
    const step = current < n ? 1 : -1;
    await scope.getByRole('button', { name: step > 0 ? 'Increase party size' : 'Decrease party size' }).click();
    current += step;
    await expect(counter).toHaveText(`${current} ${current === 1 ? one : many}`);
  }
};