export type HikeStatus = "registered" | "active" | "overdue" | "completed" | "cancelled";

/** The times of a hike as stored in the database, UTC timestamps (YYYY-MM-DDTHH:MM:SSZ). */
export type HikeTimes = {
    planned_departure_at: string;
    expected_return_at: string;
    completed_at: string | null;    // null until completed or cancelled
};

/** A time interval, UTC timestamps (YYYY-MM-DDTHH:MM:SSZ). */
export type TimeInterval = {
    start: string;
    end: string;
};

/**
 * Derives the state of a hike from its times, as defined in docs/database.md.
 * @param hike The times of the hike.
 * @param now The current time.
 * @returns The state of the hike at `now`.
 */
export const getHikeStatus = (hike: HikeTimes, now: Date): HikeStatus => {
    const departure = Date.parse(hike.planned_departure_at);
    if (hike.completed_at !== null)
        return Date.parse(hike.completed_at) < departure ? "cancelled" : "completed";

    const time = now.getTime();
    if (time < departure)
        return "registered";
    return time > Date.parse(hike.expected_return_at) ? "overdue" : "active";
};

/**
 * Returns the time actually taken by a hike: from its departure to its completion,
 * or to its expected return if it is still open.
 * @param hike The times of the hike.
 * @returns The occupied interval, or null if the hike was cancelled (it never took place).
 */
export const occupiedInterval = (hike: HikeTimes): TimeInterval | null => {
    if (hike.completed_at === null)
        return { start: hike.planned_departure_at, end: hike.expected_return_at };

    // Timestamps share the same fixed format, so they compare correctly as strings
    if (hike.completed_at < hike.planned_departure_at)
        return null;    // cancelled

    return { start: hike.planned_departure_at, end: hike.completed_at };
};

/**
 * Tells whether two time intervals overlap.
 * Intervals that only touch (one ends exactly when the other starts) do not overlap.
 * @param a The first interval.
 * @param b The second interval.
 * @returns true if the two intervals intersect.
 */
export const intervalsOverlap = (a: TimeInterval, b: TimeInterval): boolean =>
    Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end);

/**
 * Tells whether a hike has departed and its end is not confirmed yet (active or overdue):
 * its real end is unknown until the hiker confirms it.
 * @param hike The times of the hike.
 * @param now The current time.
 */
export const isInProgress = (hike: HikeTimes, now: Date): boolean => {
    const status = getHikeStatus(hike, now);
    return status === "active" || status === "overdue";
};

/**
 * Tells whether the known party members fit the declared party size.
 * The party size counts the hiker who registers the hike, so at most `partySize - 1`
 * other members are allowed; fewer are fine, since details may be given for part of the party.
 * @param partySize The declared number of people, or null if not declared (then any number fits).
 * @param memberCount The number of known party members.
 */
export const partyFitsSize = (partySize: number | null, memberCount: number): boolean =>
    partySize === null || memberCount <= partySize - 1;

/**
 * Tells whether the party of a hike can still be provided or changed: only before the hike starts,
 * while it is registered (not departed, completed or cancelled).
 * @param hike The times of the hike.
 * @param now The current time.
 */
export const canChangeParty = (hike: HikeTimes, now: Date): boolean =>
    getHikeStatus(hike, now) === "registered";

const MINUTE_MS = 60 * 1000;

/**
 * Tells how late a hike is: the whole minutes elapsed since its expected return, rounded down.
 * @param expectedReturnAt The expected return time, UTC timestamp (YYYY-MM-DDTHH:MM:SSZ).
 * @param now The current time.
 * @returns The minutes since the expected return, or 0 if it has not been reached yet.
 */
export const minutesOverdue = (expectedReturnAt: string, now: Date): number =>
    Math.max(0, Math.floor((now.getTime() - Date.parse(expectedReturnAt)) / MINUTE_MS));