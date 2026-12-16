import type { APIRequestContext, Page } from '@playwright/test';
import { API, EMPLOYEE, createSlot, dayFromToday, expect, submitLoginForm, test, uniqueEmail, waitForEmail } from './helpers';

// MH-171 - First login after employee registration (backend MH-172, UI MH-173).
// Requirement (MH-07 clarification): an account created by staff gets a random password that is told to
// the hiker; the hiker must change it at the next login and can always recover it by email (links last 24 hours).
// Every test creates its own hiker (unique email) through a staff booking in "registered" mode, on a slot of
// its own on day +100 (one start time per test) created by the warden. Login is what this spec tests, so it
// goes through the login form.

const DAY = dayFromToday(100);
const NEW_PASSWORD = 'my own secret 42';

type StaffHiker = { email: string; initialPassword: string };

const expectOnChangePasswordPage = async (page: Page) => {
  await expect(page).toHaveURL(/\/change-password$/);
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
};

const fillChangePassword = async (page: Page, current: string, next: string, repeat = next) => {
  await page.locator('#current-password').fill(current);
  await page.locator('#new-password').fill(next);
  await page.locator('#confirm-password').fill(repeat);
  await page.getByRole('button', { name: 'Save and continue' }).click();
};

const fillResetPassword = async (page: Page, password: string) => {
  await page.locator('#reset-new-password').fill(password);
  await page.locator('#reset-confirm-password').fill(password);
  await page.getByRole('button', { name: 'Save new password' }).click();
};

const signIn = async (page: Page, email: string, password: string) => {
  await page.goto('/login');
  await submitLoginForm(page, email, password);
};

test.describe('First login after employee registration (MH-171)', () => {
  /** The warden opens a slot at `start` on day +100 and the employee books it creating the hiker account. */
  const createHikerByStaff = async (
    warden: APIRequestContext,
    employee: APIRequestContext,
    start: string,
  ): Promise<StaffHiker> => {
    await createSlot(warden, DAY, start);
    const email = uniqueEmail();
    const response = await employee.post(`${API}/reservations`, {
      data: {
        date: DAY,
        slot: start,
        partySize: 1,
        hiker: { mode: 'registered', fullname: 'Anna First', mobile_number: '+39 333 111 2222', email },
      },
    });
    expect(response.status(), `staff booking for ${email}`).toBe(201);
    const { initialPassword } = (await response.json()) as { initialPassword: string };
    expect(initialPassword, 'initial password in the staff booking').toBeTruthy();
    return { email, initialPassword };
  };

  test('the new hiker must change the password before using other pages, and mistakes are explained', async ({
    page, warden, newApi,
  }) => {
    const hiker = await createHikerByStaff(warden, await newApi(EMPLOYEE), '13:00');

    await signIn(page, hiker.email, hiker.initialPassword);
    await expectOnChangePasswordPage(page);
    for (const path of ['/book-table', '/my-bookings']) {
      await page.goto(path);
      await expectOnChangePasswordPage(page);
    }
    await page.reload();
    await expectOnChangePasswordPage(page);

    await fillChangePassword(page, 'not the one I was told', NEW_PASSWORD);
    await expect(page.locator('#current-password-error')).toHaveText('This is not the password you were given.');
    await expectOnChangePasswordPage(page);

    await fillChangePassword(page, hiker.initialPassword, '1234567');
    await expect(page.locator('#new-password-error')).toHaveText('Use at least 8 characters.');
    await expectOnChangePasswordPage(page);
  });

  test('after the change the hiker lands on the booking page and the initial password stops working', async ({
    page, warden, newApi,
  }) => {
    const hiker = await createHikerByStaff(warden, await newApi(EMPLOYEE), '14:00');
    await signIn(page, hiker.email, hiker.initialPassword);
    await expectOnChangePasswordPage(page);

    await fillChangePassword(page, hiker.initialPassword, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/book-table$/);

    expect((await page.request.delete(`${API}/session/current`)).status()).toBe(204);
    await signIn(page, hiker.email, hiker.initialPassword);
    await expect(page.getByRole('alert')).toContainText('Incorrect email or password.');
    await signIn(page, hiker.email, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/book-table$/);
  });

  test('a hiker who forgot the password gets an email whose link sets a new one, once', async ({
    page, warden, newApi,
  }) => {
    // PO: in any case the hiker can recover the password via email; api.json: the link works only once
    const hiker = await createHikerByStaff(warden, await newApi(EMPLOYEE), '16:00');

    await page.goto('/login');
    const origin = new URL(page.url()).origin;
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await page.locator('#forgot-email').fill(hiker.email);
    await page.getByRole('button', { name: 'Send the link' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await expect(page.getByRole('status')).toContainText('The link works for 24 hours.');

    const email = await waitForEmail(page.request, hiker.email, 'Reset your Mountain Hut password');
    expect(email.Text).toMatch(/24 hours/);
    const link = /https?:\/\/\S+\/reset-password\?token=[A-Za-z0-9_-]+/.exec(email.Text)?.[0];
    expect(link, 'reset link in the email').toBeDefined();
    expect(link!.startsWith(`${origin}/reset-password?token=`)).toBe(true);

    await page.goto(link!);
    await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
    await fillResetPassword(page, NEW_PASSWORD);
    await expect(page.getByRole('heading', { name: 'Password changed' })).toBeVisible();

    // The reset also replaces the initial password: no forced change any more
    await page.getByRole('link', { name: 'Sign in' }).click();
    await submitLoginForm(page, hiker.email, NEW_PASSWORD);
    await expect(page).toHaveURL(/\/book-table$/);

    await page.goto(link!);
    await fillResetPassword(page, 'yet another secret 44');
    await expect(page.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
  });
});
