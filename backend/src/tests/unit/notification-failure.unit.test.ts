import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Database from "better-sqlite3";
import type { MailSender } from "../../notifications/mail-sender";
import { notifyBookingCreated } from "../../notifications/booking-confirmation";
import { notifyBookingChanged } from "../../notifications/booking-change";
import { notifyInitialPassword } from "../../notifications/initial-password";
import { notifyPasswordResetRequested } from "../../notifications/password-reset";

/*
 * Failure handler of the notify* functions (unit).
 * They run after the response has been sent, so their promise must always resolve:
 * a failed email is logged, never thrown back to the caller. Each test makes the email
 * work fail, then checks that the promise resolves and that the failure is in the error log.
 */

const FROM = "Mountain Hut <hut@example.test>";
const RECIPIENT = { email: "mario@example.test", full_name: "Mario Rossi" };
const SECRET = "Xq7-initial-or-reset-secret";
const BOOKING_ID = 7;

/** A database whose queries return one booking with no requirements: only the row shape matters. */
const bookingDb = {
    prepare: () => ({
        get: () => ({
            id: BOOKING_ID,
            full_name: RECIPIENT.full_name,
            email: RECIPIENT.email,
            slot_date: "2026-11-07",
            slot_start_time: "12:00",
            duration: 60,
            menu: null,
            party_size: 2,
        }),
        all: () => [],
    }),
} as unknown as Database.Database;

/** A database whose every query throws, as a broken connection would. */
const brokenDb = {
    prepare: () => {
        throw new Error("database is locked");
    },
} as unknown as Database.Database;

const rejectingSender = (reason: unknown): MailSender => ({ send: () => Promise.reject(reason) });

// Lines written to console.error by the unit, also kept out of the test output
let errorLog: string[];

beforeEach(() => {
    errorLog = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
        errorLog.push(args.map(String).join(" "));
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe.each([
    ["notifyBookingCreated", notifyBookingCreated],
    ["notifyBookingChanged", notifyBookingChanged],
])("%s: failure handler (unit)", (_name, notify) => {
    it("resolves and logs the failure when the sender rejects", async () => {
        const sender = rejectingSender(new Error("SMTP connection refused"));

        await expect(notify(BOOKING_ID, { db: bookingDb, sender, from: FROM })).resolves.toBeUndefined();
        expect(errorLog).toEqual([expect.stringContaining("SMTP connection refused")]);
    });

    it("resolves and logs the failure when the booking cannot be read", async () => {
        const sender: MailSender = { send: () => Promise.resolve() };

        await expect(notify(BOOKING_ID, { db: brokenDb, sender, from: FROM })).resolves.toBeUndefined();
        expect(errorLog).toEqual([expect.stringContaining("database is locked")]);
    });

    it("resolves and logs a rejection that is not an Error", async () => {
        const sender = rejectingSender("connection timeout");

        await expect(notify(BOOKING_ID, { db: bookingDb, sender, from: FROM })).resolves.toBeUndefined();
        expect(errorLog).toEqual([expect.stringContaining("connection timeout")]);
    });
});

describe.each([
    ["notifyInitialPassword", (sender: MailSender) => notifyInitialPassword(RECIPIENT, SECRET, { sender, from: FROM })],
    ["notifyPasswordResetRequested", (sender: MailSender) => notifyPasswordResetRequested(RECIPIENT, SECRET, { sender, from: FROM })],
])("%s: failure handler (unit)", (_name, notify) => {
    it("resolves and logs the failure, without the secret, when the sender rejects", async () => {
        await expect(notify(rejectingSender(new Error("SMTP connection refused")))).resolves.toBeUndefined();

        expect(errorLog).toEqual([expect.stringContaining("SMTP connection refused")]);
        expect(errorLog.join("\n")).not.toContain(SECRET);
    });

    it("resolves and logs a rejection that is not an Error", async () => {
        await expect(notify(rejectingSender("connection timeout"))).resolves.toBeUndefined();

        expect(errorLog).toEqual([expect.stringContaining("connection timeout")]);
    });
});
