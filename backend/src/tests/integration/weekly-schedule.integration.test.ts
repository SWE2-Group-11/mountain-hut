import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { DateTime } from "luxon";
import { app } from "../../app";
import { db } from "../../database/database";
import { HUT_TIMEZONE } from "../../config/config";
import { EMPLOYEE, loginAs, MARIO, resetTestDatabase, WARDEN } from "../helpers";
import { clearInbox, inbox } from "../fake-mail-sender";

// Integration tests of "Repeat weekly schedule": the real app (routes, validation, controller, DAO)
// on the in-memory database, filled with the seed. Nothing is mocked except the mail sender,
// replaced by the shared fake because the hiker bookings made here send a confirmation email
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const COPY_WEEK = "/api/v1/slots/copy-week";
const SLOTS = "/api/v1/slots";
const CONFIGURATIONS = "/api/v1/slots/configurations";
const RESERVATIONS = "/api/v1/reservations";

/** Monday (YYYY-MM-DD) of the hut week `offset` weeks from the current one. */
const week = (offset: number): string =>
    DateTime.now().setZone(HUT_TIMEZONE).startOf("week").plus({ weeks: offset }).toISODate()!;

/** The day `days` days after the given date (YYYY-MM-DD). */
const dayOf = (date: string, days: number): string => DateTime.fromISO(date).plus({ days }).toISODate()!;

// The seed only has slots tomorrow and the day after, so they fall in week(0) or week(1).
// The source week is last week: copying a past week forward is the usual case.
const SOURCE = week(-1);
const TARGET = week(5);
const OTHER_TARGET = week(6);

type Table = { tableNumber: number; seats: number };
type ScheduledSlot = { day: number; startTime: string; endTime: string; tables: Table[] };

const TWO_TABLES: Table[] = [
    { tableNumber: 1, seats: 4 },
    { tableNumber: 2, seats: 6 },
];
const ONE_TABLE: Table[] = [{ tableNumber: 1, seats: 8 }];

/** Creates a slot through the API, as the employee does (POST /slots also accepts past days). */
const createSlot = async (date: string, startTime: string, endTime: string, tables = TWO_TABLES): Promise<void> => {
    const res = await employee.post(SLOTS).send({ date, startTime, endTime, tables });
    expect(res.status).toBe(201);
};

/**
 * Adds a booking straight to the database, seated at one table of a slot.
 * Raw insert: the source week is past, and POST /reservations refuses bookings for past slots.
 */
const insertBooking = (date: string, startTime: string, tableNumber: number, seats: number): void => {
    const { lastInsertRowid } = db.prepare("INSERT INTO booking (hiker_id, status) VALUES (NULL, 'confirmed')").run();
    db.prepare(
        `INSERT INTO seated_at (booking_id, slot_date, slot_start_time, table_number, assigned_seats)
         VALUES (?, ?, ?, ?, ?)`
    ).run(lastInsertRowid, date, startTime, tableNumber, seats);
};

/** The source schedule: Monday lunch, Wednesday dinner and a Sunday breakfast at the end of the week. */
const createSourceWeek = async (): Promise<void> => {
    await createSlot(SOURCE, "12:00", "13:00");
    await createSlot(dayOf(SOURCE, 2), "19:30", "21:00");
    await createSlot(dayOf(SOURCE, 6), "08:00", "08:30", ONE_TABLE);
};

const SOURCE_SCHEDULE: ScheduledSlot[] = [
    { day: 0, startTime: "12:00", endTime: "13:00", tables: TWO_TABLES },
    { day: 2, startTime: "19:30", endTime: "21:00", tables: TWO_TABLES },
    { day: 6, startTime: "08:00", endTime: "08:30", tables: ONE_TABLE },
];

/** A snapshot of every schedule and booking row, to prove that a refused request changed nothing. */
const snapshot = () => ({
    slots: db.prepare<[], { date: string }>("SELECT * FROM slot ORDER BY date, start_time").all(),
    tables: db.prepare<[], { slot_date: string }>(
        "SELECT * FROM slot_table ORDER BY slot_date, slot_start_time, table_number"
    ).all(),
    seats: db.prepare("SELECT * FROM seated_at ORDER BY booking_id, slot_date, slot_start_time, table_number").all(),
    bookings: db.prepare("SELECT * FROM booking ORDER BY id").all(),
});

const COPY = { sourceWeekStart: SOURCE, targetWeekStarts: [TARGET] };

let employee: TestAgent;
let hiker: TestAgent;
let warden: TestAgent;

/** The slots and tables of a week as GET /slots/configurations shows them, in time order, with the day as an offset from its Monday. */
const scheduleOf = async (weekStart: string): Promise<ScheduledSlot[]> => {
    const res = await employee.get(CONFIGURATIONS).query({ from: weekStart, to: dayOf(weekStart, 6), limit: 100 });
    expect(res.status).toBe(200);
    const monday = DateTime.fromISO(weekStart);
    return (res.body as (ScheduledSlot & { date: string })[])
        .map(({ date, startTime, endTime, tables }) => ({
            day: DateTime.fromISO(date).diff(monday, "days").days, startTime, endTime, tables,
        }))
        .reverse();
};

beforeAll(async () => {
    // The DB may still be empty here; sessions survive the resets below
    resetTestDatabase();
    employee = await loginAs(EMPLOYEE);
    hiker = await loginAs(MARIO);
    warden = await loginAs(WARDEN);
});

beforeEach(() => {
    resetTestDatabase();
    clearInbox();
});

describe("POST /slots/copy-week - access by role", () => {
    beforeEach(() => createSourceWeek());

    it("a visitor gets 401 and the target week stays empty", async () => {
        const res = await request(app).post(COPY_WEEK).send(COPY);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
        expect(await scheduleOf(TARGET)).toEqual([]);
    });

    it("a hiker gets 403 and the target week stays empty", async () => {
        const res = await hiker.post(COPY_WEEK).send(COPY);

        expect(res.status).toBe(403);
        expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
        expect(await scheduleOf(TARGET)).toEqual([]);
    });

    it("an employee copies the source week into the target week", async () => {
        const res = await employee.post(COPY_WEEK).send(COPY);

        expect(res.status).toBe(201);
        expect(await scheduleOf(TARGET)).toEqual(SOURCE_SCHEDULE);
    });

    it("a warden copies the source week into the target week", async () => {
        const res = await warden.post(COPY_WEEK).send(COPY);

        expect(res.status).toBe(201);
        expect(await scheduleOf(TARGET)).toEqual(SOURCE_SCHEDULE);
    });
});

describe("POST /slots/copy-week - copying a week", () => {
    beforeEach(() => createSourceWeek());

    it("copies every slot on the same weekday, with the same times and tables, and answers with the slots copied into each week", async () => {
        const res = await employee.post(COPY_WEEK).send({ sourceWeekStart: SOURCE, targetWeekStarts: [TARGET, OTHER_TARGET] });

        expect(res.status).toBe(201);
        expect(res.body).toEqual({ sourceWeekStart: SOURCE, targetWeekStarts: [TARGET, OTHER_TARGET], slotsPerWeek: 3 });
        expect(await scheduleOf(TARGET)).toEqual(SOURCE_SCHEDULE);
        expect(await scheduleOf(OTHER_TARGET)).toEqual(SOURCE_SCHEDULE);
    });

    // Which days are copied, and where, is decided in SQL by the schedule DAO (no unit tests): these stay here
    it("copies into weeks that are not consecutive, leaving the weeks in between empty", async () => {
        // Why: only non-consecutive targets catch a copy that fills every week from the first target to the last
        const res = await employee.post(COPY_WEEK).send({ sourceWeekStart: SOURCE, targetWeekStarts: [week(3), week(8)] });

        expect(res.status).toBe(201);
        expect(await scheduleOf(week(3))).toEqual(SOURCE_SCHEDULE);
        expect(await scheduleOf(week(8))).toEqual(SOURCE_SCHEDULE);
        for (const between of [week(4), week(5), week(6), week(7)]) {
            expect(await scheduleOf(between)).toEqual([]);
        }
    });

    it("leaves the source week and its bookings untouched", async () => {
        // Why: catches a replace step that clears the source week, or its bookings, instead of the target
        insertBooking(SOURCE, "12:00", 2, 5);
        // Read from the DB: the source week is past, so no endpoint shows its bookings
        const seatsBefore = db.prepare("SELECT * FROM seated_at ORDER BY booking_id, table_number").all();

        const res = await employee.post(COPY_WEEK).send(COPY);

        expect(res.status).toBe(201);
        expect(await scheduleOf(SOURCE)).toEqual(SOURCE_SCHEDULE);
        expect(db.prepare("SELECT * FROM seated_at ORDER BY booking_id, table_number").all()).toEqual(seatsBefore);
    });

    it("copies only the slots from Monday to Sunday of the source week", async () => {
        // The Sunday before and the Monday after the source week
        await createSlot(dayOf(SOURCE, -1), "18:00", "19:00");
        await createSlot(dayOf(SOURCE, 7), "07:00", "08:00");

        const res = await employee.post(COPY_WEEK).send(COPY);

        expect(res.body.slotsPerWeek).toBe(3);
        expect(await scheduleOf(TARGET)).toEqual(SOURCE_SCHEDULE);
        // The weeks around the target: nothing landed on the Sunday before or the Monday after it
        expect(await scheduleOf(dayOf(TARGET, -7))).toEqual([]);
        expect(await scheduleOf(dayOf(TARGET, 7))).toEqual([]);
    });

    it("never copies the bookings: every seat of the copied slots is free for the hikers", async () => {
        insertBooking(SOURCE, "12:00", 2, 5);
        insertBooking(dayOf(SOURCE, 2), "19:30", 1, 4);

        await employee.post(COPY_WEEK).send(COPY);

        // The public endpoint of the booking page, no login
        expect((await request(app).get(SLOTS).query({ date: TARGET })).body).toEqual([
            { date: TARGET, start_time: "12:00", duration: 60, total_seats: 10, available_seats: 10, menu: null },
        ]);
    });

    it("leaves the seeded slots and bookings of the other weeks untouched", async () => {
        // Read from the DB: no endpoint lists every slot and booking, past ones included
        const before = snapshot();

        await employee.post(COPY_WEEK).send(COPY);

        const after = snapshot();
        const outsideTarget = (date: string) => date < TARGET || date >= dayOf(TARGET, 7);
        expect(after.slots.filter((slot) => outsideTarget(slot.date))).toEqual(before.slots);
        expect(after.tables.filter((table) => outsideTarget(table.slot_date))).toEqual(before.tables);
        expect(after.seats).toEqual(before.seats);
        expect(after.bookings).toEqual(before.bookings);
    });
});

describe("POST /slots/copy-week - a target week that already has a schedule", () => {
    beforeEach(() => createSourceWeek());

    it("replaces the whole schedule of a target week without bookings", async () => {
        // Same time as a source slot but other tables, and a slot the source does not have
        await createSlot(TARGET, "12:00", "14:00", ONE_TABLE);
        await createSlot(dayOf(TARGET, 4), "13:00", "14:00", [{ tableNumber: 7, seats: 2 }]);

        const res = await employee.post(COPY_WEEK).send(COPY);

        expect(res.status).toBe(201);
        expect(await scheduleOf(TARGET)).toEqual(SOURCE_SCHEDULE);
    });

    it("answers 409 when a target week has reservations, and copies nothing into any target", async () => {
        // OTHER_TARGET has its own schedule and a reservation made by a hiker; TARGET is empty
        await createSlot(dayOf(OTHER_TARGET, 3), "13:00", "14:00", ONE_TABLE);
        const booked = await hiker.post(RESERVATIONS).send({ date: dayOf(OTHER_TARGET, 3), slot: "13:00", partySize: 3 });
        expect(booked.status).toBe(201);
        await vi.waitFor(() => expect(inbox).toHaveLength(1));
        const before = snapshot();

        const res = await employee.post(COPY_WEEK).send({ sourceWeekStart: SOURCE, targetWeekStarts: [TARGET, OTHER_TARGET] });

        expect(res.status).toBe(409);
        expect(res.body).toEqual({ code: 409, name: expect.any(String), message: expect.any(String) });
        expect(snapshot()).toEqual(before);
    });
});

describe("POST /slots/copy-week - a source week with nothing to copy", () => {
    it("answers 404 and copies nothing, leaving the existing target schedule in place", async () => {
        await createSlot(TARGET, "12:00", "13:00");
        const before = snapshot();

        const res = await employee.post(COPY_WEEK).send({ sourceWeekStart: week(10), targetWeekStarts: [TARGET] });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ code: 404, name: expect.any(String), message: expect.any(String) });
        expect(snapshot()).toEqual(before);
    });
});

describe("POST /slots/copy-week - invalid requests", () => {
    beforeEach(() => createSourceWeek());

    it.each([
        { case: "the source week is missing", body: { targetWeekStarts: [TARGET] } },
        { case: "the source week is not a Monday", body: { sourceWeekStart: dayOf(SOURCE, 1), targetWeekStarts: [TARGET] } },
        { case: "the source week is not YYYY-MM-DD", body: { sourceWeekStart: SOURCE.split("-").reverse().join("/"), targetWeekStarts: [TARGET] } },
        { case: "the source week is not a real date", body: { sourceWeekStart: "2030-02-30", targetWeekStarts: [TARGET] } },
        { case: "the target weeks are missing", body: { sourceWeekStart: SOURCE } },
        { case: "there is no target week", body: { sourceWeekStart: SOURCE, targetWeekStarts: [] } },
        { case: "a target week is not a Monday", body: { sourceWeekStart: SOURCE, targetWeekStarts: [TARGET, dayOf(OTHER_TARGET, 6)] } },
        { case: "a target week is not YYYY-MM-DD", body: { sourceWeekStart: SOURCE, targetWeekStarts: [TARGET.split("-").reverse().join("/")] } },
        { case: "a target week is not a real date", body: { sourceWeekStart: SOURCE, targetWeekStarts: [TARGET, "2030-02-30"] } },
        { case: "a target week is repeated", body: { sourceWeekStart: SOURCE, targetWeekStarts: [TARGET, TARGET] } },
        { case: "the source week is also a target", body: { sourceWeekStart: SOURCE, targetWeekStarts: [TARGET, SOURCE] } },
        {
            case: "there are more than 52 target weeks",
            body: { sourceWeekStart: SOURCE, targetWeekStarts: Array.from({ length: 53 }, (_, i) => week(i + 2)) },
        },
    ])("answers 400 and copies nothing when $case", async ({ body }) => {
        const before = snapshot();

        const res = await employee.post(COPY_WEEK).send(body);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        expect(snapshot()).toEqual(before);
    });

    it("accepts exactly 52 target weeks", async () => {
        const targets = Array.from({ length: 52 }, (_, i) => week(i + 2));

        const res = await employee.post(COPY_WEEK).send({ sourceWeekStart: SOURCE, targetWeekStarts: targets });

        expect(res.status).toBe(201);
        expect(res.body.targetWeekStarts).toEqual(targets);
        expect(await scheduleOf(targets[51])).toEqual(SOURCE_SCHEDULE);
    });

    it("answers 400 for the current week as a target, and copies into none of the targets", async () => {
        // Where the current week ends in the hut time zone is covered by the controller unit tests
        const before = snapshot();

        const res = await employee.post(COPY_WEEK).send({ sourceWeekStart: SOURCE, targetWeekStarts: [TARGET, week(0)] });

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        expect(snapshot()).toEqual(before);
    });
});
