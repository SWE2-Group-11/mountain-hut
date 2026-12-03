import { HUT_TIMEZONE } from '../../my-bookings/utils/changeWindow';
import type { ActiveHike } from '../types/activeHikes.types';

// Times are shown at the hut, whatever the time zone of the employee's computer
const momentFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: HUT_TIMEZONE,
});

/** "Sat 5 Dec, 08:30" at the hut. Built from the parts: the punctuation of the plain format differs between browsers. */
export const formatMoment = (utc: string): string => {
  const parts = momentFormat.formatToParts(new Date(utc));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')} ${part('month')}, ${part('hour')}:${part('minute')}`;
};

/** "6 h 30 min" for a length of time in minutes (at least 1 min). */
export const formatSpan = (minutes: number): string => {
  const total = Math.max(1, Math.round(minutes));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const rest = total % 60;
  return [days ? `${days} d` : '', hours ? `${hours} h` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ');
};

/** A hike is overdue once its expected return has passed (the server flag is the same rule, checked at its own time). */
export const isOverdue = (hike: Pick<ActiveHike, 'expectedReturnAt' | 'overdue'>, now: Date): boolean =>
  hike.overdue || new Date(hike.expectedReturnAt).getTime() <= now.getTime();

/** "Back in 2 h 10 min" before the expected return, "Overdue by 1 h 20 min" after it. */
export const returnCountdown = (hike: Pick<ActiveHike, 'expectedReturnAt' | 'overdue'>, now: Date): string => {
  const minutes = (new Date(hike.expectedReturnAt).getTime() - now.getTime()) / 60000;
  if (minutes > 0 && !hike.overdue) return `Back in ${formatSpan(minutes)}`;
  const late = -minutes;
  return late < 1 ? 'Due back now' : `Overdue by ${formatSpan(late)}`;
};

/** The phone number as a tel: link target ("+39 333 123 4567" → "+393331234567"). */
export const telHref = (number: string): string => `tel:${number.replace(/[^\d+]/g, '')}`;