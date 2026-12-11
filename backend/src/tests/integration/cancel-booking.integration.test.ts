import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { db } from "../../database/database";
import {
    resetTestDatabase, dayFromToday, huTime, loginAs,
    MARIO, LAURA, EMPLOYEE, WARDEN, ALPINE_MENU, DINNER_MENU,
} from "../helpers";

/*
 * Cancel a booking (MH-8): DELETE /api/v1/reservations/:reservationId.
 * Everything is real (session, route, validation, controller, DAO, SQL, transaction, in-memory database).
 *
 * Seed (reset before every test). Every slot has tables T1 = 4, T2 = 4, T3 = 6, T4 = 2 seats (16 in total).
 *  - booking 1: Mario, D1 12:00, T4 x 2 (party 2), no requirements
 *  - booking 2: Laura, D1 12:00, T1 x 1 + T3 x 6 (party 7), 2 requirements
 *  - booking 3: Mario, D1 19:30, T1 x 4 (party 4), 1 requirement
 *  - booking 4: temporary hiker (made by staff), D2 12:00, T2 x 3
 * Free seats: D1 12:00 = 7 | D1 13:00 = 16 | D1 19:30 = 12 | D2 12:00 = 13
 *
 * A hiker can cancel at any time: a test with a faked clock proves that even a slot that has already
 * started can be cancelled. Each role logs in once (beforeAll): the sessions survive the database reset.
 */

const RESERVATIONS_URL = "/api/v1/reservations";
const SLOTS_URL = "/api/v1/slots";

// Computed once with the real clock: a faked clock would otherwise shift dayFromToday
const D1 = dayFromToday(1);
const D2 = dayFromToday(2);

let mario: TestAgent;
let laura: TestAgent;
let employee: TestAgent;
let warden: TestAgent;

vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const availableSeats = async (date: string, slot: string): Promise<number | undefined> => {
    const res = await request(app).get(SLOTS_URL).query({ date });
    return res.body.find((s: { start_time: string }) => s.start_time === slot)?.available_seats;
};

// Mario's seed bookings as GET /reservations shows them
const BOOKING_1 = {
    id: 1, date: D1, slot: "12:00", partySize: 2,
    seatings: [{ table_number: 4, assigned_seats: 2 }], requirements: [], menu: ALPINE_MENU,
};
const BOOKING_3 = {
    id: 3, date: D1, slot: "19:30", partySize: 4,
    seatings: [{ table_number: 1, assigned_seats: 4 }],
    requirements: [{ hasAllergies: true, details: "1 shellfish allergy" }], menu: DINNER_MENU,
};

/** Mario still has both his seed bookings, exactly as they were. */
const expectMarioBookingsIntact = async () => {
    const res = await mario.get(RESERVATIONS_URL);
    expect(res.body).toEqual([BOOKING_1, BOOKING_3]);
};

beforeAll(async () => {
    resetTestDatabase();
    mario = await loginAs(MARIO);
    laura = await loginAs(LAURA);
    employee = await loginAs(EMPLOYEE);
    warden = await loginAs(WARDEN);
});

describe("DELETE /api/v1/reservations/:reservationId", () => {
    beforeEach(() => {
        resetTestDatabase();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("access control", () => {
        it("a visitor gets 401 and no booking is deleted", async () => {
            const res = await request(app).delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(401);
            expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
            await expectMarioBookingsIntact();
        });

        it("a hiker cancels his own booking", async () => {
            const res = await mario.delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(204);
            const own = await mario.get(RESERVATIONS_URL);
            expect(own.body.map((booking: { id: number }) => booking.id)).toEqual([3]);
        });

        it("an employee gets 403 and no booking is deleted", async () => {
            const res = await employee.delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
            await expectMarioBookingsIntact();
        });

        it("a warden cancels any hiker's booking", async () => {
            const res = await warden.delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(204);
            const own = await mario.get(RESERVATIONS_URL);
            expect(own.body.map((booking: { id: number }) => booking.id)).toEqual([3]);
        });

        it("answers 403 when the booking belongs to another hiker", async () => {
            // Laura must not cancel Mario's booking: nothing is deleted.

            const res = await laura.delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
            await expectMarioBookingsIntact();
        });

        it("answers 403 when the booking was made by the staff for a temporary hiker", async () => {
            // Booking 4 has no hiker account (no owner id): a missing owner must not let Mario delete it.

            const res = await mario.delete(`${RESERVATIONS_URL}/4`);

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
            expect(await availableSeats(D2, "12:00")).toBe(13);
        });
    });

    describe("the reservation id", () => {
        it.each([
            ["0", "0"],
            ["not a whole number", "1.5"],
        ])("answers 400 to an id that is %s", async (_label, id) => {
            // Only a positive whole number is an id.

            const res = await mario.delete(`${RESERVATIONS_URL}/${id}`);

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        });

        it("answers 404 when the booking does not exist", async () => {
            const res = await mario.delete(`${RESERVATIONS_URL}/9999`);

            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 404, name: expect.any(String), message: expect.any(String) });
        });
    });

    describe("cancelling a booking", () => {
        it("answers 204 with no body, removes the booking and gives its seats back", async () => {
            // 12:00 has 7 free seats and booking 1 holds 2: after the cancellation 9 are free, so Laura's
            // booking in the same slot keeps its seats. Mario's other booking stays as it was.

            const res = await mario.delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(204);
            expect(res.text).toBe("");
            expect((await mario.get(RESERVATIONS_URL)).body).toEqual([BOOKING_3]);
            expect(await availableSeats(D1, "12:00")).toBe(9);
        });

        it("cancels a booking with requirements and seats on two tables, removing them all", async () => {
            // Laura's booking has two requirements and seats on T1 and T3: the cancellation must remove
            // every seating (12:00 goes from 7 to 14 free seats) and the requirements, which no endpoint shows.

            const res = await laura.delete(`${RESERVATIONS_URL}/2`);

            expect(res.status).toBe(204);
            expect((await laura.get(RESERVATIONS_URL)).body).toEqual([]);
            expect(await availableSeats(D1, "12:00")).toBe(14);
            expect(db.prepare("SELECT COUNT(*) AS n FROM dietary_requirement WHERE booking_id = 2").get())
                .toEqual({ n: 0 });
        });
    });

    describe("there is no time limit", () => {
        it("cancels a booking whose slot has already started", async () => {
            // Unlike a change, a cancellation is allowed at any moment, even during the meal.
            // The booking is no longer listed once its slot has started, so a second cancellation
            // answering 404 is what shows that it is gone.
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(huTime(D1, "12:30"));

            const res = await mario.delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(204);
            expect((await mario.delete(`${RESERVATIONS_URL}/1`)).status).toBe(404);
        });
    });
});
