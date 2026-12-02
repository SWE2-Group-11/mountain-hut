import { expect, type Locator, type Page } from '@playwright/test';

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const formatLocalDate = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/** Picks a day in a calendar (change form or booking form), moving month by month from the one shown. */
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
  await expect(shownMonth).toHaveText(`${MONTHS[month - 1]} ${year}`);
  await scope.getByRole('button', { name: String(day), exact: true }).click();
};
