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
const D2 = dayFromToday(2);
const MARIO_ID = 3; // account id of Mario in the seed (hiker of bookings 1 and 3)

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

        it.each([
            { role: "an employee", agent: () => employee },
            { role: "a warden", agent: () => warden },
        ])("$role gets the bookings of the hiker given in hikerId", async ({ agent }) => {
            const res = await agent().get(RESERVATIONS_URL).query({ hikerId: MARIO_ID });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([BOOKING_1, BOOKING_3]);
        });
    });

        describe("staff query", () => {
        it.each([
            { label: "missing hikerId", query: {} },
            { label: "hikerId not positive", query: { hikerId: 0 } },
            { label: "hikerId not an integer", query: { hikerId: 1.5 } },
            { label: "unknown parameter", query: { hikerId: 3, date: D1 } },
        ])("answers 400 for $label", async ({ query }) => {
            const res = await employee.get(RESERVATIONS_URL).query(query);

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: "BadRequestError", message: expect.any(String) });
        });

        it("answers 404 for a hiker that does not exist", async () => {
            const res = await employee.get(RESERVATIONS_URL).query({ hikerId: 999 });

            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 404, name: expect.any(String), message: expect.any(String) });
        });

        it("a hiker's query string is ignored", async () => {
            const res = await mario.get(RESERVATIONS_URL).query({ hikerId: 4 });

            expect(res.status).toBe(200);
            expect(res.body.map((booking: { id: number }) => booking.id)).toEqual([1, 3]);
        });
    });

    it("lists only the hiker's own upcoming bookings in date and time order", async () => {
        // Mario sees bookings 1 and 3, never Laura's booking or the temporary hiker's one.

        const res = await mario.get(RESERVATIONS_URL);

        expect(res.status).toBe(200);
        expect(res.body).toEqual([BOOKING_1, BOOKING_3]);
    });

    it("hides the bookings whose slot has already started", async () => {
        // api.json: only active bookings (slot not started yet). At 12:30 the 12:00 meal has begun.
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

describe("GET /api/v1/reservations/:reservationId", () => {
    beforeEach(() => resetTestDatabase());

    it.each([
        { role: "a visitor", agent: () => request(app), status: 401 },
        { role: "a hiker", agent: () => mario, status: 403 },
    ])("$role gets $status", async ({ agent, status }) => {
        const res = await agent().get(`${RESERVATIONS_URL}/1`);

        expect(res.status).toBe(status);
        expect(res.body).toEqual({ code: status, name: expect.any(String), message: expect.any(String) });
    });

    it.each([
        { role: "an employee", agent: () => employee },
        { role: "a warden", agent: () => warden },
    ])("$role gets the booking of a temporary hiker", async ({ agent }) => {
        const res = await agent().get(`${RESERVATIONS_URL}/4`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            id: 4, date: D2, slot: "12:00", partySize: 3,
            seatings: [{ table_number: 2, assigned_seats: 3 }], requirements: [], menu: null, hikerId: null,
        });
    });

    it("an employee gets the booking of a registered hiker with its hikerId", async () => {
        const res = await employee.get(`${RESERVATIONS_URL}/3`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ ...BOOKING_3, hikerId: MARIO_ID });
    });

    it("returns a booking whose slot has already started", async () => {
        setNow(huTime(D1, "12:30"));

        const res = await employee.get(`${RESERVATIONS_URL}/1`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ ...BOOKING_1, hikerId: MARIO_ID });
    });

    it.each([
        { label: "answers 400 for a reservationId that is not positive", id: "0", status: 400 },
        { label: "answers 404 for a booking that does not exist", id: "999", status: 404 },
    ])("$label", async ({ id, status }) => {
        const res = await employee.get(`${RESERVATIONS_URL}/${id}`);

        expect(res.status).toBe(status);
        expect(res.body).toEqual({ code: status, name: expect.any(String), message: expect.any(String) });
    });
});
