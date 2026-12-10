import { setImmediate } from "node:timers/promises";
import { MAIL_FROM, SMTP_HOST, SMTP_PORT } from "../config/mail-config";
import { db } from "../database/database";
import { buildBookingConfirmationData } from "./booking-confirmation";
import { escapeHtml } from "./booking-confirmation-template";
import { createNodemailerSender, type MailSender } from "./mail-sender";

type BookingCancellation = {
    to: string;
    bookingReference: string;
    hikerName: string;
    date: string;
    slot: string;
};

/** Captures the details needed for the email while the booking still exists. */
export const getBookingCancellation = (bookingId: number): BookingCancellation | null => {
    const booking = buildBookingConfirmationData(db, bookingId);
    const to = booking?.to.trim();

    if (!booking || !to) return null;

    const { bookingReference, hikerName, date, slot } = booking.data;
    return { to, bookingReference, hikerName, date, slot };
};

let defaultSender: MailSender | undefined;

/** Sends a cancellation email in the background after the cancellation is committed. */
export const notifyBookingCancelled = async (
    booking: BookingCancellation,
    sender?: MailSender
): Promise<void> => {
    try {
        await setImmediate();

        const mailSender = sender ?? (defaultSender ??= createNodemailerSender({
            host: SMTP_HOST,
            port: SMTP_PORT,
        }));

        const subject = `Your Mountain Hut reservation has been cancelled · ${booking.bookingReference}`;

        const text = [
            `Hello ${booking.hikerName},`,
            "",
            "We're sorry to let you know that your reservation at Mountain Hut has been cancelled.",
            "We apologise for the inconvenience, especially if you had already made plans for your visit.",
            "",
            `Booking reference: ${booking.bookingReference}`,
            `Date: ${booking.date}`,
            `Time slot: ${booking.slot}`,
            "",
            "The Mountain Hut team",
        ].join("\n");

        await mailSender.send({
            from: MAIL_FROM,
            to: booking.to,
            subject,
            text,
            html: `<pre>${escapeHtml(text)}</pre>`,
        });
    } catch (error) {
        console.error(`Cancellation email failed for ${booking.bookingReference}:`, error);
    }
};