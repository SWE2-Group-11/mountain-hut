import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { db } from "../../database/database";
import { clearInbox, inbox } from "../fake-mail-sender";
import {
    resetTestDatabase, dayFromToday, huTime, loginAs, createHikerWithoutBookings,
    MARIO, EMPLOYEE, NEW_HIKER,
} from "../helpers";

/*
 * MH-07 Reserve for a hiker - integration tests.
 * The HTTP app, sessions, validation, controllers, DAOs and SQLite are real.
 * Only the SMTP transport is replaced by the shared in-memory inbox:
 * staff bookings must not send any confirmation email.
 *
 * Every test starts from the seed: tomorrow at 13:00 is empty, with tables
 * T1 = 4, T2 = 4, T3 = 6 and T4 = 2 (16 seats in total).
 */
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const RESERVATIONS_URL = "/api/v1/reservations";
const ACCOUNTS_URL = "/api/v1/accounts";
const SESSION_URL = "/api/v1/session";
const EMAIL = "story7@mountainhut.test";
const REGISTERED = {
    mode: "registered",
    fullname: "Anna Test",
    mobile_number: "+39 333 7654321",
    email: EMAIL,
};

const accountId = (email: string): number =>
    db.prepare<[string], { id: number }>("SELECT id FROM account WHERE email = ?").get(email)!.id;

// Compare actual rows, not just their counts: rejected requests must also
// leave existing bookings, seat assignments and account details untouched.
const databaseState = () => ({
    accounts: db.prepare("SELECT * FROM account ORDER BY id").all(),
    hikers: db.prepare("SELECT * FROM hiker ORDER BY account_id").all(),
    bookings: db.prepare("SELECT * FROM booking ORDER BY id").all(),
    guests: db.prepare("SELECT * FROM temporary_hiker ORDER BY booking_id").all(),
    seats: db.prepare("SELECT * FROM seated_at ORDER BY booking_id, slot_date, slot_start_time, table_number").all(),
    requirements: db.prepare("SELECT * FROM dietary_requirement ORDER BY id").all(),
});

const errorBody = (code: number) => ({ code, name: expect.any(String), message: expect.any(String) });

describe("Reserve for a hiker - integration", () => {
    let tomorrow: string;
    let staff: TestAgent;
    let newHiker: TestAgent;
    const book = (hiker: object, partySize = 2) => ({ date: tomorrow, slot: "13:00", partySize, hiker });

    beforeAll(async () => {
        resetTestDatabase();
        createHikerWithoutBookings();
        staff = await loginAs(EMPLOYEE);
        newHiker = await loginAs(NEW_HIKER);
    });

    beforeEach(() => {
        resetTestDatabase();
        createHikerWithoutBookings();
        tomorrow = dayFromToday(1);
        clearInbox();
    });

    afterEach(() => vi.useRealTimers());

    describe("access and validation", () => {
        it("answers 400, rather than 403, when staff omit the required hiker", async () => {
            const before = databaseState();

            const res = await staff.post(RESERVATIONS_URL)
                .send({ date: tomorrow, slot: "13:00", partySize: 2 });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: "BadRequestError", message: expect.any(String) });
            expect(databaseState()).toEqual(before);
        });

        it.each([
            { label: "an unknown mode", hiker: { mode: "guest", fullname: "Paolo Test" } },
            { label: "an existing hiker without hikerId", hiker: { mode: "existing" } },
            { label: "an existing hiker with hikerId 0", hiker: { mode: "existing", hikerId: 0 } },
            { label: "an existing hiker with a non-integer hikerId", hiker: { mode: "existing", hikerId: 1.5 } },
            { label: "a temporary hiker without fullname", hiker: { mode: "temporary" } },
            { label: "a temporary hiker with a fullname of only spaces", hiker: { mode: "temporary", fullname: "  " } },
            {
                label: "a temporary hiker with a mobile_number of only spaces",
                hiker: { mode: "temporary", fullname: "Paolo Test", mobile_number: "  " },
            },
            { label: "a new hiker without fullname", hiker: { ...REGISTERED, fullname: undefined } },
            { label: "a new hiker with a fullname of only spaces", hiker: { ...REGISTERED, fullname: "  " } },
            { label: "a new hiker without mobile_number", hiker: { ...REGISTERED, mobile_number: undefined } },
            { label: "a new hiker with a mobile_number of only spaces", hiker: { ...REGISTERED, mobile_number: "  " } },
            { label: "a new hiker without email", hiker: { ...REGISTERED, email: undefined } },
            { label: "a new hiker with an invalid email", hiker: { ...REGISTERED, email: "not-an-email" } },
            { label: "a new hiker with notes of 201 characters", hiker: { ...REGISTERED, notes: "a".repeat(201) } },
            {
                label: "a new hiker with an emergency_contact of 201 characters",
                hiker: { ...REGISTERED, emergency_contact: "a".repeat(201) },
            },
            // api.md: "no other fields are accepted in a staff request"
            { label: "a hiker with a field its mode does not define", hiker: { ...REGISTERED, password: "chosen-by-staff" } },
        ])("rejects $label without saving anything", async ({ hiker }) => {
            const before = databaseState();

            const res = await staff.post(RESERVATIONS_URL).send(book(hiker));

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
            expect(databaseState()).toEqual(before);
        });
    });

    describe("existing and temporary hikers", () => {
        it("stores the booking, seats and dietary requirements together", async () => {
            const hikerId = accountId(NEW_HIKER);
            const requirements = [{ hasAllergies: true, details: "1 peanut allergy" }];

            const res = await staff.post(RESERVATIONS_URL).send({
                ...book({ mode: "existing", hikerId }), requirements,
            });

            expect(res.status).toBe(201);
            expect(res.body).toEqual({
                id: expect.any(Number), date: tomorrow, slot: "13:00", partySize: 2,
                hikerId, seatings: [{ table_number: 4, assigned_seats: 2 }], requirements,
            });
            const mine = await newHiker.get(RESERVATIONS_URL);
            expect(mine.status).toBe(200);
            expect(mine.body).toMatchObject([{
                id: res.body.id, date: tomorrow, slot: "13:00", partySize: 2,
                seatings: res.body.seatings, requirements,
            }]);
        });

        it("stores a temporary guest with only a name, without creating an account", async () => {
            const res = await staff.post(RESERVATIONS_URL).send(book({ mode: "temporary", fullname: "Paolo Test" }));

            expect(res.status).toBe(201);
            expect(res.body.hikerId).toBeNull();
            expect(res.body).not.toHaveProperty("initialPassword");
            const found = await staff.get(ACCOUNTS_URL).query({ name: "Paolo Test" });
            expect(found.body).toEqual([{
                id: null, bookingId: res.body.id, fullname: "Paolo Test",
                mobile_number: null, email: null, hasAccount: false,
            }]);
        });

        it("stores the optional mobile number of a temporary guest, who can then be found by phone", async () => {
            const res = await staff.post(RESERVATIONS_URL)
                .send(book({ mode: "temporary", fullname: "Paolo Test", mobile_number: "+39 333 1112223" }));

            expect(res.status).toBe(201);
            const found = await staff.get(ACCOUNTS_URL).query({ phone: "+39 333 1112223" });
            expect(found.body).toEqual([{
                id: null, bookingId: res.body.id, fullname: "Paolo Test",
                mobile_number: "+39 333 1112223", email: null, hasAccount: false,
            }]);
        });
    });

    describe("new hiker accounts", () => {
        it("creates an account with a full profile and a usable initial password", async () => {
            const optional = { notes: "Arrives by bike", emergency_contact: "Luca +39 333 0000000" };

            const res = await staff.post(RESERVATIONS_URL).send(book({ ...REGISTERED, ...optional }));

            expect(res.status).toBe(201);
            expect(res.body.initialPassword).toEqual(expect.any(String));
            expect(res.body).not.toHaveProperty("password_hash");
            expect(res.body).not.toHaveProperty("password_salt");
            // No endpoint returns the notes and the emergency contact of a hiker.
            expect(db.prepare("SELECT notes, emergency_contact FROM hiker WHERE account_id = ?").get(res.body.hikerId))
                .toEqual(optional);

            // Authentication verifies the returned password against the stored hash.
            const hiker = request.agent(app);
            const login = await hiker.post(SESSION_URL).send({ email: EMAIL, password: res.body.initialPassword });
            expect(login.status).toBe(201);
            expect(login.body).toMatchObject({ id: res.body.hikerId, role: "hiker", must_change_password: true });
            const changed = await hiker.put(`${ACCOUNTS_URL}/current/password`)
                .send({ current_password: res.body.initialPassword, new_password: "a-new-password" });
            expect(changed.status).toBe(200);
            const mine = await hiker.get(RESERVATIONS_URL);
            expect(mine.body).toMatchObject([{ id: res.body.id, seatings: [{ table_number: 4, assigned_seats: 2 }] }]);
        });

        // The staff email catches a duplicate check that only looks at hiker profiles.
        it.each([MARIO, EMPLOYEE])("rejects the already registered email %s without writes", async (email) => {
            const before = databaseState();

            const res = await staff.post(RESERVATIONS_URL).send(book({ ...REGISTERED, email: ` ${email.toUpperCase()} ` }));

            expect(res.status).toBe(409);
            expect(res.body).toEqual(errorBody(409));
            expect(databaseState()).toEqual(before);
        });
    });

    describe("capacity and transactions", () => {
        // Staff bookings check this rule on their own code path (createStaffReservation), not the hiker one
        it("rejects a second booking in the same slot without changing the first", async () => {
            const body = book({ mode: "existing", hikerId: accountId(NEW_HIKER) });
            expect((await staff.post(RESERVATIONS_URL).send(body)).status).toBe(201);
            const before = (await newHiker.get(RESERVATIONS_URL)).body;

            const res = await staff.post(RESERVATIONS_URL).send(body);

            expect(res.status).toBe(409);
            expect(res.body).toEqual(errorBody(409));
            expect((await newHiker.get(RESERVATIONS_URL)).body).toEqual(before);
        });

        it("saves nothing, not even the new account, on missing capacity", async () => {
            const before = databaseState();

            // There are only 16 seats. Account creation happens before allocation:
            // this checks the rollback of the nested transactions.
            const res = await staff.post(RESERVATIONS_URL).send({
                ...book(REGISTERED, 17), requirements: [{ hasAllergies: false, details: "2 vegetarians" }],
            });

            expect(res.status).toBe(409);
            expect(res.body).toEqual(errorBody(409));
            expect(databaseState()).toEqual(before);
        });

        it("rejects an existing hiker id belonging to a staff account", async () => {
            const before = databaseState();

            const res = await staff.post(RESERVATIONS_URL).send(book({ mode: "existing", hikerId: accountId(EMPLOYEE) }));

            expect(res.status).toBe(404);
            expect(res.body).toEqual(errorBody(404));
            expect(databaseState()).toEqual(before);
        });

        it("rejects an existing hiker id that belongs to no account", async () => {
            const before = databaseState();

            const res = await staff.post(RESERVATIONS_URL).send(book({ mode: "existing", hikerId: 9999 }));

            expect(res.status).toBe(404);
            expect(res.body).toEqual(errorBody(404));
            expect(databaseState()).toEqual(before);
        });

        it("rejects a nonexistent slot before creating an account", async () => {
            const before = databaseState();

            const res = await staff.post(RESERVATIONS_URL).send({ ...book(REGISTERED), slot: "15:00" });

            expect(res.status).toBe(404);
            expect(res.body).toEqual(errorBody(404));
            expect(databaseState()).toEqual(before);
        });
    });

    describe("staff booking window", () => {
        // Fake only Date: HTTP/session timers keep running normally.
        it("accepts a booking 30 minutes before the start, inside the hiker cutoff", async () => {
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(new Date(huTime(tomorrow, "13:00").getTime() - 30 * 60 * 1000));

            const res = await staff.post(RESERVATIONS_URL).send(book({ mode: "existing", hikerId: accountId(NEW_HIKER) }));

            expect(res.status).toBe(201);
            const mine = await newHiker.get(RESERVATIONS_URL);
            expect(mine.body).toMatchObject([{ id: res.body.id, date: tomorrow, slot: "13:00" }]);
        });

        it("rejects a booking 30 minutes after the start without saving anything", async () => {
            const before = databaseState();
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(new Date(huTime(tomorrow, "13:00").getTime() + 30 * 60 * 1000));

            const res = await staff.post(RESERVATIONS_URL).send(book(REGISTERED));

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
            expect(databaseState()).toEqual(before);
        });
    });

    describe("confirmation email", () => {
        it("sends no email for a staff booking", async () => {
            const res = await staff.post(RESERVATIONS_URL).send(book({ mode: "existing", hikerId: accountId(MARIO) }));
            expect(res.status).toBe(201);

            // Emails are sent in request order: once the confirmation of a later hiker
            // booking has arrived, an email of the staff booking would be there too.
            expect((await newHiker.post(RESERVATIONS_URL).send(book({}, 1))).status).toBe(201);
            await vi.waitFor(() => expect(inbox.map((message) => message.to)).toContain(NEW_HIKER));
            expect(inbox.map((message) => message.to)).toEqual([NEW_HIKER]);
        });
    });
});
