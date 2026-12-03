import { DateTime } from "luxon";
import { HUT_TIMEZONE } from "../config/config";

/**
 * Returns the given date as YYYY-MM-DD in the server's local time zone.
 */
export const toLocalDate = (date: Date = new Date()): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0"); // getMonth() is 0-based
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};

/**
 * Returns the given time as stored in the database: UTC to the second, e.g. "2026-11-17T09:30:00Z".
 */
export const toTimestamp = (time: Date): string => `${time.toISOString().slice(0, 19)}Z`;

/**
 * Converts a HH:mm time into the number of minutes since midnight.
 */
export const timeToMinutes = (time: string): number => {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
};

/**
 * Converts a number of minutes since midnight into a HH:mm time.
 */
export const minutesToTime = (minutes: number): string => {
    const hours = String(Math.floor(minutes / 60)).padStart(2, "0");
    const remainder = String(minutes % 60).padStart(2, "0");
    return `${hours}:${remainder}`;
};

/**
 * Returns the instant a slot starts: slot date and time are wall-clock times at the hut,
 * so they are interpreted in HUT_TIMEZONE, regardless of the server timezone.
 * @param date The day of the slot (YYYY-MM-DD).
 * @param startTime The start time of the slot (HH:mm).
 */
export const slotStart = (date: string, startTime: string): DateTime =>
    DateTime.fromISO(`${date}T${startTime}`, { zone: HUT_TIMEZONE });