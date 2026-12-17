import { WAITING_LIST_CHECK_INTERVAL_MS } from "../config/config";
import { deleteBooking, getBookingAvailability } from "../dao/booking-dao";
import {
    getUnconfirmedBookings,
    getWaitingRequests,
    makeOffer,
} from "../dao/waiting-list-dao";
import { inTransaction } from "../database/database";
import { getWaitingListOfferDeadline } from "../domain/waiting-list-rules";
import { notifyWaitingListOffers } from "../notifications/waiting-list-offer";
import { slotStart } from "./date-service";

/** Reserves seats within the transaction that released them and returns the new offer IDs. */
export const offerWaitingListSeats = (
    date: string,
    start_time: string,
    now: Date = new Date(),
): number[] => {
    if (now.getTime() >= slotStart(date, start_time).toMillis()) return [];

    const offers: number[] = [];
    for (const request of getWaitingRequests(date, start_time)) {
        const assignment = getBookingAvailability(date, start_time, request.party_size);
        if (!assignment) continue;

        if (makeOffer(request.booking_id, assignment, now)) {
            offers.push(request.booking_id);
        }
    }

    return offers;
};

export const processWaitingListExpirations = (): void => {
    const offers = inTransaction(() => {
        const now = new Date();
        const slotsToRefill = new Map<string, { date: string; start_time: string }>();

        for (const booking of getUnconfirmedBookings()) {
            const { slot_date: date, slot_start_time: start_time } = booking;

            if (now.getTime() >= slotStart(date, start_time).toMillis()) {
                deleteBooking(booking.booking_id);
                continue;
            }

            if (
                booking.status === "offered" &&
                booking.offered_at !== null &&
                now.getTime() >= getWaitingListOfferDeadline(date, start_time, booking.offered_at) &&
                deleteBooking(booking.booking_id)
            ) {
                slotsToRefill.set(`${date}T${start_time}`, { date, start_time });
            }
        }

        return [...slotsToRefill.values()].flatMap(({ date, start_time }) =>
            offerWaitingListSeats(date, start_time, now),
        );
    });

    notifyWaitingListOffers(offers);
};

export const startWaitingListChecks = (): void => {
    const checkWaitingList = () => {
        try {
            processWaitingListExpirations();
        } catch (error) {
            console.error("Could not check the waiting list:", error);
        }
    };

    checkWaitingList();
    setInterval(checkWaitingList, WAITING_LIST_CHECK_INTERVAL_MS).unref();
};