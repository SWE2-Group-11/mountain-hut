import { HUT_TIMEZONE, hutNowMinutes, wallClockMinutes } from '../../my-bookings/utils/changeWindow';
import type { DaySlot } from '../types/slotMenus.types';

/**
 * Today's date (YYYY-MM-DD) at the hut, whatever the time zone of the employee's computer:
 * a computer that is already on the next day must still reach the slots that have not started at the hut.
 */
export const hutToday = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: HUT_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/**
 * A menu can be defined, changed or removed until its slot starts; after that it stays as it was.
 * The hut works in its own time zone, whatever the time zone of the employee's computer.
 * This only tells the employee in advance: the server makes the final decision.
 */
export const slotHasStarted = (slot: Pick<DaySlot, 'date' | 'startTime'>, now: Date = new Date()): boolean =>
  hutNowMinutes(now) >= wallClockMinutes(slot.date, slot.startTime);