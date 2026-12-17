import { API, EMPLOYEE, WARDEN, expect, loginAs, shownMoment, test, waitForEmail } from './helpers';
import { insertIntoBackendDb } from './helpers/backend-db';

// User story MH-24 - Identify overdue hikers.
// A hiker who has not confirmed the return 2 hours after the expected time is missing: the staff are alerted with a
// pop-up on their pages and the warden by email, again every hour until 6 hours.
// Clarification: when the hiker then confirms the return, the alerts stop, the hike leaves the active hikes, the
// warden gets a "hiker returned" email and the staff a pop-up saying that the emergency is solved.
//
// Data: the hiker registers through the API, but no endpoint can register a hike that is already late, so the
// test writes it in the backend's database: due back 2 hours and 5 minutes ago. Until the test confirms the return,
// every staff page of every spec shows its pop-up, so a single test resolves it right away.
// The alerts come from a check that the backend runs every minute, and the pages ask for them every 30 seconds:
// each pop-up takes up to a minute and a half to show.
// The warden's address is shared by every run, and Mailpit keeps the emails of earlier runs: the emails are
// recognised by the times of this run that they contain.

const HIKER = 'Giorgio Neri';
const DESTINATION = 'Monte Viso';

// From the backend check (every minute) to the next request of the page (every 30 seconds), with a margin
const NEXT_ALERT = 120_000;

type Hike = { id: number; expectedReturnAt: string; completedAt: string | null };

/** A time as the emails write it, at the hut: "2026-12-14 09:55". */
const emailTime = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome',
});

test.describe('Identify overdue hikers', () => {
  test.use({ keepHikeAlerts: true });

  test('an employee is alerted that a hiker is missing and the warden is emailed; once the hiker is back, both are told the emergency is solved', async ({ page, newHiker }) => {
    // Why: 2 hours after the expected return the staff must start the safety procedure, and stop it when the hiker is back.
    test.setTimeout(4 * 60_000);

    // Arrange: a hike that left 8 hours ago and was due back 2 hours and 5 minutes ago
    const giorgio = await newHiker(HIKER);
    const hikeId = insertIntoBackendDb(
      `INSERT INTO hike (hiker_id, destination, route, planned_departure_at, expected_return_at)
       SELECT id, ?, 'normal route from the Quintino Sella hut',
              strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-8 hours'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-125 minutes')
       FROM account WHERE email = ?`,
      DESTINATION,
      giorgio.email,
    );
    const hikes = await giorgio.api.get(`${API}/hikes`);
    expect(hikes.ok()).toBeTruthy();
    const hike = ((await hikes.json()) as Hike[]).find((h) => h.id === hikeId)!;
    await loginAs(page, EMPLOYEE);

    // Act: the employee is working on any staff page
    await page.goto('/staff/occupancy');

    // Assert: the pop-up says who is missing, where, since when; the tab title counts the missing hikers
    const missing = page.getByRole('alert').filter({ hasText: `Hiker not back: ${HIKER}` });
    await expect(missing).toContainText(`${DESTINATION}. Expected back ${await shownMoment(page, hike.expectedReturnAt)}.`, {
      timeout: NEXT_ALERT,
    });
    await expect(missing).toContainText('Overdue by at least 2 hours.');
    await expect(page).toHaveTitle(/^\(1\) /);

    // Assert: the warden's email, with how to reach the hiker
    const alertEmail = await waitForEmail(
      page.request, WARDEN, `Missing hiker alert · Hike #${hike.id}`, `Expected return: ${emailTime.format(new Date(hike.expectedReturnAt))}`,
    );
    expect(alertEmail.Text).toContain(`${HIKER} has not confirmed their return from ${DESTINATION}.`);
    expect(alertEmail.Text).toContain('Overdue by at least 2 hours');
    // The mobile number every hiker registered by the tests has (newHiker), and no emergency contact
    expect(alertEmail.Text).toContain('Mobile: +39 333 000 0000');
    expect(alertEmail.Text).toContain('Emergency contact: not provided');

    // Act: from the pop-up to the hikes out
    await missing.getByRole('link', { name: 'See the active hikes' }).click();

    // Assert: the hike is listed as overdue, and the pop-up stays while the employee moves between staff pages
    await expect(page).toHaveURL(/\/staff\/hikes$/);
    const card = page.getByRole('listitem', { name: `Hike of ${HIKER}` });
    await expect(card.getByText(/^Overdue by /)).toBeVisible();
    await expect(missing).toBeVisible();

    // Act: the hiker confirms the return
    const response = await giorgio.api.post(`${API}/hikes/${hike.id}/completion`, { data: { action: 'confirm_return' } });
    expect(response.status()).toBe(200);
    const { completedAt } = (await response.json()) as Hike;

    // Assert: the staff are told the emergency is solved; the alert, the count in the title and the hike are gone
    const back = page.getByRole('status').filter({ hasText: `Hiker back safely: ${HIKER}` });
    await expect(back).toContainText(`${HIKER} confirmed the return from ${DESTINATION}. The emergency is solved.`, {
      timeout: NEXT_ALERT,
    });
    await expect(missing).toHaveCount(0);
    await expect(page).not.toHaveTitle(/^\(\d+\) /);
    await expect(card).toHaveCount(0, { timeout: NEXT_ALERT });

    // Assert: the warden's email
    const returnedEmail = await waitForEmail(
      page.request, WARDEN, `Hiker returned · Hike #${hike.id}`, `Returned at: ${emailTime.format(new Date(completedAt!))}`,
    );
    expect(returnedEmail.Text).toContain(`${HIKER} has confirmed their safe return from ${DESTINATION}.`);

    // Act + Assert: the employee closes the message
    await back.getByRole('button', { name: `Close the message about ${HIKER}` }).click();
    await expect(back).toHaveCount(0);
  });
});
