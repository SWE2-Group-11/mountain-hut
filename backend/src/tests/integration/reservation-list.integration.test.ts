import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import {
    resetTestDatabase, dayFromToday, huTime, loginAs, createHikerWithoutBookings,
    MARIO, NEW_HIKER, EMPLOYEE, WARDEN, ALPINE_MENU, DINNER_MENU,
} from "../helpers";

/*
 * The hiker's active reservations: GET /api/v1/reservations.
 * Everything is real (session, route, controller, DAO, SQL, in-memory database).
 *
 * Seed (reset before every test):
 *  - booking 1: Mario, D1 12:00, T4 x 2 (party 2), no requirements
 *  - booking 2: Laura, D1 12:00, T1 x 1 + T3 x 6 (party 7), 2 requirements
 *  - booking 3: Mario, D1 19:30, T1 x 4 (party 4), 1 requirement
 *  - booking 4: temporary hiker (made by staff), D2 12:00, T2 x 3
 * A hiker without bookings is added before every test.
 * Each role logs in once (beforeAll), on the real clock: the sessions survive the database reset.
 */

const RESERVATIONS_URL = "/api/v1/reservations";

// Computed once with the real clock: a faked clock would otherwise shift dayFromToday
const D1 = dayFromToday(1);

let mario: TestAgent;
let newHiker: TestAgent;
let employee: TestAgent;
let warden: TestAgent;

/** Freezes the clock (the sessions were opened on the real clock). */
const setNow = (at: Date) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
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

beforeAll(async () => {
    resetTestDatabase();
    createHikerWithoutBookings();
    mario = await loginAs(MARIO);
    newHiker = await loginAs(NEW_HIKER);
    employee = await loginAs(EMPLOYEE);
    warden = await loginAs(WARDEN);
});

afterEach(() => {
    vi.useRealTimers();
});

describe("GET /api/v1/reservations", () => {
    beforeEach(() => {
        resetTestDatabase();
        createHikerWithoutBookings();
    });

    describe("access control", () => {
        it("a visitor gets 401", async () => {
            const res = await request(app).get(RESERVATIONS_URL);

            expect(res.status).toBe(401);
            expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
        });

        it("a hiker gets only his own bookings", async () => {
            // Mario's bookings 1 and 3, never Laura's booking 2 in the same slot
            const res = await mario.get(RESERVATIONS_URL);

            expect(res.status).toBe(200);
            expect(res.body.map((booking: { id: number }) => booking.id)).toEqual([1, 3]);
        });

        it("an employee gets 403", async () => {
            const res = await employee.get(RESERVATIONS_URL);

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
        });

        it("a warden gets 403", async () => {
            const res = await warden.get(RESERVATIONS_URL);

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
        });
    });

    it("lists only the hiker's own upcoming bookings in date and time order", async () => {
        // Mario sees bookings 1 and 3, never Laura's booking or the temporary hiker's one.

        const res = await mario.get(RESERVATIONS_URL);

        expect(res.status).toBe(200);
        expect(res.body).toEqual([BOOKING_1, BOOKING_3]);
    });

    it("hides the bookings whose slot has already started", async () => {
        // api.md: only active bookings (slot not started yet). At 12:30 the 12:00 meal has begun.
        setNow(huTime(D1, "12:30"));

        const res = await mario.get(RESERVATIONS_URL);

        expect(res.status).toBe(200);
        expect(res.body.map((r: { id: number }) => r.id)).toEqual([3]);
    });

    it("returns an empty list for a hiker without bookings", async () => {
        // No bookings is a normal answer, not an error.

        const res = await newHiker.get(RESERVATIONS_URL);

        expect(res.status).toBe(200);
        expect(res.body).toEqual([]);
    });
});
