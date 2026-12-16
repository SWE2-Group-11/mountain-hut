import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../../app";
import {
    resetTestDatabase,
    dayFromToday,
    loginAs,
    MARIO,
    EMPLOYEE,
    WARDEN,
    ALPINE_MENU,
    DINNER_MENU,
} from "../helpers";

// A hiker's booking sends a confirmation email: it lands in the in-memory inbox of the shared fake
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

/*
 * MH-252 Monitor occupancy (story MH-12) - integration tests.
 * Requirement: an employee sees the booked and remaining capacity of every time slot.
 * Decided in MH-260/MH-263: one day per request; every slot of that day is listed (full and
 * empty ones too); a day without slots gives []; employee and warden only.
 * Contract: docs/api.json, GET /slots/occupancy. Expected values come from fixtures/seed.sql.
 */

const OCCUPANCY_URL = "/api/v1/slots/occupancy";
const SLOTS_URL = "/api/v1/slots";
const RESERVATIONS_URL = "/api/v1/reservations";

const tomorrow = dayFromToday(1);
const dayAfter = dayFromToday(2);
const dayWithoutSlots = dayFromToday(30);

// Seed, tomorrow: 16 seats per slot (tables 4+4+6+2); 12:00 has bookings 1 (2 seats) and 2 (6+1),
// 13:00 has none, 19:30 has booking 3 (4 seats).
const SLOT_12 = { date: tomorrow, start_time: "12:00", duration: 60, total_seats: 16, available_seats: 7, bookedSeats: 9, menu: ALPINE_MENU };
const SLOT_13 = { date: tomorrow, start_time: "13:00", duration: 60, total_seats: 16, available_seats: 16, bookedSeats: 0, menu: ALPINE_MENU };
const SLOT_1930 = { date: tomorrow, start_time: "19:30", duration: 90, total_seats: 16, available_seats: 12, bookedSeats: 4, menu: DINNER_MENU };
const TOMORROW_OCCUPANCY = [SLOT_12, SLOT_13, SLOT_1930];

type Agent = Awaited<ReturnType<typeof loginAs>>;

describe("GET /api/v1/slots/occupancy", () => {
    let hiker: Agent;
    let employee: Agent;
    let warden: Agent;

    // Each role logs in once: sessions live in memory and survive the reset before each test.
    // The in-memory database starts empty, so it is seeded once here for the accounts to exist.
    beforeAll(async () => {
        resetTestDatabase();
        hiker = await loginAs(MARIO);
        employee = await loginAs(EMPLOYEE);
        warden = await loginAs(WARDEN);
    });

    beforeEach(() => {
        resetTestDatabase();
    });

    /** Mario books a slot of tomorrow; the setup must succeed before the test asserts anything. */
    const hikerBooks = async (slot: string, partySize: number): Promise<void> => {
        const res = await hiker.post(RESERVATIONS_URL).send({ date: tomorrow, slot, partySize });
        expect(res.status).toBe(201);
    };

    describe("access", () => {
        it("answers 401 to a visitor", async () => {
            const res = await request(app).get(OCCUPANCY_URL).query({ date: tomorrow });

            expect(res.status).toBe(401);
            expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
        });

        it("answers 403 to a hiker", async () => {
            const res = await hiker.get(OCCUPANCY_URL).query({ date: tomorrow });

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
        });

        it("shows the employee the booked and remaining seats of every slot of the requested day", async () => {
            const res = await employee.get(OCCUPANCY_URL).query({ date: tomorrow });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(TOMORROW_OCCUPANCY);
        });

        it("shows the warden the occupancy of the requested day, counting a staff booking", async () => {
            const res = await warden.get(OCCUPANCY_URL).query({ date: dayAfter });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([
                { date: dayAfter, start_time: "12:00", duration: 60, total_seats: 16, available_seats: 13, bookedSeats: 3, menu: null },
            ]);
        });
    });

    describe("validation of date", () => {
        it("answers 400 when the date is missing", async () => {
            const res = await employee.get(OCCUPANCY_URL);

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        });

        it("answers 400 when the date is not formatted YYYY-MM-DD", async () => {
            const res = await employee.get(OCCUPANCY_URL).query({ date: "31-10-2026" });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        });

        it("answers 400 when the date is not a real day", async () => {
            const res = await employee.get(OCCUPANCY_URL).query({ date: "2026-02-30" });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        });
    });

    describe("behaviour", () => {
        it("a new booking adds its party size to the booked seats and removes it from the remaining ones", async () => {
            await hikerBooks("13:00", 3);

            const res = await employee.get(OCCUPANCY_URL).query({ date: tomorrow });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([
                SLOT_12,
                { ...SLOT_13, available_seats: 13, bookedSeats: 3 },
                SLOT_1930,
            ]);
        });

        it("still lists a full slot, which GET /slots no longer shows", async () => {
            await hikerBooks("13:00", 16);

            const res = await employee.get(OCCUPANCY_URL).query({ date: tomorrow });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([
                SLOT_12,
                { ...SLOT_13, available_seats: 0, bookedSeats: 16 },
                SLOT_1930,
            ]);

            const publicSlots = await request(app).get(SLOTS_URL).query({ date: tomorrow });
            expect(publicSlots.status).toBe(200);
            expect(publicSlots.body.map((s: { start_time: string }) => s.start_time)).toEqual(["12:00", "19:30"]);
        });

        it("returns an empty list for a day without slots", async () => {
            const res = await employee.get(OCCUPANCY_URL).query({ date: dayWithoutSlots });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([]);
        });
    });
});
