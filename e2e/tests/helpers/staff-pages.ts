import type { Locator, Page } from '@playwright/test';
import { expect, loginAs, type Hiker } from '../helpers';

// Shared by the specs of the staff pages (monitor occupancy, view active hikes).

/** The value shown under a label in a card: the <dd> that follows the <dt> with that exact text. */
export const figure = (card: Locator, label: string) =>
  card.locator('dt', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]');

/**
 * Checks that only staff can open a staff page, as the UI does it: a visitor is sent to sign in; a hiker
 * has no link to the page nor to the staff workspace, and is sent back to the home page when typing its address.
 * @param path The address of the page, e.g. "/staff/hikes".
 * @param title The name of the page: its menu link and its level-1 heading.
 */
export const expectOnlyStaffCanOpen = async (
  page: Page,
  newHiker: () => Promise<Hiker>,
  { path, title }: { path: string; title: string },
) => {
  // A visitor who is not logged in
  await page.goto(path);
  await expect(page).toHaveURL(/\/login$/);

  // A hiker has no link to the page
  const hiker = await newHiker();
  await loginAs(page, hiker.email);
  await page.goto('/');
  await expect(page.getByRole('banner').getByRole('button', { name: 'Account menu' })).toBeVisible();
  await expect(page.getByRole('link', { name: title })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Staff workspace' })).toHaveCount(0);

  // ...and is sent back to the home page when typing its address
  await page.goto(path);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toHaveCount(0);
};
