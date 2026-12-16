import { WAITING_LIST_OFFER_TTL_HOURS } from "../config/config";
import { slotStart } from "../services/date-service";

/**
 * Returns the earlier of the offer time plus its validity period and the slot start.
 * @returns The deadline in Unix epoch milliseconds.
 */
export const getWaitingListOfferDeadline = (
    date: string,
    start_time: string,
    offered_at: string,
): number => Math.min(
    Date.parse(offered_at) + WAITING_LIST_OFFER_TTL_HOURS * 60 * 60 * 1000,
    slotStart(date, start_time).toMillis(),
);