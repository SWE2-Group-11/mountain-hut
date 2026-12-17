import { setImmediate } from "node:timers/promises";
import { DateTime } from "luxon";
import { CLIENT_ORIGIN, HUT_TIMEZONE } from "../config/config";
import { MAIL_FROM, SMTP_HOST, SMTP_PORT } from "../config/mail-config";
import { getBooking } from "../dao/booking-dao";
import { getHikerById } from "../dao/hiker-dao";
import { getWaitingListOfferDeadline } from "../domain/waiting-list-rules";
import { formatBookingReference } from "./booking-confirmation";
import { escapeHtml } from "./booking-confirmation-template";
import { createNodemailerSender, type MailSender } from "./mail-sender";

let defaultSender: MailSender | undefined;

const notifyWaitingListOffer = async (booking_id: number): Promise<void> => {
    try {
        await setImmediate();

        const booking = getBooking(booking_id);
        if (booking?.status !== "offered" || booking.booking.hiker_id === null) return;

        const deadline = getWaitingListOfferDeadline(
            booking.date,
            booking.start_time,
            booking.offered_at,
        );
        if (Date.now() >= deadline) return;

        const hiker = getHikerById(booking.booking.hiker_id);
        if (!hiker?.email) return;

        const reference = formatBookingReference(booking_id);
        const expiresAt = DateTime.fromMillis(deadline, { zone: HUT_TIMEZONE })
            .toFormat("dd LLL yyyy, HH:mm ZZZZ");
        const text = [
            `Hello ${hiker.full_name},`,
            "",
            `Seats are available for reservation ${reference} on ${booking.date} at ${booking.start_time}.`,
            `Accept the offer by ${expiresAt} in My bookings.`,
            new URL("/my-bookings", CLIENT_ORIGIN).toString(),
        ].join("\n");

        defaultSender ??= createNodemailerSender({ host: SMTP_HOST, port: SMTP_PORT });
        await defaultSender.send({
            from: MAIL_FROM,
            to: hiker.email,
            subject: `Mountain Hut waiting list offer · ${reference}`,
            text,
            html: `<pre>${escapeHtml(text)}</pre>`,
        });
    } catch (error) {
        console.error(`Waiting list offer email failed for booking ${booking_id}:`, error);
    }
};

export const notifyWaitingListOffers = (booking_ids: number[]): void => {
    for (const booking_id of booking_ids) {
        void notifyWaitingListOffer(booking_id);
    }
};