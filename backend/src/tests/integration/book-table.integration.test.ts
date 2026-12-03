import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import {
    resetTestDatabase, dayFromToday, huTime, loginAs, createHikerWithoutBookings,
    MARIO, LAURA, NEW_HIKER, EMPLOYEE, WARDEN, ALPINE_MENU, DINNER_MENU,
} from "../helpers";
import { clearInbox } from "../fake-mail-sender";

// A hiker's booking sends a confirmation email: it lands in the in-memory inbox of the shared fake
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

/*
 * MH-01 Book a table - integration tests (GET /api/v1/slots and POST /api/v1/reservations).
 * They go through the real HTTP stack (session, role check, validation, controller, DAO)
 * and the real in-memory database.
 *
 * Mario and Laura already have a booking at 12:00 tomorrow, so the tests that book 12:00
 * use a hiker without bookings (NEW_HIKER) to avoid the "one booking per slot" rule.
 * The confirmation email is checked in booking-confirmation-email.integration.test.ts,
 * the party requirements in provide-party-requirements.integration.test.ts,
 * the session routes in session.integration.test.ts.
 *
 * Seed for every slot of tomorrow: tables of 4, 4, 6 and 2 seats (16 in total).
 *  - 12:00 already has 9 seats taken -> free: table 1 (3 seats), table 2 (4 seats) = 7
 *  - 13:00 is empty                  -> 16 free
 *  - 19:30 has table 1 full          -> 12 free
 */
const SLOTS_URL = "/api/v1/slots";
const RESERVATIONS_URL = "/api/v1/reservations";

type SlotRow = { start_time: string; available_seats: number };

const slotAt = async (date: string, time: string): Promise<SlotRow | undefined> => {
    const res = await request(app).get(SLOTS_URL).query({ date });
    return (res.body as SlotRow[]).find((s) => s.start_time === time);
};

const startTimes = (body: SlotRow[]) => body.map((slot) => slot.start_time);

const expectError = (body: unknown, code: number, message: unknown = expect.any(String)) =>
    expect(body).toEqual({ code, name: expect.any(String), message });

describe("Book a table - integration", () => {
    let tomorrow: string;
    const book = (slot: string, partySize: number, date = tomorrow) => ({ date, slot, partySize });

    let mario: TestAgent;
    let laura: TestAgent;
    let hiker: TestAgent;
    let employee: TestAgent;
    let warden: TestAgent;

    beforeAll(async () => {
        resetTestDatabase();
        createHikerWithoutBookings();
        mario = await loginAs(MARIO);
        laura = await loginAs(LAURA);
        hiker = await loginAs(NEW_HIKER);
        employee = await loginAs(EMPLOYEE);
        warden = await loginAs(WARDEN);
    });

    beforeEach(() => {
        resetTestDatabase();
        createHikerWithoutBookings();
        tomorrow = dayFromToday(1);
        clearInbox();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("GET /slots", () => {
        describe("access control", () => {
            it("a visitor gets the slots of tomorrow", async () => {
                const res = await request(app).get(SLOTS_URL).query({ date: tomorrow });

                expect(res.status).toBe(200);
                expect(startTimes(res.body)).toContain("13:00");
            });

            it("a hiker gets the slots of tomorrow", async () => {
                const res = await mario.get(SLOTS_URL).query({ date: tomorrow });

                expect(res.status).toBe(200);
                expect(startTimes(res.body)).toContain("13:00");
            });

            it("an employee gets the slots of tomorrow", async () => {
                const res = await employee.get(SLOTS_URL).query({ date: tomorrow });

                expect(res.status).toBe(200);
                expect(startTimes(res.body)).toContain("13:00");
            });

            it("a warden gets the slots of tomorrow", async () => {
                const res = await warden.get(SLOTS_URL).query({ date: tomorrow });

                expect(res.status).toBe(200);
                expect(startTimes(res.body)).toContain("13:00");
            });
        });

        it("lists the bookable slots of a day with their seats and menus", async () => {
            const res = await request(app).get(SLOTS_URL).query({ date: tomorrow });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([
                { date: tomorrow, start_time: "12:00", duration: 60, total_seats: 16, available_seats: 7, menu: ALPINE_MENU },
                { date: tomorrow, start_time: "13:00", duration: 60, total_seats: 16, available_seats: 16, menu: ALPINE_MENU },
                { date: tomorrow, start_time: "19:30", duration: 90, total_seats: 16, available_seats: 12, menu: DINNER_MENU },
            ]);
        });

        it("does not list a slot that starts in less than 2 hours", async () => {
            // 10:30 in the hut: the 12:00 slot closed at 10:00, the 13:00 slot closes at 11:00
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(huTime(tomorrow, "10:30"));

            const res = await request(app).get(SLOTS_URL).query({ date: tomorrow });

            expect(res.status).toBe(200);
            expect(startTimes(res.body)).toEqual(["13:00", "19:30"]);
        });

        it.each([
            ["a missing date", {}],
            ["a date with a wrong format", { date: "2026/12/01" }],
            ["a date that does not exist", { date: "2026-02-30" }],
        ])("answers 400 for %s", async (_label, query) => {
            const res = await request(app).get(SLOTS_URL).query(query);

            expect(res.status).toBe(400);
            expectError(res.body, 400);
        });
    });

    describe("POST /reservations", () => {
        describe("access control", () => {
            // Staff book for someone else, so the body names the hiker
            const walkIn = () => ({ ...book("13:00", 2), hiker: { mode: "temporary", fullname: "Walk-in Guest" } });

            it("a visitor gets 401 and no seat is taken", async () => {
                const res = await request(app).post(RESERVATIONS_URL).send(walkIn());

                expect(res.status).toBe(401);
                expectError(res.body, 401);
                expect((await slotAt(tomorrow, "13:00"))?.available_seats).toBe(16);
            });

            it("a hiker books for himself and sees only his own bookings", async () => {
                const before = (await mario.get(RESERVATIONS_URL)).body as { id: number }[];

                const res = await mario.post(RESERVATIONS_URL).send(book("13:00", 2));

                expect(res.status).toBe(201);
                const own = await mario.get(RESERVATIONS_URL);
                expect(own.body.map((b: { id: number }) => b.id).sort()).toEqual(
                    [...before.map((b) => b.id), res.body.id].sort()
                );
            });

            it("an employee books for a temporary guest", async () => {
                const res = await employee.post(RESERVATIONS_URL).send(walkIn());

                expect(res.status).toBe(201);
                const guest = await employee.get("/api/v1/accounts").query({ name: "Walk-in Guest" });
                expect(guest.body).toEqual([expect.objectContaining({ bookingId: res.body.id, hasAccount: false })]);
            });

            it("a warden books for a temporary guest", async () => {
                const res = await warden.post(RESERVATIONS_URL).send(walkIn());

                expect(res.status).toBe(201);
                const guest = await warden.get("/api/v1/accounts").query({ name: "Walk-in Guest" });
                expect(guest.body).toEqual([expect.objectContaining({ bookingId: res.body.id, hasAccount: false })]);
            });
        });

        it("ignores a hiker field sent by a hiker: he books for himself", async () => {
            const res = await hiker.post(RESERVATIONS_URL)
                .send({ ...book("13:00", 2), hiker: { mode: "temporary", fullname: "Someone Else" } });

            expect(res.status).toBe(201);
            const own = await hiker.get(RESERVATIONS_URL);
            expect(own.body.map((b: { id: number }) => b.id)).toEqual([res.body.id]);
            const others = await employee.get("/api/v1/accounts").query({ name: "Someone Else" });
            expect(others.body).toEqual([]);
        });

        describe("validation (400)", () => {
            it.each([
                ["a missing date", () => ({ slot: "13:00", partySize: 2 })],
                ["a date with a wrong format", () => book("13:00", 2, "2026/12/01")],
                ["a date that does not exist", () => book("13:00", 2, "2026-02-30")],
                ["a missing time", () => ({ date: tomorrow, partySize: 2 })],
                ["a time with a wrong format", () => book("25:00", 2)],
                ["a missing party size", () => ({ date: tomorrow, slot: "13:00" })],
                ["a party size of 0", () => book("13:00", 0)],
                ["a decimal party size", () => book("13:00", 1.5)],
            ])("rejects %s", async (_label, body) => {
                const res = await mario.post(RESERVATIONS_URL).send(body());

                expect(res.status).toBe(400);
                expectError(res.body, 400);
            });

            it("rejects a (date, time) that is not an existing slot", async () => {
                const res = await mario.post(RESERVATIONS_URL).send(book("15:00", 2));

                expect(res.status).toBe(400);
                expectError(res.body, 400, expect.stringMatching(/not available/i));
            });
        });

        it("rejects a booking made less than 2 hours before the slot", async () => {
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(huTime(tomorrow, "10:01")); // the 12:00 slot closed at 10:00

            const res = await hiker.post(RESERVATIONS_URL).send(book("12:00", 2));

            expect(res.status).toBe(400);
            expectError(res.body, 400, expect.stringMatching(/2 hours/));
        });

        describe("successful booking (201)", () => {
            it("returns the assigned seats and the menu of the booked slot when other slots have a different menu", async () => {
                const res = await laura.post(RESERVATIONS_URL).send(book("19:30", 2));

                expect(res.status).toBe(201);
                expect(res.body).toEqual({
                    id: expect.any(Number),
                    date: tomorrow,
                    slot: "19:30",
                    partySize: 2,
                    seatings: [{ table_number: 4, assigned_seats: 2 }], // smallest table that fits
                    requirements: [],
                    menu: DINNER_MENU,
                });
            });

            it("shares a table that already has other guests", async () => {
                // 12:00 has table 1 with 3 free seats and table 2 with 4 free seats
                const res = await hiker.post(RESERVATIONS_URL).send(book("12:00", 2));

                expect(res.status).toBe(201);
                expect(res.body.seatings).toEqual([{ table_number: 1, assigned_seats: 2 }]);
            });

            it("splits the party over the fewest tables when no single table fits", async () => {
                const res = await hiker.post(RESERVATIONS_URL).send(book("12:00", 7)); // free: 3 + 4

                expect(res.status).toBe(201);
                expect(res.body.seatings).toHaveLength(2);
                expect(res.body.seatings).toEqual(
                    expect.arrayContaining([
                        { table_number: 2, assigned_seats: 4 },
                        { table_number: 1, assigned_seats: 3 },
                    ])
                );
            });

            it("lowers only the booked slot's public availability", async () => {
                const booked = await hiker.post(RESERVATIONS_URL).send(book("13:00", 3));
                expect(booked.status).toBe(201);

                expect((await slotAt(tomorrow, "13:00"))?.available_seats).toBe(13);
                expect((await slotAt(tomorrow, "12:00"))?.available_seats).toBe(7);
                expect((await slotAt(tomorrow, "19:30"))?.available_seats).toBe(12);
            });

            it("lets two hikers share a slot until it is full, then hides it from GET /slots", async () => {
                expect((await mario.post(RESERVATIONS_URL).send(book("13:00", 10))).status).toBe(201);
                expect((await laura.post(RESERVATIONS_URL).send(book("13:00", 6))).status).toBe(201);

                expect(await slotAt(tomorrow, "13:00")).toBeUndefined();
            });
        });

        it("rejects a party larger than the free seats (409) and saves nothing", async () => {
            const res = await hiker.post(RESERVATIONS_URL).send(book("12:00", 8)); // only 7 free

            expect(res.status).toBe(409);
            expectError(res.body, 409);
            expect((await slotAt(tomorrow, "12:00"))?.available_seats).toBe(7);
        });

        it("rejects a second booking of the same hiker in a slot (409)", async () => {
            const res = await mario.post(RESERVATIONS_URL).send(book("12:00", 1)); // already booked 12:00 tomorrow

            expect(res.status).toBe(409);
            expectError(res.body, 409, expect.stringMatching(/already have a booking/i));
        });
    });
});
