import { slotStart } from "../services/date-service";

/**
 * Checks whether the menu of a slot can still be defined, changed or removed:
 * only before the slot starts. Once the slot has started, its menu stays as it was.
 * @param date The day of the slot (YYYY-MM-DD).
 * @param start_time The start time of the slot (HH:MM).
 * @param now The current instant (injectable for testing).
 * @returns true if the slot has not started yet, false otherwise.
 */
export const isMenuChangeOpen = (date: string, start_time: string, now: Date = new Date()): boolean =>
    now.getTime() < slotStart(date, start_time).toMillis();