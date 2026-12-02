import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { db } from "../../database/database";
import { dayFromToday, EMPLOYEE, loginAs, MARIO, resetTestDatabase, WARDEN } from "../helpers";

// Integration tests of "Define slot capacity": the real app (routes, validation, controllers, DAOs)
// on the in-memory database, filled with the seed. Nothing is mocked: no test here makes a booking,
// so no email is sent.

const SLOTS = "/api/v1/slots";
const CONFIGURATIONS = "/api/v1/slots/configurations";
const RESERVATIONS = "/api/v1/reservations";

// The seed has, tomorrow: 12:00-13:00, 13:00-14:00 and 19:30-21:00; the day after: 12:00-13:00.
// Every seeded slot has four tables with 4, 4, 6 and 2 seats (16 in total).
const TOMORROW = dayFromToday(1);
const AFTER_TOMORROW = dayFromToday(2);
const SEEDED_TABLES = [
    { tableNumber: 1, seats: 4 },
    { tableNumber: 2, seats: 4 },
    { tableNumber: 3, seats: 6 },
    { tableNumber: 4, seats: 2 },
];

// A day with no slot in the seed
const DAY = dayFromToday(10);
const TWO_TABLES = [
    { tableNumber: 1, seats: 4 },
    { tableNumber: 2, seats: 6 },
];
const NEW_SLOT = { date: DAY, startTime: "12:00", endTime: "13:30", tables: TWO_TABLES };

/** Adds a slot straight to the database, for the data no endpoint can create (a slot without tables). */
const insertSlot = (date: string, startTime: string, duration: number, tables: typeof SEEDED_TABLES): void => {
    db.prepare("INSERT INTO slot (date, start_time, duration) VALUES (?, ?, ?)").run(date, startTime, duration);
    for (const { tableNumber, seats } of tables) {
        db.prepare(
            "INSERT INTO slot_table (slot_date, slot_start_time, table_number, seats) VALUES (?, ?, ?, ?)"
        ).run(date, startTime, tableNumber, seats);
    }
};

const slotsOfDay = async (date: string) => (await request(app).get(SLOTS).query({ date })).body;

// Sessions live in the in-memory store and survive the database reset
let employee: TestAgent;
let hiker: TestAgent;
let warden: TestAgent;

/** The configurations of a day, as the employee reads them back: every slot with its tables. */
const configurationsOf = async (date: string) =>
    (await employee.get(CONFIGURATIONS).query({ from: date, to: date })).body;

beforeAll(async () => {
    resetTestDatabase();
    employee = await loginAs(EMPLOYEE);
    hiker = await loginAs(MARIO);
    warden = await loginAs(WARDEN);
});

beforeEach(() => {
    resetTestDatabase();
});

describe("POST /slots - access by role", () => {
    it("a visitor gets 401 and no slot is saved", async () => {
        const res = await request(app).post(SLOTS).send(NEW_SLOT);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
        expect(await configurationsOf(DAY)).toEqual([]);
    });

    it("a hiker gets 403 and no slot is saved", async () => {
        const res = await hiker.post(SLOTS).send(NEW_SLOT);

        expect(res.status).toBe(403);
        expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
        expect(await configurationsOf(DAY)).toEqual([]);
    });

    it("an employee creates the slot", async () => {
        const res = await employee.post(SLOTS).send(NEW_SLOT);

        expect(res.status).toBe(201);
        expect(await configurationsOf(DAY)).toHaveLength(1);
    });

    it("a warden creates the slot", async () => {
        const res = await warden.post(SLOTS).send(NEW_SLOT);

        expect(res.status).toBe(201);
        expect(await configurationsOf(DAY)).toHaveLength(1);
    });
});

describe("POST /slots - a slot with new tables", () => {
    it("answers 201 with the slot, its end time and the total seats", async () => {
        const res = await employee.post(SLOTS).send(NEW_SLOT);

        expect(res.status).toBe(201);
        expect(res.body).toEqual({
            date: DAY,
            startTime: "12:00",
            endTime: "13:30",
            tables: TWO_TABLES,
            totalSeats: 10,
        });
    });

    it("makes the slot visible to the hikers, with all its seats free", async () => {
        await employee.post(SLOTS).send(NEW_SLOT);

        // The public endpoint of the booking page, no login
        expect(await slotsOfDay(DAY)).toEqual([
            { date: DAY, start_time: "12:00", duration: 90, total_seats: 10, available_seats: 10, menu: null },
        ]);
    });

    it("keeps the other slots of the same day untouched", async () => {
        const before = await slotsOfDay(TOMORROW);

        await employee.post(SLOTS).send({ ...NEW_SLOT, date: TOMORROW, startTime: "22:00", endTime: "23:00" });

        const after = await slotsOfDay(TOMORROW);
        expect(after).toEqual([
            ...before,
            { date: TOMORROW, start_time: "22:00", duration: 60, total_seats: 10, available_seats: 10, menu: null },
        ]);
    });

    it("lists the tables by table number when the employee reads the configuration back", async () => {
        await employee.post(SLOTS).send({
            ...NEW_SLOT,
            tables: [
                { tableNumber: 3, seats: 2 },
                { tableNumber: 1, seats: 4 },
            ],
        });

        const res = await employee.get(CONFIGURATIONS).query({ from: DAY, to: DAY });
        expect(res.body[0].tables).toEqual([
            { tableNumber: 1, seats: 4 },
            { tableNumber: 3, seats: 2 },
        ]);
    });
});

describe("POST /slots - a slot that copies the tables of an existing one (copyFrom)", () => {
    const COPY = { date: DAY, startTime: "19:00", endTime: "20:30", copyFrom: { date: TOMORROW, startTime: "12:00" } };

    // The seeded slots all have the same tables: only a source with its own tables shows which slot is copied
    it("answers 201 with the same tables as the slot it copies", async () => {
        await employee.post(SLOTS).send(NEW_SLOT);

        const res = await employee.post(SLOTS).send({ ...COPY, copyFrom: { date: DAY, startTime: "12:00" } });

        expect(res.status).toBe(201);
        expect(res.body).toEqual({
            date: DAY,
            startTime: "19:00",
            endTime: "20:30",
            tables: TWO_TABLES,
            totalSeats: 10,
        });
    });

    it("takes the duration from the request, not from the copied slot", async () => {
        await employee.post(SLOTS).send(COPY); // the copied slot lasts 60 minutes, the new one 90

        expect((await slotsOfDay(DAY))[0]).toMatchObject({ start_time: "19:00", duration: 90 });
    });

    it("gives the new slot its own tables and leaves the copied slot as it was", async () => {
        await employee.post(SLOTS).send(COPY);

        expect((await configurationsOf(DAY))[0]).toMatchObject({ startTime: "19:00", tables: SEEDED_TABLES });
        expect((await configurationsOf(TOMORROW)).find((c: { startTime: string }) => c.startTime === "12:00")).toEqual({
            date: TOMORROW,
            startTime: "12:00",
            endTime: "13:00",
            tables: SEEDED_TABLES,
            totalSeats: 16,
        });
    });

    it("answers 404 when the slot to copy does not exist and saves nothing", async () => {
        const res = await employee.post(SLOTS).send({ ...COPY, copyFrom: { date: DAY, startTime: "08:00" } });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ code: 404, name: expect.any(String), message: expect.any(String) });
        expect(await configurationsOf(DAY)).toEqual([]);
    });

    it("answers 400 when the slot to copy has no tables and saves nothing", async () => {
        // Raw insert: POST /slots always requires at least one table, so no endpoint creates a slot without tables
        insertSlot(dayFromToday(12), "10:00", 60, []);

        const res = await employee.post(SLOTS).send({ ...COPY, copyFrom: { date: dayFromToday(12), startTime: "10:00" } });

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.stringContaining("no tables") });
        expect(await configurationsOf(DAY)).toEqual([]);
    });
});

describe("POST /slots - invalid requests", () => {
    it.each([
        { label: "a missing date", body: { ...NEW_SLOT, date: undefined } },
        { label: "a date that is not YYYY-MM-DD", body: { ...NEW_SLOT, date: "2030/12/01" } },
        { label: "a date that does not exist", body: { ...NEW_SLOT, date: "2030-02-30" } },
        { label: "a missing start time", body: { ...NEW_SLOT, startTime: undefined } },
        { label: "a start time that is not a time", body: { ...NEW_SLOT, startTime: "25:00" } },
        { label: "a missing end time", body: { ...NEW_SLOT, endTime: undefined } },
        { label: "an end time that is not a time", body: { ...NEW_SLOT, endTime: "25:00" } },
        { label: "an end time equal to the start time", body: { ...NEW_SLOT, endTime: "12:00" } },
        // MH-02: a slot starts and ends on the same day
        { label: "a slot that ends after midnight", body: { ...NEW_SLOT, startTime: "23:00", endTime: "00:30" } },
        { label: "an empty list of tables", body: { ...NEW_SLOT, tables: [] } },
        { label: "a table without a table number", body: { ...NEW_SLOT, tables: [{ seats: 4 }] } },
        { label: "a table number of 0", body: { ...NEW_SLOT, tables: [{ tableNumber: 0, seats: 4 }] } },
        { label: "a table without seats", body: { ...NEW_SLOT, tables: [{ tableNumber: 1 }] } },
        { label: "a table with 0 seats", body: { ...NEW_SLOT, tables: [{ tableNumber: 1, seats: 0 }] } },
        {
            label: "the same table number twice",
            body: {
                ...NEW_SLOT,
                tables: [
                    { tableNumber: 1, seats: 4 },
                    { tableNumber: 1, seats: 6 },
                ],
            },
        },
        {
            label: "both tables and copyFrom",
            body: { ...NEW_SLOT, copyFrom: { date: TOMORROW, startTime: "12:00" } },
        },
        {
            label: "neither tables nor copyFrom",
            body: { ...NEW_SLOT, tables: undefined },
        },
        {
            label: "a copyFrom without a date",
            body: { ...NEW_SLOT, tables: undefined, copyFrom: { startTime: "12:00" } },
        },
        {
            label: "a copyFrom date that is not YYYY-MM-DD",
            body: { ...NEW_SLOT, tables: undefined, copyFrom: { date: "2030/12/01", startTime: "12:00" } },
        },
        {
            label: "a copyFrom date that does not exist",
            body: { ...NEW_SLOT, tables: undefined, copyFrom: { date: "2030-02-30", startTime: "12:00" } },
        },
        {
            label: "a copyFrom without a start time",
            body: { ...NEW_SLOT, tables: undefined, copyFrom: { date: TOMORROW } },
        },
        {
            label: "a copyFrom start time that is not a time",
            body: { ...NEW_SLOT, tables: undefined, copyFrom: { date: TOMORROW, startTime: "25:00" } },
        },
    ])("answers 400 with the error format and saves nothing for $label", async ({ body }) => {
        const res = await employee.post(SLOTS).send(body);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        expect(await configurationsOf(DAY)).toEqual([]);
    });
});

describe("POST /slots - slots of the same day cannot overlap", () => {
    // The overlap is decided in SQL by the slot DAO, which has no unit tests: its shapes stay here.
    // Each shape of overlap: same time, start inside, end inside, the existing slot inside the new one
    it.each([
        { label: "the same time", startTime: "12:00", endTime: "13:00" },
        { label: "a start inside the existing slot", startTime: "12:30", endTime: "13:30" },
        { label: "an end inside the existing slot", startTime: "11:30", endTime: "12:30" },
        { label: "a time that contains the existing slot", startTime: "11:00", endTime: "14:00" },
    ])("answers 409 for $label and saves nothing", async ({ startTime, endTime }) => {
        const res = await employee.post(SLOTS).send({ ...NEW_SLOT, date: AFTER_TOMORROW, startTime, endTime });

        expect(res.status).toBe(409);
        expect(res.body).toEqual({ code: 409, name: expect.any(String), message: expect.stringContaining("overlaps") });
        expect(await configurationsOf(AFTER_TOMORROW)).toEqual([
            { date: AFTER_TOMORROW, startTime: "12:00", endTime: "13:00", tables: SEEDED_TABLES, totalSeats: 16 },
        ]);
    });

    // Each side of the overlap condition: the new slot ends where the existing one starts, or starts where it ends
    it.each([
        { label: "right before", startTime: "11:00", endTime: "12:00" },
        { label: "right after", startTime: "13:00", endTime: "14:00" },
    ])("accepts a slot that starts or ends where the existing one does ($label)", async ({ startTime, endTime }) => {
        const res = await employee.post(SLOTS).send({ ...NEW_SLOT, date: AFTER_TOMORROW, startTime, endTime });

        expect(res.status).toBe(201);
        expect(await configurationsOf(AFTER_TOMORROW)).toHaveLength(2);
    });

    it("accepts the same time on another day", async () => {
        const res = await employee.post(SLOTS).send({ ...NEW_SLOT, date: dayFromToday(3), startTime: "12:00", endTime: "13:00" });

        expect(res.status).toBe(201);
    });
});

describe("GET /slots/configurations - access by role", () => {
    const QUERY = { from: TOMORROW, to: TOMORROW };
    const startTimes = (body: { startTime: string }[]) => body.map((slot) => slot.startTime).sort();

    it("a visitor gets 401", async () => {
        const res = await request(app).get(CONFIGURATIONS).query(QUERY);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
    });

    it("a hiker gets 403", async () => {
        const res = await hiker.get(CONFIGURATIONS).query(QUERY);

        expect(res.status).toBe(403);
        expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
    });

    it("an employee gets the configurations of tomorrow", async () => {
        const res = await employee.get(CONFIGURATIONS).query(QUERY);

        expect(res.status).toBe(200);
        expect(startTimes(res.body)).toEqual(["12:00", "13:00", "19:30"]);
    });

    it("a warden gets the configurations of tomorrow", async () => {
        const res = await warden.get(CONFIGURATIONS).query(QUERY);

        expect(res.status).toBe(200);
        expect(startTimes(res.body)).toEqual(["12:00", "13:00", "19:30"]);
    });
});

describe("GET /slots/configurations - the setups that can be reused", () => {
    it("answers with every seeded slot, the most recent first, with its end time, tables and total seats", async () => {
        const res = await employee.get(CONFIGURATIONS);

        expect(res.status).toBe(200);
        expect(res.body).toEqual([
            { date: AFTER_TOMORROW, startTime: "12:00", endTime: "13:00", tables: SEEDED_TABLES, totalSeats: 16 },
            { date: TOMORROW, startTime: "19:30", endTime: "21:00", tables: SEEDED_TABLES, totalSeats: 16 },
            { date: TOMORROW, startTime: "13:00", endTime: "14:00", tables: SEEDED_TABLES, totalSeats: 16 },
            { date: TOMORROW, startTime: "12:00", endTime: "13:00", tables: SEEDED_TABLES, totalSeats: 16 },
        ]);
    });

    describe("limit and date range", () => {
        /** Creates 22 more slots, one a day from 20 days from today: 26 setups with the seed. */
        const create22Slots = async () => {
            for (let i = 0; i < 22; i++) {
                const res = await employee.post(SLOTS).send({ ...NEW_SLOT, date: dayFromToday(20 + i) });
                expect(res.status).toBe(201);
            }
        };

        it("returns at most 20 setups when no limit is given", async () => {
            await create22Slots();

            const res = await employee.get(CONFIGURATIONS);

            expect(res.body).toHaveLength(20);
            expect(res.body[0].date).toBe(dayFromToday(41)); // the most recent ones
        });

        it("returns as many setups as asked", async () => {
            await create22Slots();

            expect((await employee.get(CONFIGURATIONS).query({ limit: 2 })).body).toHaveLength(2);
        });

        it("accepts a limit of 100", async () => {
            await create22Slots();

            expect((await employee.get(CONFIGURATIONS).query({ limit: 100 })).body).toHaveLength(26);
        });

        it.each([
            { label: "from the day after tomorrow", query: { from: AFTER_TOMORROW }, count: 1 },
            { label: "up to tomorrow", query: { to: TOMORROW }, count: 3 },
        ])("keeps only the slots $label", async ({ query, count }) => {
            const res = await employee.get(CONFIGURATIONS).query(query);

            expect(res.status).toBe(200);
            expect(res.body).toHaveLength(count);
        });

        it.each([
            { label: "a limit of 0", query: { limit: 0 } },
            { label: "a limit above 100", query: { limit: 101 } },
            { label: "a limit that is not a whole number", query: { limit: 2.5 } },
            { label: "a start date that is not YYYY-MM-DD", query: { from: "2030/12/01" } },
            { label: "a start date that does not exist", query: { from: "2030-02-30" } },
            { label: "an end date that is not YYYY-MM-DD", query: { to: "2030/12/01" } },
            { label: "an end date that does not exist", query: { to: "2030-02-30" } },
            { label: "a start date after the end date", query: { from: AFTER_TOMORROW, to: TOMORROW } },
        ])("answers 400 for $label", async ({ query }) => {
            const res = await employee.get(CONFIGURATIONS).query(query);

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        });
    });
});

// MH-02: "the hut does not accept more customers than it can serve". The booking rules themselves are
// tested with POST /reservations; this checks only that the capacity typed here is the one enforced.
describe("the capacity the employee defines", () => {
    it("refuses a party larger than the capacity the employee defined and books nothing", async () => {
        await employee.post(SLOTS).send(NEW_SLOT); // 10 seats

        const res = await hiker.post(RESERVATIONS).send({ date: DAY, slot: "12:00", partySize: 11 });

        expect(res.status).toBe(409);
        expect(res.body).toEqual({ code: 409, name: expect.any(String), message: expect.any(String) });
        expect((await slotsOfDay(DAY))[0].available_seats).toBe(10);
    });
});
