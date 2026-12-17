import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAIL_FROM } from "../../config/mail-config";
import type { MailMessage, MailSender } from "../../notifications/mail-sender";
import { buildBookingConfirmationData, type BookingConfirmation } from "../../notifications/booking-confirmation";
import { getBookingCancellation, notifyBookingCancelled } from "../../notifications/booking-cancellation";
import { clearInbox, inbox } from "../fake-mail-sender";

/*
 * UNIT tests for the email sent when the warden cancels a reservation.
 * No database and no SMTP: the booking data comes from a mocked buildBookingConfirmationData
 * and the sender records the messages it is handed.
 */

// Isolate the database read
vi.mock("../../notifications/booking-confirmation", () => ({ buildBookingConfirmationData: vi.fn() }));
// Replace the real mail sender with the shared fake, for the default sender
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const CONFIRMATION: BookingConfirmation = {
    to: "mario@example.test",
    data: {
        bookingReference: "MH-000007",
        hikerName: "Mario Rossi",
        date: "Sat 7 Nov 2026",
        slot: "12:00-13:00",
        partySize: 3,
        requirements: [],
        menu: null,
    },
};

const CANCELLATION = {
    to: "mario@example.test",
    bookingReference: "MH-000007",
    hikerName: "Mario Rossi",
    date: "Sat 7 Nov 2026",
    slot: "12:00-13:00",
};

// Emails the fake sender received instead of sending them, in arrival order
let sent: MailMessage[];
const sender: MailSender = {
    send: async (message) => {
        sent.push(message);
    },
};
const rejectingSender = (reason: unknown): MailSender => ({ send: () => Promise.reject(reason) });

// Lines written to console.error by the unit
let errorLog: string[];

beforeEach(() => {
    sent = [];
    errorLog = [];
    clearInbox();
    vi.mocked(buildBookingConfirmationData).mockReset();
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
        errorLog.push(args.map(String).join(" "));
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("getBookingCancellation", () => {
    it("returns the recipient and the details of the cancelled booking", () => {
        vi.mocked(buildBookingConfirmationData).mockReturnValue(CONFIRMATION);

        expect(getBookingCancellation(7)).toEqual(CANCELLATION);
    });

    it("trims the recipient's email", () => {
        vi.mocked(buildBookingConfirmationData).mockReturnValue({ ...CONFIRMATION, to: "  mario@example.test " });

        expect(getBookingCancellation(7)?.to).toBe("mario@example.test");
    });

    it("returns null when there is no booking with a registered hiker to notify", () => {
        vi.mocked(buildBookingConfirmationData).mockReturnValue(null);

        expect(getBookingCancellation(7)).toBeNull();
    });

    it.each(["", "   "])("returns null when the hiker's email is %j", (email) => {
        vi.mocked(buildBookingConfirmationData).mockReturnValue({ ...CONFIRMATION, to: email });

        expect(getBookingCancellation(7)).toBeNull();
    });
});

describe("notifyBookingCancelled", () => {
    it("sends one email about the cancelled reservation and resolves", async () => {
        await expect(notifyBookingCancelled(CANCELLATION, sender)).resolves.toBeUndefined();

        expect(sent).toEqual([{
            from: MAIL_FROM,
            to: "mario@example.test",
            subject: expect.stringContaining("MH-000007"),
            text: expect.any(String),
            html: expect.any(String),
        }]);
    });

    it("tells the hiker which reservation was cancelled", async () => {
        await notifyBookingCancelled(CANCELLATION, sender);

        expect(sent[0].text).toContain("Mario Rossi");
        expect(sent[0].text).toContain("MH-000007");
        expect(sent[0].text).toContain("Sat 7 Nov 2026");
        expect(sent[0].text).toContain("12:00-13:00");
    });

    it("says in the subject and in both bodies that the reservation was cancelled", async () => {
        await notifyBookingCancelled(CANCELLATION, sender);

        const [email] = sent;
        expect(email.subject).toMatch(/cancelled/i);
        expect(email.subject).toContain("MH-000007");
        expect(email.text).toMatch(/reservation .*has been cancelled/i);
        expect(email.html).toMatch(/reservation .*has been cancelled/i);
    });

    it("sends through the default sender when none is given", async () => {
        await notifyBookingCancelled(CANCELLATION);

        expect(inbox).toEqual([expect.objectContaining({ to: "mario@example.test" })]);
    });

    it("escapes the hiker's data in the HTML body", async () => {
        await notifyBookingCancelled({ ...CANCELLATION, hikerName: "<b>Mario</b>" }, sender);

        expect(sent[0].html).toContain("&lt;b&gt;Mario&lt;/b&gt;");
        expect(sent[0].html).not.toContain("<b>Mario</b>");
    });

    it("resolves and logs the failure when the sender rejects", async () => {
        const pending = notifyBookingCancelled(CANCELLATION, rejectingSender(new Error("SMTP connection refused")));

        await expect(pending).resolves.toBeUndefined();
        expect(errorLog).toEqual([expect.stringContaining("SMTP connection refused")]);
    });

    it("resolves and logs a rejection that is not an Error", async () => {
        const pending = notifyBookingCancelled(CANCELLATION, rejectingSender("connection timeout"));

        await expect(pending).resolves.toBeUndefined();
        expect(errorLog).toEqual([expect.stringContaining("connection timeout")]);
    });
});
