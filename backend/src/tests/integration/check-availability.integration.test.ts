import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { resetTestDatabase, dayFromToday, huTime, loginAs, MARIO, EMPLOYEE, WARDEN, ALPINE_MENU } from "../helpers";
import { clearInbox, inbox } from "../fake-mail-sender";

// The booking made in "proposes exactly the tables that a real booking then gets" sends a confirmation email
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const AVAILABILITY_URL = "/api/v1/slots/availability";
const RESERVATIONS_URL = "/api/v1/reservations";
const SLOTS_URL = "/api/v1/slots";

type AvailableTable = { tableNumber: number; assignedSeats: number };
type Seating = { table_number: number; assigned_seats: number };

/*
 * Seed for every slot of tomorrow: tables 1-4 with 4, 4, 6 and 2 seats (16 in total).
 *
 *   Slot  | Already booked                        | Free per table (T1/T2/T3/T4) | Free
 *   12:00 | Mario: T4 x2 - Laura: T3 x6, T1 x1   | 3 / 4 / 0 / 0                | 7
 *   13:00 | nothing                              | 4 / 4 / 6 / 2                | 16
 *   19:30 | Mario: T1 x4                         | 0 / 4 / 6 / 2                | 12
 *
 * Seat rule: one table if possible (the smallest that fits), otherwise the table
 * with the most free seats first, then the rest, so the party uses the fewest tables.
 * Its edge cases are in the unit tests of assignSeats (booking-rules.unit.test.ts).
 */
describe("GET /api/v1/slots/availability", () => {
    const tomorrow = dayFromToday(1);
    let mario: TestAgent;
    let employee: TestAgent;
    let warden: TestAgent;

    /** Asks for availability as a visitor who is not logged in. Query params are always strings. */
    const check = (slot: string, partySize: number | string, date = tomorrow) =>
        request(app).get(AVAILABILITY_URL).query({ date, slot, partySize: String(partySize) });

    beforeAll(async () => {
        // The DB may still be empty here; sessions survive the resets below
        resetTestDatabase();
        mario = await loginAs(MARIO);
        employee = await loginAs(EMPLOYEE);
        warden = await loginAs(WARDEN);
    });

    beforeEach(() => {
        // A freshly seeded in-memory DB for every test, so no test depends on another one
        resetTestDatabase();
        clearInbox();
    });

    afterEach(() => {
        // Put the real clock back in case a test faked it
        vi.useRealTimers();
    });

    describe("access control", () => {
        const QUERY = { date: dayFromToday(1), slot: "13:00", partySize: "2" };

        it("a visitor gets the tables proposed for a party of 2", async () => {
            const res = await request(app).get(AVAILABILITY_URL).query(QUERY);

            expect(res.status).toBe(200);
            expect(res.body.available).not.toEqual([]);
        });

        it("a hiker gets the tables proposed for a party of 2", async () => {
            const res = await mario.get(AVAILABILITY_URL).query(QUERY);

            expect(res.status).toBe(200);
            expect(res.body.available).not.toEqual([]);
        });

        it("an employee gets the tables proposed for a party of 2", async () => {
            const res = await employee.get(AVAILABILITY_URL).query(QUERY);

            expect(res.status).toBe(200);
            expect(res.body.available).not.toEqual([]);
        });

        it("a warden gets the tables proposed for a party of 2", async () => {
            const res = await warden.get(AVAILABILITY_URL).query(QUERY);

            expect(res.status).toBe(200);
            expect(res.body.available).not.toEqual([]);
        });
    });

    describe("proposing tables", () => {
        it("seats a party that fits at one table on the smallest table that fits, without logging in", async () => {
            // Why: the happy path through route, schema, controller, SQL and seat rule together,
            // as a visitor, since the check is public. At 13:00 only table 3 (6 seats) can take 5 people.

            const res = await check("13:00", 5);

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ available: [{ tableNumber: 3, assignedSeats: 5 }], menu: ALPINE_MENU });
        });

        it("returns the proposed tables and a null menu when the slot has no menu", async () => {
            const res = await check("12:00", 2, dayFromToday(2));

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ available: [{ tableNumber: 4, assignedSeats: 2 }], menu: null });
        });

        it("proposes a split when the party exactly fills the free seats", async () => {
            // Why: 12:00 has exactly 7 free seats, and table 1 is partly booked in the seed (3 of 4 free),
            // so this proves the SQL subtracts the seats already taken.

            const res = await check("12:00", 7);

            expect(res.status).toBe(200);
            expect(res.body.available).toEqual([
                { tableNumber: 2, assignedSeats: 4 },
                { tableNumber: 1, assignedSeats: 3 },
            ]);
        });

        it("returns an empty list when the party is one person too many", async () => {
            // Why: "not enough seats" is a normal answer (200 with an empty list), not an error.

            const res = await check("12:00", 8);

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ available: [], menu: ALPINE_MENU });
        });
    });

    describe("after a real booking", () => {
        it("proposes exactly the tables that a real booking then gets", async () => {
            // Why: the user should be seated the way the check promised. Both use the same seat rule,
            // but only an end-to-end comparison over HTTP proves it.

            const proposal = await check("13:00", 7);
            const booking = await mario.post(RESERVATIONS_URL).send({ date: tomorrow, slot: "13:00", partySize: 7 });

            expect(proposal.status).toBe(200);
            expect(booking.status).toBe(201);
            const proposed = proposal.body.available.map((t: AvailableTable) => [t.tableNumber, t.assignedSeats]);
            const booked = booking.body.seatings.map((s: Seating) => [s.table_number, s.assigned_seats]);
            expect(proposed).toEqual([[3, 6], [4, 1]]);
            expect(booked).toEqual(proposed);
            // The booking confirmation is sent in the background: wait for it, so it does not leak into the next test
            await vi.waitFor(() => expect(inbox).toHaveLength(1));
        });
    });

    describe("unknown slot (404)", () => {
        it("answers 404 for a time that is not a slot of that day", async () => {
            // Why: "this slot does not exist" (404) must stay different from "not enough seats" (200, []).

            const res = await check("11:00", 2);

            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 404, name: "NotFoundError", message: "Slot not found" });
        });

        it("answers 404 for a day without slots, even at a time that is a slot on another day", async () => {
            // Why: 13:00 is a slot tomorrow, so only this test catches a lookup that ignores the date.

            const res = await check("13:00", 2, dayFromToday(30));

            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 404, name: "NotFoundError", message: "Slot not found" });
        });
    });

    describe("validation (400)", () => {
        const valid = () => ({ date: tomorrow, slot: "13:00", partySize: "2" });
        const PARTY_SIZE_MESSAGE = "partySize: partySize must be a positive integer";

        it.each([
            ["a missing date", () => ({ slot: "13:00", partySize: "2" }), "date: "],
            ["a date with a wrong format", () => ({ ...valid(), date: "2026/12/01" }), "date: "],
            ["a date that does not exist", () => ({ ...valid(), date: "2026-02-30" }), "date: "],
            ["a missing time", () => ({ date: tomorrow, partySize: "2" }), "slot: "],
            ["a time with a wrong format", () => ({ ...valid(), slot: "24:00" }), "slot: "],
            ["a missing party size", () => ({ date: tomorrow, slot: "13:00" }), "partySize: "],
        ])("rejects %s and names the field", async (_label, query, fieldPrefix) => {
            // Why: proves the validation is wired in front of the controller in the real app,
            // and that the message tells the user which field is wrong.

            const res = await request(app).get(AVAILABILITY_URL).query(query());

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: "BadRequestError", message: expect.any(String) });
            expect(res.body.message.startsWith(fieldPrefix)).toBe(true);
        });

        it.each([
            ["a party size of 0", () => ({ ...valid(), partySize: "0" })],
            ["a decimal party size", () => ({ ...valid(), partySize: "2.5" })],
        ])("rejects %s with a clear message", async (_label, query) => {
            // Why: the party size must be a positive whole number, and the user gets one clear message.

            const res = await request(app).get(AVAILABILITY_URL).query(query());

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: "BadRequestError", message: PARTY_SIZE_MESSAGE });
        });

        it("rejects a party size above the largest safe integer", async () => {
            // Why: a bigger number cannot be read exactly. zod's int() check stops it before the schema's own
            // "partySize is too large" message, so only the field name is pinned.

            const res = await request(app).get(AVAILABILITY_URL).query({ ...valid(), partySize: "9007199254740992" });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: "BadRequestError", message: expect.stringMatching(/^partySize: /) });
        });
    });

    describe("booking window (2 hours before the slot)", () => {
        it("returns an empty list once the booking window has closed", async () => {
            // Why: less than 2 hours before the slot it is closed. It still exists, so the answer is 200 [] and not 404.
            // The exact cutoff is covered by the unit tests of isBookingOpen.
            // The fake clock makes "now" the same on every run; only Date is faked, so HTTP still works.
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(huTime(tomorrow, "11:00"));

            const res = await check("12:00", 2);

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ available: [], menu: ALPINE_MENU });
        });
    });

    describe("read-only", () => {
        it("never creates a booking when checking availability", async () => {
            // Why: checking is not booking: the free seats shown by GET /slots do not change.

            await check("12:00", 7);
            await check("12:00", 8);
            await check("13:00", 16);

            const slots = await request(app).get(SLOTS_URL).query({ date: tomorrow });
            expect(slots.status).toBe(200);
            expect(slots.body.map((s: { start_time: string; available_seats: number }) => [s.start_time, s.available_seats]))
                .toEqual([["12:00", 7], ["13:00", 16], ["19:30", 12]]);
        });
    });
});
