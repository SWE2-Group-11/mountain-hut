import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { clearInbox, emailsTo } from "../fake-mail-sender";
import {
    resetTestDatabase, dayFromToday, huTime, loginAs,
    MARIO, LAURA, EMPLOYEE, WARDEN, ALPINE_MENU, DINNER_MENU,
} from "../helpers";

/*
 * Change a booking (MH-06): PATCH /api/v1/reservations/:reservationId. The result is read back through
 * GET /api/v1/reservations, whose own tests are in reservation-list.integration.test.ts.
 * Everything is real (session, route, validation, controller, DAO, SQL, transaction, in-memory database) except
 * the SMTP transport: notifications/mail-sender is replaced by the in-memory fake, so no email leaves the test.
 *
 * Seed (reset before every test). Every slot has tables T1 = 4, T2 = 4, T3 = 6, T4 = 2 seats.
 *  - booking 1: Mario, D1 12:00, T4 x 2 (party 2), no requirements
 *  - booking 2: Laura, D1 12:00, T1 x 1 + T3 x 6 (party 7), 2 requirements
 *  - booking 3: Mario, D1 19:30, T1 x 4 (party 4), 1 requirement
 *  - booking 4: temporary hiker (made by staff), D2 12:00, T2 x 3
 * Free seats: D1 12:00 = 7 (T1 3, T2 4) | D1 13:00 = 16 | D1 19:30 = 12 (T2 4, T3 6, T4 2) | D2 12:00 = 13
 *
 * The seed bookings are tomorrow, so with the real clock they are always less than 48 hours away and cannot
 * be changed. Most tests therefore fake the clock to NOW = yesterday 08:00 in the hut's time zone:
 * D1 12:00 is then about 52 hours away and every seed booking can be changed.
 * Each role logs in once (beforeAll), on the real clock: the sessions survive the database reset.
 */
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const RESERVATIONS_URL = "/api/v1/reservations";
const SLOTS_URL = "/api/v1/slots";

// Computed once with the real clock: a faked clock would otherwise shift dayFromToday
const yesterday = dayFromToday(-1);
const D1 = dayFromToday(1);
const D2 = dayFromToday(2);
const D4 = dayFromToday(4);

// "Now" for most tests: every seed booking is more than 48 hours away and every slot more than 2 hours away
const NOW = huTime(yesterday, "08:00");

type Requirement = { hasAllergies: boolean; details: string };

let mario: TestAgent;
let laura: TestAgent;
let employee: TestAgent;
let warden: TestAgent;

/** Freezes the clock (the sessions were opened on the real clock). */
const setNow = (at: Date = NOW) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
};

/** The reservation as the hiker sees it in GET /reservations, or undefined if it is not listed. */
const reservationOf = async (hiker: TestAgent, id: number) => {
    const res = await hiker.get(RESERVATIONS_URL);
    return res.body.find((r: { id: number }) => r.id === id);
};

const availableSeats = async (date: string, slot: string): Promise<number | undefined> => {
    const res = await request(app).get(SLOTS_URL).query({ date });
    return res.body.find((s: { start_time: string }) => s.start_time === slot)?.available_seats;
};

/**
 * Through the API: the employee adds a slot on D4 at 12:00 (T1 = 4 seats) and Mario books 2 seats there.
 * Used when a test needs a booking far in the future and a slot close to "now". Call it on the real clock.
 * @returns The id of the new booking.
 */
const addFarBooking = async (): Promise<number> => {
    expect((await employee.post(SLOTS_URL).send({
        date: D4, startTime: "12:00", endTime: "13:00", tables: [{ tableNumber: 1, seats: 4 }],
    })).status).toBe(201);
    const booked = await mario.post(RESERVATIONS_URL).send({ date: D4, slot: "12:00", partySize: 2 });
    expect(booked.status).toBe(201);
    // Wait for the booking confirmation, so it does not leak into the next test
    await vi.waitFor(() => expect(emailsTo(MARIO)).toHaveLength(1));
    return booked.body.id;
};

/**
 * Waits until the change email for this booking reference reaches the hiker, then checks it is the only email.
 * Change emails go out in order after each response, so an email wrongly sent by a change refused
 * earlier in the test would already be in the inbox by then.
 */
const expectOnlyChangeEmail = async (to: string, reference: string) => {
    await vi.waitFor(() =>
        expect(emailsTo(to).map((m) => m.subject)).toContain(`Booking changed: ${reference}`));
    expect(emailsTo(to)).toHaveLength(1);
};

const LAURA_REQUIREMENTS: Requirement[] = [
    { hasAllergies: true, details: "1 vegan, peanut allergy" },
    { hasAllergies: false, details: "2 vegetarians" },
];
const SHELLFISH: Requirement[] = [{ hasAllergies: true, details: "1 shellfish allergy" }];

// The seed bookings as GET /reservations shows them
const BOOKING_1 = {
    id: 1, date: D1, slot: "12:00", partySize: 2,
    seatings: [{ table_number: 4, assigned_seats: 2 }], requirements: [], menu: ALPINE_MENU,
};
const BOOKING_2 = {
    id: 2, date: D1, slot: "12:00", partySize: 7,
    seatings: [{ table_number: 1, assigned_seats: 1 }, { table_number: 3, assigned_seats: 6 }],
    requirements: LAURA_REQUIREMENTS, menu: ALPINE_MENU,
};
const BOOKING_3 = {
    id: 3, date: D1, slot: "19:30", partySize: 4,
    seatings: [{ table_number: 1, assigned_seats: 4 }], requirements: SHELLFISH, menu: DINNER_MENU,
};

/** Booking 1 is exactly as in the seed. */
const expectBooking1Unchanged = async () => {
    expect(await reservationOf(mario, 1)).toEqual(BOOKING_1);
};

beforeAll(async () => {
    resetTestDatabase();
    mario = await loginAs(MARIO);
    laura = await loginAs(LAURA);
    employee = await loginAs(EMPLOYEE);
    warden = await loginAs(WARDEN);
});

beforeEach(() => {
    clearInbox();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("PATCH /api/v1/reservations/:reservationId", () => {
    beforeEach(() => {
        resetTestDatabase();
    });

    describe("access control", () => {
        // The role check runs before the 48-hour rule, so the refused roles can target Mario's seed booking 1
        it("a visitor gets 401 and the booking is unchanged", async () => {
            const res = await request(app).patch(`${RESERVATIONS_URL}/1`).send({ partySize: 1 });

            expect(res.status).toBe(401);
            expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
            await expectBooking1Unchanged();
        });

        it("a hiker changes his booking and gets the change email", async () => {
            // Mario's booking 10 days ahead: far enough (more than 48 hours) to be changed
            const farDay = dayFromToday(10);
            expect((await employee.post(SLOTS_URL).send({
                date: farDay, startTime: "12:00", endTime: "13:30", tables: [{ tableNumber: 1, seats: 4 }],
            })).status).toBe(201);
            const booked = await mario.post(RESERVATIONS_URL).send({ date: farDay, slot: "12:00", partySize: 2 });
            expect(booked.status).toBe(201);
            expect(booked.body.id).toBe(5); // the seed has bookings 1-4
            await vi.waitFor(() => expect(emailsTo(MARIO)).toHaveLength(1));

            const res = await mario.patch(`${RESERVATIONS_URL}/5`).send({ partySize: 3 });

            expect(res.status).toBe(200);
            expect((await reservationOf(mario, 5)).partySize).toBe(3);
            await vi.waitFor(() => expect(emailsTo(MARIO)).toHaveLength(2));
            const email = emailsTo(MARIO)[1];
            expect(email.subject).toBe("Booking changed: MH-000005");
            expect(email.text).toContain("Your booking has been changed");
            expect(email.text).toContain("Party size: 3 people");
        });

        it("an employee gets 403 and the booking is unchanged", async () => {
            const res = await employee.patch(`${RESERVATIONS_URL}/1`).send({ partySize: 1 });

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
            await expectBooking1Unchanged();
        });

        it("a warden gets 403 and the booking is unchanged", async () => {
            const res = await warden.patch(`${RESERVATIONS_URL}/1`).send({ partySize: 1 });

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
            await expectBooking1Unchanged();
        });

        it("answers 403 when the booking belongs to another hiker", async () => {
            // Laura must not change Mario's booking. The clock is set so the same request
            // from Mario would be accepted: the only reason for the refusal is the owner.
            setNow();

            const res = await laura.patch(`${RESERVATIONS_URL}/1`).send({ partySize: 1 });

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.stringMatching(/another user/) });
            await expectBooking1Unchanged();
        });

        it("answers 403 for a booking made by staff for a temporary hiker", async () => {
            // Booking 4 has no hiker account (no owner id), so no hiker owns it: a missing owner
            // must not be read as "anyone may change it".
            setNow();

            const res = await mario.patch(`${RESERVATIONS_URL}/4`).send({ partySize: 1 });

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
            expect(await availableSeats(D2, "12:00")).toBe(13);
        });

        it("answers 404 for a reservation that does not exist", async () => {
            // An unknown id must be reported as "not found", not as a server error.
            setNow();

            const res = await mario.patch(`${RESERVATIONS_URL}/999`).send({ partySize: 1 });

            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 404, name: expect.any(String), message: "Reservation not found" });
        });
    });

    describe("validation (400)", () => {
        it.each([
            ["0", "0"],
            ["not a whole number", "1.5"],
        ])("rejects a reservation id that is %s", async (_label, id) => {
            // The route checks the id in the URL before the controller: only a positive whole number is an id.

            const res = await mario.patch(`${RESERVATIONS_URL}/${id}`).send({ partySize: 1 });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.stringMatching(/^reservationId/) });
        });

        it("rejects an empty body", async () => {
            // A change with nothing to change is a client mistake.

            const res = await mario.patch(`${RESERVATIONS_URL}/1`).send({});

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.stringMatching(/At least one field/) });
        });

        it.each([
            ["a party size of 0", "partySize", { partySize: 0 }],
            ["a party size that is not a whole number", "partySize", { partySize: 2.5 }],
            ["a date with a wrong format", "date", { date: "2026/12/01" }],
            ["a date that does not exist", "date", { date: "2026-02-30" }],
            ["a time that does not exist", "slot", { slot: "25:00" }],
            ["a requirement without the allergy flag", "requirements", { requirements: [{ details: "1 vegan" }] }],
            ["a requirement without details", "requirements", { requirements: [{ hasAllergies: true }] }],
            ["a requirement whose details are only spaces", "requirements", { requirements: [{ hasAllergies: true, details: "   " }] }],
        ])("rejects %s", async (_label, field, body) => {
            // Each field is checked with the same rules as when booking (MH-01, MH-05). The clock is set
            // so that the change would otherwise be allowed: the only reason for the refusal is the field.
            setNow();

            const res = await mario.patch(`${RESERVATIONS_URL}/1`).send(body);

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.stringMatching(new RegExp(`^${field}`)) });
            await expectBooking1Unchanged();
        });
    });

    describe("changing only the requirements", () => {
        it("replaces the whole list of requirements", async () => {
            // api.md says a new list replaces the old one. The old "shellfish" entry must disappear.
            setNow();
            const requirements = [
                { hasAllergies: true, details: "1 peanut allergy" },
                { hasAllergies: false, details: "2 vegetarians" },
            ];
            const expected = { ...BOOKING_3, requirements };

            const res = await mario.patch(`${RESERVATIONS_URL}/3`).send({ requirements });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(expected);
            expect(await reservationOf(mario, 3)).toEqual(expected);
            expect(await reservationOf(laura, 2)).toEqual(BOOKING_2); // other bookings are not touched
        });

        it("trims the spaces around the details", async () => {
            // The same cleaning as when booking, so "  1 vegan  " is saved as "1 vegan".
            setNow();
            const requirements = [{ hasAllergies: false, details: "1 vegan" }];

            const res = await mario
                .patch(`${RESERVATIONS_URL}/3`)
                .send({ requirements: [{ hasAllergies: false, details: "  1 vegan  " }] });

            expect(res.status).toBe(200);
            expect(res.body.requirements).toEqual(requirements);
            expect((await reservationOf(mario, 3)).requirements).toEqual(requirements);
        });

        it("removes every requirement when an empty list is sent", async () => {
            // An empty list is the way to say "no requirements any more".
            setNow();

            const res = await mario.patch(`${RESERVATIONS_URL}/3`).send({ requirements: [] });

            expect(res.status).toBe(200);
            expect(res.body.requirements).toEqual([]);
            expect((await reservationOf(mario, 3)).requirements).toEqual([]);
        });
    });

    describe("changing the party size in the same slot", () => {
        it("seats the party again when the extra people do not fit at its tables", async () => {
            // Mario's T4 is full, so the party of 4 is seated like a new booking:
            // the smallest single table with 4 free seats is T2.
            setNow();

            const res = await mario.patch(`${RESERVATIONS_URL}/1`).send({ partySize: 4 });

            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ partySize: 4, seatings: [{ table_number: 2, assigned_seats: 4 }] });
            expect(await reservationOf(mario, 1)).toMatchObject({
                partySize: 4, seatings: [{ table_number: 2, assigned_seats: 4 }],
            });
            expect(await availableSeats(D1, "12:00")).toBe(5);
        });

        it("seats a smaller party again with the MH-01 rules, even if it still fits at its table", async () => {
            // MH-06 clarification: any party size change is a new booking. Mario's 4 people at T1 (19:30)
            // become 2: the smallest table with 2 free seats is T4, so the party moves there.
            // The requirements are not sent, so they stay as they were.
            setNow();

            const res = await mario.patch(`${RESERVATIONS_URL}/3`).send({ partySize: 2 });

            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ partySize: 2, seatings: [{ table_number: 4, assigned_seats: 2 }] });
            expect(await reservationOf(mario, 3)).toEqual({
                ...BOOKING_3, partySize: 2, seatings: [{ table_number: 4, assigned_seats: 2 }],
            });
            expect(await availableSeats(D1, "19:30")).toBe(14);
        });

        it("seats the whole party again when only some of the extra people fit at its tables", async () => {
            // Laura goes from 7 to 11. Only 7 seats are free besides hers, so the party fits only if her
            // own seats are released first; it is then seated again on the fewest tables.
            setNow();
            const seatings = [
                { table_number: 3, assigned_seats: 6 },
                { table_number: 1, assigned_seats: 4 },
                { table_number: 2, assigned_seats: 1 },
            ];

            const res = await laura.patch(`${RESERVATIONS_URL}/2`).send({ partySize: 11 });

            expect(res.status).toBe(200);
            expect(res.body.partySize).toBe(11);
            expect(res.body.seatings).toHaveLength(3);
            expect(res.body.seatings).toEqual(expect.arrayContaining(seatings));
            const listed = await reservationOf(laura, 2);
            expect(listed.partySize).toBe(11);
            expect(listed.seatings).toHaveLength(3);
            expect(listed.seatings).toEqual(expect.arrayContaining(seatings));
            expect(await availableSeats(D1, "12:00")).toBe(3);
        });

        it("refuses a bigger party when there is no room, changes nothing and sends no email", async () => {
            // Atomicity. The code deletes Laura's seats before it knows the new party does not fit
            // (14 seats, 15 people); the transaction must put them back and keep the requirements too.
            setNow();

            const res = await laura.patch(`${RESERVATIONS_URL}/2`).send({ partySize: 15, requirements: [] });

            expect(res.status).toBe(409);
            expect(res.body).toEqual({ code: 409, name: expect.any(String), message: expect.stringMatching(/no longer available/) });
            expect(await reservationOf(laura, 2)).toEqual(BOOKING_2);
            expect(await availableSeats(D1, "12:00")).toBe(7);
            // A change that succeeds afterwards: its email must be the only one Laura gets
            expect((await laura.patch(`${RESERVATIONS_URL}/2`).send({ requirements: [] })).status).toBe(200);
            await expectOnlyChangeEmail(LAURA, "MH-000002");
        });
    });

    describe("moving to another slot", () => {
        it("moves the booking to another time with room", async () => {
            // The old seats must be freed and the new ones taken, both visible in GET /slots.
            setNow();
            const expected = {
                ...BOOKING_1, slot: "13:00", seatings: [{ table_number: 4, assigned_seats: 2 }],
            };

            const res = await mario.patch(`${RESERVATIONS_URL}/1`).send({ slot: "13:00" });

            expect(res.status).toBe(200);
            expect(res.body).toEqual(expected);
            expect(await reservationOf(mario, 1)).toEqual(expected);
            expect(await availableSeats(D1, "12:00")).toBe(9);
            expect(await availableSeats(D1, "13:00")).toBe(14);
        });

        it("moves the booking to another day and keeps the time", async () => {
            // When only the date is sent, the time stays 12:00. On D2 the smallest table with 2 free seats is T4.
            setNow();
            const expected = { date: D2, slot: "12:00", seatings: [{ table_number: 4, assigned_seats: 2 }], menu: null };

            const res = await mario.patch(`${RESERVATIONS_URL}/1`).send({ date: D2 });

            expect(res.status).toBe(200);
            expect(res.body).toMatchObject(expected);
            expect(await reservationOf(mario, 1)).toMatchObject(expected);
            expect(await availableSeats(D2, "12:00")).toBe(11);
            expect(await availableSeats(D1, "12:00")).toBe(9);
        });

        it("refuses a move to a slot where the hiker already has a booking", async () => {
            // MH-01 allows one booking per hiker per slot; Mario already has booking 3 at 19:30.
            setNow();

            const res = await mario.patch(`${RESERVATIONS_URL}/1`).send({ slot: "19:30" });

            expect(res.status).toBe(409);
            expect(res.body).toEqual({ code: 409, name: expect.any(String), message: expect.stringMatching(/already have a reservation/) });
            await expectBooking1Unchanged();
            expect(await availableSeats(D1, "19:30")).toBe(12);
        });

        it("answers 404 for a time that is not a slot", async () => {
            // api.md: a requested slot that does not exist is 404 for PATCH.
            setNow();

            const res = await mario.patch(`${RESERVATIONS_URL}/1`).send({ slot: "15:00" });

            expect(res.status).toBe(404);
            expect(res.body).toEqual({ code: 404, name: expect.any(String), message: expect.stringMatching(/requested slot does not exist/) });
            await expectBooking1Unchanged();
        });
    });

    describe("time rules (hut time zone)", () => {
        it("refuses a change less than 48 hours before the slot and sends no email", async () => {
            // D1 12:00 is about 46 hours away (47 if a daylight saving change falls in between).
            // The exact boundary is unit-tested in isChangeOpen.
            setNow(huTime(yesterday, "14:00"));

            const res = await mario
                .patch(`${RESERVATIONS_URL}/1`)
                .send({ requirements: [{ hasAllergies: false, details: "1 vegan" }] });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.stringMatching(/48 hours/) });
            await expectBooking1Unchanged();
            // Back to a time when the change is allowed: its email must be the only one Mario gets
            setNow();
            expect((await mario.patch(`${RESERVATIONS_URL}/1`).send({ requirements: [] })).status).toBe(200);
            await expectOnlyChangeEmail(MARIO, "MH-000001");
        });

        it("refuses a move to a slot starting in less than 2 hours", async () => {
            // The MH-01 cutoff also applies to the new slot. The booking on D4 is far away
            // (so it may change), but D1 13:00 starts in 1 hour 30 minutes.
            const id = await addFarBooking();
            setNow(huTime(D1, "11:30"));
            const before = await reservationOf(mario, id);
            expect(before).toMatchObject({ date: D4, slot: "12:00" });

            const res = await mario.patch(`${RESERVATIONS_URL}/${id}`).send({ date: D1, slot: "13:00" });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
            expect(await reservationOf(mario, id)).toEqual(before);
        });
    });
});
