import { deleteBooking, getBooking, getBookingAvailability } from "../dao/booking-dao";
import {
    confirmOffer,
    getUnconfirmedBookings,
    getWaitingRequests,
    makeOffer,
} from "../dao/waiting-list-dao";
import { inTransaction } from "../database/database";
import { getWaitingListOfferDeadline } from "../domain/waiting-list-rules";
import { ConflictError } from "../models/errors/conflict-error";
import { ForbiddenError } from "../models/errors/forbidden-error";
import { NotFoundError } from "../models/errors/notfound-error";
import { notifyWaitingListOffers } from "../notifications/waiting-list-offer";
import { slotStart } from "../services/date-service";

/** Call inside the transaction that releases seats. Returns the new offer IDs.
 * @param date The date of the slot for which to offer waiting list seats.
 * @param start_time The start time of the slot for which to offer waiting list seats.
 * @param now The current date and time, used to determine if the slot has already started.
 * @returns The IDs of the bookings that have been offered seats from the waiting list.
 */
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

/**
 * Accepts a waiting list offer for a reservation.
 * @param hiker_id The ID of the hiker accepting the offer.
 * @param booking_id The ID of the booking for which the offer is being accepted.
 * @throws NotFoundError if the reservation does not exist.
 * @throws ForbiddenError if the reservation does not belong to the authenticated hiker.
 * @throws ConflictError if the reservation has no pending offer, or if the offer has expired, or if the offer could not be accepted.
 * @returns void
 */
export const acceptWaitingListOffer = (hiker_id: number, booking_id: number): void =>
    inTransaction(() => {
        const booking = getBooking(booking_id);
        if (!booking) throw new NotFoundError("The reservation does not exist");

        if (booking.booking.hiker_id !== hiker_id) {
            throw new ForbiddenError(
                "This reservation does not belong to the authenticated hiker"
            );
        }
        if (booking.status !== "offered") {
            throw new ConflictError("This reservation has no pending offer");
        }
        if (Date.now() >= getWaitingListOfferDeadline(
            booking.date,
            booking.start_time,
            booking.offered_at,
        )) {
            throw new ConflictError("The waiting list offer has expired");
        }
        if (!confirmOffer(booking_id)) {
            throw new ConflictError("The waiting list offer could not be accepted");
        }
    });

/**
 * Processes the expirations of waiting list offers and sends notifications to hikers.
 */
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