import { formatLocalDate } from '../../slot-setup/utils/slotSetup.utils';

export const parseDate = (value: string): Date => new Date(`${value}T00:00:00`);

export const addDays = (d: Date, days: number): Date => {
  const result = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  result.setDate(result.getDate() + days);
  return result;
};

/** The Monday of the week that contains the given day (weeks start on Monday). */
export const mondayOf = (d: Date): Date => addDays(d, -((d.getDay() + 6) % 7));

export interface WeekOption {
  /** Monday of the week, YYYY-MM-DD: this is what the server expects */
  start: string;
  /** "23 Nov - 29 Nov 2026" */
  label: string;
  /** "This week", "Next week" or empty */
  tag: string;
}

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

const weekdayName = new Intl.DateTimeFormat('en-GB', { weekday: 'long' });

/** "Tuesday" and "24 Nov", to show them on two lines */
export const dayParts = (date: string): { weekday: string; date: string } => ({
  weekday: weekdayName.format(parseDate(date)),
  date: dayMonth.format(parseDate(date)),
});

const monthName = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });

/** "December 2026": the month a week belongs to is the month of its Monday */
export const monthLabel = (weekStart: string): string => monthName.format(parseDate(weekStart));

export const weekLabel = (start: string): string => {
  const monday = parseDate(start);
  const sunday = addDays(monday, 6);
  return `${dayMonth.format(monday)} - ${dayMonth.format(sunday)} ${sunday.getFullYear()}`;
};

/** Weeks from `before` weeks ago to `after` weeks ahead, counting from the week of `today`. */
export const weekOptions = (today: Date, before: number, after: number): WeekOption[] => {
  const thisMonday = mondayOf(today);
  const options: WeekOption[] = [];
  for (let offset = -before; offset <= after; offset++) {
    const start = formatLocalDate(addDays(thisMonday, offset * 7));
    let tag = '';
    if (offset === 0) tag = 'This week';
    else if (offset === 1) tag = 'Next week';
    options.push({ start, label: weekLabel(start), tag });
  }
  return options;
};
export interface CalendarWeek {
  /** Monday of the week, YYYY-MM-DD */
  start: string;
  days: { date: string; day: number; inMonth: boolean }[];
}

/** The weeks (Monday to Sunday) that cover a month, one entry per row of a calendar. `month` is 0 to 11. */
export const monthWeeks = (year: number, month: number): CalendarWeek[] => {
  const last = new Date(year, month + 1, 0);
  const weeks: CalendarWeek[] = [];
  for (let monday = mondayOf(new Date(year, month, 1)); monday <= last; monday = addDays(monday, 7)) {
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(monday, i);
      return { date: formatLocalDate(d), day: d.getDate(), inMonth: d.getMonth() === month };
    });
    weeks.push({ start: formatLocalDate(monday), days });
  }
  return weeks;
};
const weekdayDayMonth = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
const weekdayDayMonthYear = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });

/** The first and the last day of a week in words: "Monday 30 Nov" and "Sunday 6 Dec 2026" */
export const weekEnds = (start: string): { first: string; last: string } => ({
  first: weekdayDayMonth.format(parseDate(start)).replace(',', ''),
  last: weekdayDayMonthYear.format(addDays(parseDate(start), 6)).replace(',', ''),
});
/** The seven days (YYYY-MM-DD) of a week, from its Monday to its Sunday. */
export const weekDates = (start: string): string[] =>
  Array.from({ length: 7 }, (_, i) => formatLocalDate(addDays(parseDate(start), i)));