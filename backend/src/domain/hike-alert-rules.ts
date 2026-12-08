const HOUR_MS = 60 * 60 * 1000;

export const FIRST_HIKE_ALERT_DELAY_MS = 2 * HOUR_MS;

/** Returns the latest alert threshold that has elapsed, or null before the first alert. */
export const getDueHikeAlertHour = (expectedReturnAt: string, now: Date): number | null => {
    const elapsedHours = Math.floor((now.getTime() - Date.parse(expectedReturnAt)) / HOUR_MS);
    return elapsedHours >= 2 ? Math.min(elapsedHours, 6) : null;
};
