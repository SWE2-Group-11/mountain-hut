import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getBooking, type Reservation } from "../../dao/booking-dao";
import { getHikerById, type HikerProfile } from "../../dao/hiker-dao";
import { Booking } from "../../models/entities/booking";
import { SeatedAt } from "../../models/entities/seated_at";
import { notifyWaitingListOffers } from "../../notifications/waiting-list-offer";
import { clearInbox, failNextSend, inbox } from "../fake-mail-sender";

/*
 * UNIT tests for the email that tells a hiker seats are available for their waiting list request.
 * No database and no SMTP: bookings and hikers come from mocked DAOs, and emails land in the shared fake inbox.
 * Slot times are in Europe/Rome: in June, 19:00 is 17:00 UTC and 12:00 is 10:00 UTC.
 */

vi.mock("../../dao/booking-dao", () => ({ getBooking: vi.fn() }));
vi.mock("../../dao/hiker-dao", () => ({ getHikerById: vi.fn() }));
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const DAY = "2030-06-15";

// Bookings and hikers the mocked DAOs know, by id
let bookings: Map<number, Reservation>;
let hikers: Map<number, HikerProfile>;
// Lines written to console.error
let errorLog: string[];

const hiker = (id: number, email: string | null): HikerProfile =>
    ({ id, booking_id: null, full_name: `Hiker ${id}`, mobile_number: null, email });

/** A booking of the given hiker for 2 people on DAY, by default a pending offer made at 08:00 UTC. */
const booking = (
    id: number,
    hikerId: number,
    { status = "offered", start_time = "19:00", offered_at = "2030-06-15T08:00:00Z" }:
        { status?: Reservation["status"]; start_time?: string; offered_at?: string } = {},
): Reservation => {
    const base = { booking: new Booking(id, hikerId), date: DAY, start_time, party_size: 2, dietary_requirements: [] };
    const seatings = [new SeatedAt(id, DAY, start_time, 1, 2)];
    switch (status) {
        case "offered": return { ...base, status, seatings, offered_at };
        case "confirmed": return { ...base, status, seatings };
        case "waiting": return { ...base, status };
    }
};

/** Registers bookings and their hikers (hiker id = booking id + 100, email hiker<id>@example.test). */
const given = (...list: Reservation[]) => {
    for (const b of list) {
        bookings.set(b.booking.id, b);
        const hikerId = b.booking.hiker_id!;
        if (!hikers.has(hikerId)) hikers.set(hikerId, hiker(hikerId, `hiker${hikerId}@example.test`));
    }
};

const waitForEmails = (count: number) => vi.waitFor(() => expect(inbox).toHaveLength(count));

beforeEach(() => {
    vi.resetAllMocks();
    clearInbox();
    bookings = new Map();
    hikers = new Map();
    errorLog = [];
    // Only the clock is faked: the module waits for setImmediate before sending
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-06-15T09:00:00Z"));
    vi.mocked(getBooking).mockImplementation((id) => bookings.get(id) ?? null);
    vi.mocked(getHikerById).mockImplementation((id) => hikers.get(id) ?? null);
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
        errorLog.push(args.map(String).join(" "));
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("notifyWaitingListOffers", () => {
    it("emails the hiker that seats are available and until when to accept", async () => {
        given(booking(7, 107));

        notifyWaitingListOffers([7]);

        await waitForEmails(1);
        const [email] = inbox;
        expect(email.to).toBe("hiker107@example.test");
        expect(email.subject).toContain("MH-000007");
        expect(email.text).toContain("Hello Hiker 107,");
        expect(email.text).toContain(`on ${DAY} at 19:00`);
        // 6 hours after 08:00 UTC is 14:00 UTC, 16:00 in Rome
        expect(email.text).toContain("15 Jun 2030, 16:00");
        expect(email.text).toContain("/my-bookings");
    });

    it("sends one email per offer", async () => {
        given(booking(7, 107), booking(8, 108));

        notifyWaitingListOffers([7, 8]);

        await waitForEmails(2);
        expect(inbox.map((m) => m.to).sort()).toEqual(["hiker107@example.test", "hiker108@example.test"]);
    });

    // Each case asks for a skipped email first and a valid one after it: emails go out in that order,
    // so a valid email that arrives alone proves the first one was not sent
    it.each([
        ["no longer exists", () => {}],
        ["was accepted", () => given(booking(7, 107, { status: "confirmed" }))],
        ["is a waiting request", () => given(booking(7, 107, { status: "waiting" }))],
    ])("does not email an offer that %s", async (_case, setup) => {
        setup();
        given(booking(8, 108));

        notifyWaitingListOffers([7, 8]);

        await waitForEmails(1);
        expect(inbox.map((m) => m.to)).toEqual(["hiker108@example.test"]);
    });

    it("does not email an offer whose slot has started", async () => {
        // Slot 12:00 starts at 10:00 UTC; the other offer is for 19:00
        given(booking(7, 107, { start_time: "12:00", offered_at: "2030-06-15T07:00:00Z" }), booking(8, 108));
        vi.setSystemTime(new Date("2030-06-15T10:00:00Z"));

        notifyWaitingListOffers([7, 8]);

        await waitForEmails(1);
        expect(inbox.map((m) => m.to)).toEqual(["hiker108@example.test"]);
    });

    it("does not email a hiker without an email address", async () => {
        hikers.set(107, hiker(107, null));
        given(booking(7, 107), booking(8, 108));

        notifyWaitingListOffers([7, 8]);

        await waitForEmails(1);
        expect(inbox.map((m) => m.to)).toEqual(["hiker108@example.test"]);
    });

    it("logs a failed delivery without throwing", async () => {
        given(booking(7, 107));
        failNextSend(new Error("SMTP connection refused"));

        expect(() => notifyWaitingListOffers([7])).not.toThrow();

        await vi.waitFor(() => expect(errorLog).toEqual([expect.stringContaining("SMTP connection refused")]));
        expect(inbox).toEqual([]);
    });
});
