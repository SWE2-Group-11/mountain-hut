import { expect, vi } from "vitest";
import type TestAgent from "supertest/lib/agent";
import request from "supertest";
import { DateTime } from "luxon";
import { app } from "../app";
import { db, resetDatabase } from "../database/database";
import { HUT_TIMEZONE } from "../config/config";
import { inbox } from "./fake-mail-sender";

export const PASSWORD = "password";
export const MARIO = "mario@mountainhut.test";
export const LAURA = "laura@mountainhut.test";
export const EMPLOYEE = "employee@mountainhut.test";
export const WARDEN = "warden@mountainhut.test";
export const NEW_HIKER = "new.hiker@mountainhut.test";

// Expected Markdown from the slot rows in fixtures/seed.sql.
export const ALPINE_MENU = `**Alpine Menu**
- Barley soup
- Polenta with mushrooms
- *Apple strudel*`;
export const DINNER_MENU = `**Dinner Menu**
- Starters
  - Cured meats and cheese board
- Main course
  - Venison stew with polenta
  - *Vegetarian*: spinach dumplings
- Blueberry tart`;

/** Drops, recreates and seeds the in-memory database (the seed is relative to "today"). */
export const resetTestDatabase = (): void => resetDatabase();

/** The seed creates slots from tomorrow: YYYY-MM-DD, same way SQLite computes "localtime +1 day". */
export const dayFromToday = (days: number): string =>
    DateTime.now().plus({ days }).toISODate()!;

/** A Date for the given wall-clock time of a day in the hut timezone. */
export const huTime = (date: string, time: string): Date =>
    DateTime.fromISO(`${date}T${time}`, { zone: HUT_TIMEZONE }).toJSDate();

/** Returns a supertest agent that keeps the session cookie after logging in. */
export const loginAs = async (email: string) => {
    const agent = request.agent(app);
    const res = await agent.post("/api/v1/session").send({ email, password: PASSWORD });
    if (res.status !== 201) {
        throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return agent;
};

export const createHikerWithoutBookings = (email: string = NEW_HIKER): void => {
    const { lastInsertRowid } = db.prepare(
        `INSERT INTO account (email, password_salt, password_hash)
         SELECT ?, password_salt, password_hash FROM account WHERE email = ?`
    ).run(email, MARIO);
    db.prepare(
        `INSERT INTO hiker (account_id, full_name, mobile_number) VALUES (?, 'New Hiker', '+39 300 000 0000')`
    ).run(lastInsertRowid);
};

/**
 * Proves that the requests made before it sent no email: the NEW_HIKER agent books `date` at 13:00
 * (party of 1), and the inbox must then hold only that confirmation. Emails are sent in request order
 * (setImmediate is FIFO), so once it has arrived, any earlier email would already be in the inbox.
 * The 13:00 slot of `date` must have a free seat, and NEW_HIKER no booking in it.
 */
export const expectOnlyNextConfirmation = async (newHiker: TestAgent, date: string): Promise<void> => {
    expect((await newHiker.post("/api/v1/reservations").send({ date, slot: "13:00", partySize: 1 })).status).toBe(201);
    await vi.waitFor(() => expect(inbox.map((message) => message.to)).toContain(NEW_HIKER));
    expect(inbox.map((message) => message.to)).toEqual([NEW_HIKER]);
};

/** The ErrorDTO body of an error response. */
export const errorBody = (code: number) => ({ code, name: expect.any(String), message: expect.any(String) });

/** The free seats of a slot, as GET /slots shows them, or undefined if the slot does not exist. */
export const availableSeats = async (date: string, slot: string): Promise<number | undefined> => {
    const res = await request(app).get("/api/v1/slots").query({ date });
    return res.body.find((s: { start_time: string }) => s.start_time === slot)?.available_seats;
};
