import { getBooking } from "../dao/booking-dao";
import { confirmOffer } from "../dao/waiting-list-dao";
import { inTransaction } from "../database/database";
import { getWaitingListOfferDeadline } from "../domain/waiting-list-rules";
import { ConflictError } from "../models/errors/conflict-error";
import { ForbiddenError } from "../models/errors/forbidden-error";
import { NotFoundError } from "../models/errors/notfound-error";
import { notifyBookingCreated } from "../notifications/booking-confirmation";

/** Confirms an unexpired offer belonging to the authenticated hiker. */
export const acceptWaitingListOffer = (hiker_id: number, booking_id: number): void => {
    inTransaction(() => {
        const booking = getBooking(booking_id);
        if (!booking) {
            throw new NotFoundError("The reservation does not exist");
        }

        if (booking.booking.hiker_id !== hiker_id) {
            throw new ForbiddenError(
                "This reservation does not belong to the authenticated hiker"
            );
        }

        if (booking.status !== "offered") {
            throw new ConflictError("This reservation has no pending offer");
        }

        const deadline = getWaitingListOfferDeadline(
            booking.date,
            booking.start_time,
            booking.offered_at,
        );
        if (Date.now() >= deadline) {
            throw new ConflictError("The waiting list offer has expired");
        }

        if (!confirmOffer(booking_id)) {
            throw new ConflictError("The waiting list offer could not be accepted");
        }
    });

    void notifyBookingCreated(booking_id);
};