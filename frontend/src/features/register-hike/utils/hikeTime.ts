/** Two digits, "07" */
const two = (n: number) => String(n).padStart(2, '0');

/** A date as the value of a datetime-local field: "2026-12-05T08:30" (the time of this computer). */
export const toInputValue = (d: Date): string =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;

/** The moment of a datetime-local value, or null if the field is empty or not a date. */
export const parseInput = (value: string): Date | null => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** The format the server expects: UTC, no milliseconds, "2026-12-05T07:30:00Z". */
export const toUtcString = (d: Date): string => d.toISOString().replace(/\.\d{3}Z$/, 'Z');

const dayFormat = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

/** "Saturday 5 December 2026 at 08:30", in the time of this computer */
export const formatMoment = (utc: string): string => {
  const d = new Date(utc);
  return `${dayFormat.format(d).replace(',', '')} at ${timeFormat.format(d)}`;
};

/** "6 h 30 min" for the time between two moments */
export const formatDuration = (from: Date, to: Date): string => {
  const minutes = Math.round((to.getTime() - from.getTime()) / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return [days ? `${days} d` : '', hours ? `${hours} h` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ') || '0 min';
};