import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { db } from "../../database/database";
import {
    availableSeats, dayFromToday, errorBody, huTime, loginAs, resetTestDatabase,
    MARIO, LAURA, EMPLOYEE, WARDEN,
} from "../helpers";
import { clearInbox, emailsTo, inbox } from "../fake-mail-sender";

vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

/*
 * Change a reservation by the staff (story MH-13) - integration tests.
 * Requirement: an employee or the warden changes the day, time, party size, requirements or tables of any
 * reservation until its slot starts; the hiker of a registered reservation is told by email.
 * The hiker's own change (MH-06, with its 48 hours and 2 hours rules) is tested in change-booking.integration.test.ts.
 * The result is read back with GET /api/v1/reservations/:reservationId, a staff route that also answers for
 * a temporary hiker (its own tests are in reservation-list.integration.test.ts).
 *
 * Seed (reset before every test). Every slot has tables T1 = 4, T2 = 4, T3 = 6, T4 = 2 seats.
 *  - reservation 1: Mario, D1 12:00, T4 x 2 (party 2)
 *  - reservation 2: Laura, D1 12:00, T1 x 1 + T3 x 6 (party 7)
 *  - reservation 3: Mario, D1 19:30, T1 x 4 (party 4)
 *  - reservation 4: temporary hiker (no account), D2 12:00, T2 x 3
 * Free seats: D1 12:00 = 7 (T1 3, T2 4) | D1 13:00 = 16 | D1 19:30 = 12 | D2 12:00 = 13.
 *
 * The seed reservations are tomorrow, less than 48 hours away on the real clock: the staff can change them all
 * the same. Tests that need another "now" freeze the clock in the hut time zone; the sessions were opened on the
 * real clock and survive it.
 */

const RESERVATIONS_URL = "/api/v1/reservations";
const D1 = dayFromToday(1);
const D2 = dayFromToday(2);

let laura: TestAgent;
let employee: TestAgent;
let warden: TestAgent;

/** Freezes the clock (the sessions were opened on the real clock). */
const setNow = (at: Date) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
};

/** The reservation as the staff read it, whoever the hiker is. */
const reservationOf = async (id: number) => {
    const res = await employee.get(`${RESERVATIONS_URL}/${id}`);
    expect(res.status).toBe(200);
    return res.body;
};

/** The subjects of the emails sent to an address, in order. */
const subjectsTo = (email: string) => emailsTo(email).map((message) => message.subject);

/**
 * Waits for the change email of a reservation, then checks it is the only email sent. Emails go out in the order of
 * the requests, so an email wrongly sent by a refused change earlier in the test would already be in the inbox.
 */
const expectOnlyChangeEmail = async (to: string, reference: string) => {
    await vi.waitFor(() => expect(subjectsTo(to)).toContain(`Booking changed: ${reference}`));
    expect(inbox).toHaveLength(1);
};

/** Proves that the requests made before it sent no email: reservation 3 is changed and its email is the only one. */
const expectNoEarlierEmail = async () => {
    expect((await employee.patch(`${RESERVATIONS_URL}/3`).send({ partySize: 3 })).status).toBe(200);
    await expectOnlyChangeEmail(MARIO, "MH-000003");
};

// Each role logs in once: sessions survive the reset before each test.
beforeAll(async () => {
    resetTestDatabase();
    laura = await loginAs(LAURA);
    employee = await loginAs(EMPLOYEE);
    warden = await loginAs(WARDEN);
});

beforeEach(() => {
    resetTestDatabase();
    clearInbox();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("PATCH /api/v1/reservations/:reservationId by the staff", () => {
    describe("access", () => {
        it("answers 401 to a visitor and changes nothing", async () => {
            const res = await request(app).patch(`${RESERVATIONS_URL}/1`).send({ partySize: 1 });

            expect(res.status).toBe(401);
            expect(res.body).toEqual(errorBody(401));
            expect((await reservationOf(1)).partySize).toBe(2);
        });

        it("answers 403 to a hiker changing the reservation of another hiker", async () => {
            const res = await laura.patch(`${RESERVATIONS_URL}/1`).send({ partySize: 1 });

            expect(res.status).toBe(403);
            expect((await reservationOf(1)).partySize).toBe(2);
        });

        it.each([
            ["an employee", () => employee],
            ["the warden", () => warden],
        ])("%s changes the reservation of a hiker less than 48 hours before its slot", async (_role, agent) => {
            // Tomorrow's reservation is less than 48 hours away: a hiker could not change it, the staff can
            const res = await agent().patch(`${RESERVATIONS_URL}/1`).send({ partySize: 3 });

            expect(res.status).toBe(200);
            expect((await reservationOf(1)).partySize).toBe(3);
        });
    });

    describe("changing the party size", () => {
        it("seats the party again, frees the old seats and tells the hiker by email", async () => {
            const res = await employee.patch(`${RESERVATIONS_URL}/1`).send({ partySize: 4 });

            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ id: 1, date: D1, slot: "12:00", partySize: 4 });
            expect(res.body.seatings.reduce((sum: number, s: { assigned_seats: number }) => sum + s.assigned_seats, 0)).toBe(4);
            expect(await reservationOf(1)).toMatchObject({ partySize: 4, seatings: res.body.seatings });
            // 7 free seats + the 2 released - the 4 taken
            expect(await availableSeats(D1, "12:00")).toBe(5);
            await expectOnlyChangeEmail(MARIO, "MH-000001");
            expect(emailsTo(MARIO)[0].text).toContain("Party size: 4 people");
        });

        it("refuses a party that does not fit, keeps the reservation as it was and sends no email", async () => {
            // Only 7 + 2 seats could ever be free at D1 12:00
            const res = await employee.patch(`${RESERVATIONS_URL}/1`).send({ partySize: 10 });

            expect(res.status).toBe(409);
            expect(res.body).toEqual(errorBody(409));
            expect(await reservationOf(1)).toMatchObject({ partySize: 2, seatings: [{ table_number: 4, assigned_seats: 2 }] });
            expect(await availableSeats(D1, "12:00")).toBe(7);
            await expectNoEarlierEmail();
        });
    });

    describe("moving to another slot", () => {
        it("moves the reservation to another time of the same day", async () => {
            const res = await warden.patch(`${RESERVATIONS_URL}/1`).send({ slot: "13:00" });

            expect(res.status).toBe(200);
            expect(await reservationOf(1)).toMatchObject({ date: D1, slot: "13:00", partySize: 2 });
            expect(await availableSeats(D1, "12:00")).toBe(9);
            expect(await availableSeats(D1, "13:00")).toBe(14);
            await expectOnlyChangeEmail(MARIO, "MH-000001");
            expect(emailsTo(MARIO)[0].text).toContain("Time slot: 13:00");
        });

        it("moves the reservation to another day and keeps the time", async () => {
            const res = await employee.patch(`${RESERVATIONS_URL}/1`).send({ date: D2 });

            expect(res.status).toBe(200);
            expect(await reservationOf(1)).toMatchObject({ date: D2, slot: "12:00" });
            expect(await availableSeats(D1, "12:00")).toBe(9);
            expect(await availableSeats(D2, "12:00")).toBe(11);
        });

        it("moves the reservation to a slot that starts in less than 2 hours", async () => {
            // 11:30 at the hut: the 13:00 slot is 1 hour 30 minutes away, which a hiker could not choose
            setNow(huTime(D1, "11:30"));

            const res = await employee.patch(`${RESERVATIONS_URL}/3`).send({ slot: "13:00" });

            expect(res.status).toBe(200);
            expect(await reservationOf(3)).toMatchObject({ date: D1, slot: "13:00", partySize: 4 });
        });

        it("refuses a slot where the hiker already has a reservation, and changes nothing", async () => {
            // Mario has reservation 1 at D1 12:00
            const res = await employee.patch(`${RESERVATIONS_URL}/3`).send({ slot: "12:00" });

            expect(res.status).toBe(409);
            expect(res.body).toEqual({ ...errorBody(409), message: expect.stringMatching(/already has a reservation/) });
            expect(await reservationOf(3)).toMatchObject({ slot: "19:30", partySize: 4 });
            expect(await availableSeats(D1, "12:00")).toBe(7);
        });

        it("answers 404 for a time that is not a slot, and changes nothing", async () => {
            const res = await employee.patch(`${RESERVATIONS_URL}/1`).send({ slot: "16:45" });

            expect(res.status).toBe(404);
            expect(res.body).toEqual({ ...errorBody(404), message: "The requested slot does not exist" });
            expect(await reservationOf(1)).toMatchObject({ slot: "12:00" });
        });
    });

    describe("a slot that has started", () => {
        it("refuses to change a reservation whose slot has started, and sends no email", async () => {
            // 12:30 at the hut: the 12:00 slot of reservation 1 has started
            setNow(huTime(D1, "12:30"));

            const res = await employee.patch(`${RESERVATIONS_URL}/1`).send({ partySize: 3 });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ ...errorBody(400), message: "The original slot has already started" });
            expect((await reservationOf(1)).partySize).toBe(2);
            await expectNoEarlierEmail();
        });

        it("refuses to move a reservation to a slot that has started", async () => {
            setNow(huTime(D1, "12:30"));

            const res = await employee.patch(`${RESERVATIONS_URL}/3`).send({ slot: "12:00" });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ ...errorBody(400), message: "The requested slot has already started" });
            expect(await reservationOf(3)).toMatchObject({ slot: "19:30" });
        });
    });

    describe("a hiker without an account", () => {
        it("changes the reservation of a temporary hiker and sends no email", async () => {
            const res = await employee.patch(`${RESERVATIONS_URL}/4`).send({ partySize: 5 });

            expect(res.status).toBe(200);
            expect(await reservationOf(4)).toMatchObject({ partySize: 5, hikerId: null });
            await expectNoEarlierEmail();
        });
    });

    describe("changing the requirements", () => {
        it("replaces the whole list, trims the details and tells the hiker", async () => {
            const res = await employee.patch(`${RESERVATIONS_URL}/3`).send({
                requirements: [{ hasAllergies: true, details: "  1 person: nut allergy  " }],
            });

            expect(res.status).toBe(200);
            expect(res.body.requirements).toEqual([{ hasAllergies: true, details: "1 person: nut allergy" }]);
            expect((await reservationOf(3)).requirements).toEqual([{ hasAllergies: true, details: "1 person: nut allergy" }]);
            await expectOnlyChangeEmail(MARIO, "MH-000003");
        });

        it("removes every requirement when an empty list is sent", async () => {
            expect((await employee.patch(`${RESERVATIONS_URL}/3`).send({ requirements: [] })).status).toBe(200);
            expect((await reservationOf(3)).requirements).toEqual([]);
        });
    });

    describe("choosing the tables", () => {
        it("seats the party at the chosen table", async () => {
            const res = await employee.patch(`${RESERVATIONS_URL}/1`).send({
                seatings: [{ table_number: 2, assigned_seats: 2 }],
            });

            expect(res.status).toBe(200);
            expect(res.body.seatings).toEqual([{ table_number: 2, assigned_seats: 2 }]);
            expect((await reservationOf(1)).seatings).toEqual([{ table_number: 2, assigned_seats: 2 }]);
        });

        it.each([
            ["the seats do not add up to the party size", [{ table_number: 2, assigned_seats: 1 }]],
            ["a table is not in the slot", [{ table_number: 9, assigned_seats: 2 }]],
            ["the same table is given twice", [{ table_number: 2, assigned_seats: 1 }, { table_number: 2, assigned_seats: 1 }]],
            ["more tables are used than needed", [{ table_number: 2, assigned_seats: 1 }, { table_number: 4, assigned_seats: 1 }]],
        ])("refuses the tables when %s, and keeps the reservation as it was", async (_label, seatings) => {
            const res = await employee.patch(`${RESERVATIONS_URL}/1`).send({ seatings });

            expect(res.status).toBe(400);
            expect((await reservationOf(1)).seatings).toEqual([{ table_number: 4, assigned_seats: 2 }]);
            expect(await availableSeats(D1, "12:00")).toBe(7);
        });

        it("refuses a table without enough free seats with 409, and keeps the reservation as it was", async () => {
            // Reservation 2 holds T3 x 6: no seat is free there. The party of 2 would have to take them
            const res = await employee.patch(`${RESERVATIONS_URL}/1`).send({
                seatings: [{ table_number: 3, assigned_seats: 2 }],
            });

            expect(res.status).toBe(409);
            expect((await reservationOf(1)).seatings).toEqual([{ table_number: 4, assigned_seats: 2 }]);
        });
    });

    describe("a reservation that cannot be changed", () => {
        it("answers 404 for a reservation that does not exist", async () => {
            const res = await employee.patch(`${RESERVATIONS_URL}/999`).send({ partySize: 1 });

            expect(res.status).toBe(404);
            expect(res.body).toEqual({ ...errorBody(404), message: "Reservation not found" });
        });

        it("answers 409 for a reservation that is on the waiting list", async () => {
            // No route puts a reservation on the waiting list yet: it is written in the database, as a waiting
            // request holds no seats (Laura waits for D1 13:00)
            const { lastInsertRowid } = db.prepare("INSERT INTO booking (hiker_id, status) VALUES (4, 'waiting')").run();
            db.prepare(
                "INSERT INTO is_waiting_for (booking_id, slot_date, slot_start_time, party_size) VALUES (?, ?, '13:00', 2)"
            ).run(lastInsertRowid, D1);

            const res = await employee.patch(`${RESERVATIONS_URL}/${lastInsertRowid}`).send({ partySize: 1 });

            expect(res.status).toBe(409);
            expect(res.body).toEqual({ ...errorBody(409), message: "Only confirmed reservations can be changed" });
        });
    });

    describe("validation (400)", () => {
        it.each([
            ["a reservation id of 0", "/0", "reservationId", { partySize: 1 }],
            ["a reservation id that is not a whole number", "/1.5", "reservationId", { partySize: 1 }],
            ["an empty body", "/1", "At least one field", {}],
            ["a party size of 0", "/1", "partySize", { partySize: 0 }],
            ["a date with a wrong format", "/1", "date", { date: "2026/12/01" }],
            ["a time that does not exist", "/1", "slot", { slot: "25:00" }],
            ["an empty list of tables", "/1", "seatings", { seatings: [] }],
            ["a requirement without details", "/1", "requirements", { requirements: [{ hasAllergies: true }] }],
        ])("rejects %s", async (_label, id, start, body) => {
            const res = await employee.patch(`${RESERVATIONS_URL}${id}`).send(body);

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ ...errorBody(400), message: expect.stringMatching(new RegExp(start)) });
            expect((await reservationOf(1)).partySize).toBe(2);
        });
    });
});