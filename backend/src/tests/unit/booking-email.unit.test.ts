import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Database from "better-sqlite3";
import type { MailMessage, MailSender } from "../../notifications/mail-sender";
import {
    buildBookingConfirmationData,
    formatBookingReference,
    formatSlot,
    formatSlotDate,
    notifyBookingCreated,
    sendBookingConfirmation,
} from "../../notifications/booking-confirmation";
import { notifyBookingChanged, sendBookingChange } from "../../notifications/booking-change";
import {
    escapeHtml,
    renderBookingConfirmation,
    type BookingConfirmationData,
} from "../../notifications/booking-confirmation-template";
import { renderBookingChange } from "../../notifications/booking-change-template";

/*
 * UNIT tests for the booking emails: confirmation (booking-confirmation.ts and its template) and
 * change notification (booking-change.ts and its template).
 * No database and no SMTP: the database is a fake that answers every query with the given booking
 * row and requirement rows, and the sender records the messages it is handed.
 */

const FROM = "Mountain Hut <hut@example.test>";
const BOOKING_ID = 7;

type BookingRow = {
    id: number; full_name: string; email: string; slot_date: string; slot_start_time: string;
    duration: number; menu: string | null; party_size: number;
};

const ROW: BookingRow = {
    id: BOOKING_ID,
    full_name: "Mario Rossi",
    email: "mario@example.test",
    slot_date: "2026-11-07",
    slot_start_time: "12:00",
    duration: 60,
    menu: "**Alpine Menu**\n- Barley soup",
    party_size: 3,
};

/**
 * A database whose single-row queries return `booking` and list queries return `requirements`.
 * Cast: the units only call prepare().get() and prepare().all(), which is all the fake implements.
 */
const fakeDb = (
    booking: BookingRow | undefined,
    requirements: { allergy_flag: number; description: string }[] = [],
): Database.Database => {
    const db = { prepare: () => ({ get: () => booking, all: () => requirements }) };
    return db as unknown as Database.Database;
};

/** A database whose every query throws, as a broken connection would. */
const brokenDb = fakeDb(undefined);
brokenDb.prepare = () => {
    throw new Error("database is locked");
};

const DATA: BookingConfirmationData = {
    bookingReference: "MH-000007",
    hikerName: "Mario Rossi",
    date: "Sat 7 Nov 2026",
    slot: "12:00–13:00",
    partySize: 3,
    requirements: [],
    menu: null,
};

// Messages handed to the recording sender, in order
let sent: MailMessage[];
const sender: MailSender = {
    send: async (message) => {
        sent.push(message);
    },
};
const rejectingSender = (reason: unknown): MailSender => ({ send: () => Promise.reject(reason) });

// Lines written to console.error by the units; console.log and console.warn are only silenced
let errorLog: string[];

beforeEach(() => {
    sent = [];
    errorLog = [];
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
        errorLog.push(args.map(String).join(" "));
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("formatBookingReference", () => {
    it.each([
        [7, "MH-000007"],
        [123, "MH-000123"],
        [999999, "MH-999999"],
        [1234567, "MH-1234567"],
    ])("formats %i as %s", (id, reference) => {
        expect(formatBookingReference(id)).toBe(reference);
    });
});

describe("formatSlotDate", () => {
    it.each([
        ["2026-11-07", "Sat 7 Nov 2026"],
        ["2026-12-31", "Thu 31 Dec 2026"],
        ["2027-01-01", "Fri 1 Jan 2027"],
        ["2026-03-29", "Sun 29 Mar 2026"], // daylight saving starts in the hut's time zone
    ])("formats %s as %s", (date, formatted) => {
        expect(formatSlotDate(date)).toBe(formatted);
    });
});

describe("formatSlot", () => {
    it.each([
        ["12:00", 60, "12:00–13:00"],
        ["19:30", 90, "19:30–21:00"],
        ["08:05", 5, "08:05–08:10"],
        ["23:30", 60, "23:30–00:30"],
    ])("formats %s for %i minutes as %s", (start, duration, formatted) => {
        expect(formatSlot(start, duration)).toBe(formatted);
    });
});

describe("buildBookingConfirmationData", () => {
    it("returns the recipient and the formatted details of the booking", () => {
        const requirements = [
            { allergy_flag: 1, description: "Peanuts" },
            { allergy_flag: 0, description: "Vegetarian" },
        ];

        expect(buildBookingConfirmationData(fakeDb(ROW, requirements), BOOKING_ID)).toEqual({
            to: "mario@example.test",
            data: {
                bookingReference: "MH-000007",
                hikerName: "Mario Rossi",
                date: "Sat 7 Nov 2026",
                slot: "12:00–13:00",
                partySize: 3,
                requirements: [
                    { allergies: true, description: "Peanuts" },
                    { allergies: false, description: "Vegetarian" },
                ],
                menu: "**Alpine Menu**\n- Barley soup",
            },
        });
    });

    it("keeps a missing menu as null", () => {
        expect(buildBookingConfirmationData(fakeDb({ ...ROW, menu: null }), BOOKING_ID)?.data.menu).toBeNull();
    });

    it("returns null when the booking does not exist or has no seats", () => {
        expect(buildBookingConfirmationData(fakeDb(undefined), BOOKING_ID)).toBeNull();
    });
});

describe("renderBookingConfirmation", () => {
    it("puts the reference in the subject and every detail in the text", () => {
        const { subject, text } = renderBookingConfirmation(DATA);

        expect(subject).toBe("Booking confirmed: MH-000007");
        expect(text).toContain("Hello Mario Rossi,");
        expect(text).toContain("Booking reference: MH-000007");
        expect(text).toContain("Date: Sat 7 Nov 2026");
        expect(text).toContain("Time slot: 12:00–13:00");
        expect(text).toContain("Party size: 3 people");
        expect(text).toContain("Menu at 12:00:");
    });

    it("says that there are no requirements and no menu yet", () => {
        const { html, text } = renderBookingConfirmation(DATA);

        for (const body of [html, text]) {
            expect(body).toContain("No party requirements.");
            expect(body).toContain("The hut has not published a menu for this meal yet.");
        }
    });

    it("treats a blank menu as no menu", () => {
        expect(renderBookingConfirmation({ ...DATA, menu: " \n " }).text)
            .toContain("The hut has not published a menu for this meal yet.");
    });

    it("lists the requirements in order and marks the allergies", () => {
        const { html, text } = renderBookingConfirmation({
            ...DATA,
            requirements: [
                { allergies: true, description: "Peanuts" },
                { allergies: false, description: "Vegetarian" },
            ],
        });

        expect(text).toContain("Party requirements:\n- [ALLERGY] Peanuts\n- Vegetarian\n");
        expect(html).toContain("ALLERGY: Peanuts");
        expect(html).not.toContain("ALLERGY: Vegetarian");
        expect(html).not.toContain("No party requirements.");
    });
});

describe("renderBookingChange", () => {
    it("says the booking was changed, not confirmed, in the subject and both bodies", () => {
        const { subject, html, text } = renderBookingChange(DATA);

        expect(subject).toBe("Booking changed: MH-000007");
        for (const body of [html, text]) {
            expect(body).toContain("Your booking has been changed");
            expect(body).toContain("Your booking at the Mountain Hut has been updated. These are the new details.");
            expect(body).not.toMatch(/confirmed|is booked/i);
        }
        expect(html).toContain("Your booking is now: ");
    });

    it("keeps the details of the booking after the change", () => {
        const { text } = renderBookingChange({ ...DATA, partySize: 1, requirements: [{ allergies: true, description: "Peanuts" }] });

        expect(text).toContain("Booking reference: MH-000007");
        expect(text).toContain("Date: Sat 7 Nov 2026");
        expect(text).toContain("Time slot: 12:00–13:00");
        expect(text).toContain("Party size: 1 person");
        expect(text).toContain("- [ALLERGY] Peanuts");
    });
});

describe.each([
    ["sendBookingConfirmation", sendBookingConfirmation, "Booking confirmed: MH-000007"],
    ["sendBookingChange", sendBookingChange, "Booking changed: MH-000007"],
])("%s", (_name, send, subject) => {
    it("hands one email about the booking to the sender and returns true", async () => {
        await expect(send(BOOKING_ID, { db: fakeDb(ROW), sender, from: FROM })).resolves.toBe(true);

        expect(sent).toEqual([{ from: FROM, to: "mario@example.test", subject, html: expect.any(String), text: expect.any(String) }]);
        expect(sent[0].text).toContain("Date: Sat 7 Nov 2026");
        expect(sent[0].text).toContain("Party size: 3 people");
    });

    it("sends nothing and returns false when the booking does not exist or has no seats", async () => {
        await expect(send(BOOKING_ID, { db: fakeDb(undefined), sender, from: FROM })).resolves.toBe(false);

        expect(sent).toEqual([]);
    });

    it.each(["", "   "])("sends nothing and returns false when the hiker's email is %j", async (email) => {
        await expect(send(BOOKING_ID, { db: fakeDb({ ...ROW, email }), sender, from: FROM })).resolves.toBe(false);

        expect(sent).toEqual([]);
    });

    it("rejects when the sender fails", async () => {
        const failure = new Error("SMTP connection refused");

        await expect(send(BOOKING_ID, { db: fakeDb(ROW), sender: rejectingSender(failure), from: FROM })).rejects.toBe(failure);
    });
});

describe.each([
    ["notifyBookingCreated", notifyBookingCreated, "Booking confirmed: MH-000007"],
    ["notifyBookingChanged", notifyBookingChanged, "Booking changed: MH-000007"],
])("%s", (_name, notify, subject) => {
    it("sends the email only after returning, and resolves once it has been sent", async () => {
        const pending = notify(BOOKING_ID, { db: fakeDb(ROW), sender, from: FROM });

        // Why: the request must be answered before the email work starts
        expect(sent).toEqual([]);
        await expect(pending).resolves.toBeUndefined();
        expect(sent.map((m) => m.subject)).toEqual([subject]);
    });

    it("resolves without sending when the email is skipped", async () => {
        await expect(notify(BOOKING_ID, { db: fakeDb(undefined), sender, from: FROM })).resolves.toBeUndefined();

        expect(sent).toEqual([]);
        expect(errorLog).toEqual([]);
    });

    it("resolves and logs the failure when the sender rejects", async () => {
        const pending = notify(BOOKING_ID, { db: fakeDb(ROW), sender: rejectingSender(new Error("SMTP connection refused")), from: FROM });

        await expect(pending).resolves.toBeUndefined();
        expect(errorLog).toEqual([expect.stringContaining("SMTP connection refused")]);
    });

    it("resolves and logs the failure when the booking cannot be read", async () => {
        await expect(notify(BOOKING_ID, { db: brokenDb, sender, from: FROM })).resolves.toBeUndefined();

        expect(sent).toEqual([]);
        expect(errorLog).toEqual([expect.stringContaining("database is locked")]);
    });

    it("resolves and logs a rejection that is not an Error", async () => {
        const pending = notify(BOOKING_ID, { db: fakeDb(ROW), sender: rejectingSender("connection timeout"), from: FROM });

        await expect(pending).resolves.toBeUndefined();
        expect(errorLog).toEqual([expect.stringContaining("connection timeout")]);
    });
});
