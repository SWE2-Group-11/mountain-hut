import { HUT_TIMEZONE } from './changeWindow';

/** The last moment to accept an offer, in the hut's time: "Thursday 17 December, 18:30". */
export const offerDeadlineText = (offerExpiresAt: string): string => {
  const moment = new Date(offerExpiresAt);
  const date = moment.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: HUT_TIMEZONE,
  });
  const time = moment.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: HUT_TIMEZONE });
  return `${date}, ${time}`;
};