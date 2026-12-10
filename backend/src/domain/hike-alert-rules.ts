import {
    HIKE_ALERT_CHECK_INTERVAL_MS,
    HIKE_ALERT_LAST_HOUR,
    MISSING_HIKE_DELAY_MS,
} from "../config/config";

const HOUR_MS = 60 * 60 * 1000;

/** Returns the latest due hour. The final hour stays eligible for one polling interval. */
export const getDueHikeAlertHour = (expectedReturnAt: string, now: Date): number | null => {
    const elapsed = now.getTime() - Date.parse(expectedReturnAt);
    const lastAlertDelay = HIKE_ALERT_LAST_HOUR * HOUR_MS;

    if (!Number.isFinite(elapsed) || elapsed < MISSING_HIKE_DELAY_MS ||
        elapsed >= lastAlertDelay + HIKE_ALERT_CHECK_INTERVAL_MS) {
        return null;
    }

    return Math.min(Math.floor(elapsed / HOUR_MS), HIKE_ALERT_LAST_HOUR);
};