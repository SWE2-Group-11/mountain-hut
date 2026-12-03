import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { db } from "../../database/database";
import { EMPLOYEE, MARIO, NEW_HIKER, PASSWORD, WARDEN, loginAs, resetTestDatabase } from "../helpers";

const ACCOUNTS_URL = "/api/v1/accounts";
const SESSION_URL = "/api/v1/session";

// Only the mandatory fields, then the full body with the optional ones
const REQUIRED = {
    fullname: "New Hiker",
    mobile_number: "+39 300 000 0000",
    email: NEW_HIKER,
    password: "S3cret-pass",
};
const BODY = {
    ...REQUIRED,
    notes: "Vegetarian",
    emergency_contact: "Anna Hiker, +39 300 111 1111",
};

type OptionalFields = { notes: string | null; emergency_contact: string | null };

const optionalFieldsByEmail = (email: string): OptionalFields | undefined =>
    db.prepare<[string], OptionalFields>(
        `SELECT h.notes, h.emergency_contact
         FROM account a JOIN hiker h ON h.account_id = a.id WHERE a.email = ?`
    ).get(email);
const accountCount = (): number =>
    (db.prepare("SELECT COUNT(*) AS n FROM account").get() as { n: number }).n;

const register = (body: object) => request(app).post(ACCOUNTS_URL).send(body);

// Logged in once: the session survives resetTestDatabase()
let employee: TestAgent;
let mario: TestAgent;
let warden: TestAgent;

beforeAll(async () => {
    resetTestDatabase();
    employee = await loginAs(EMPLOYEE);
    mario = await loginAs(MARIO);
    warden = await loginAs(WARDEN);
});

beforeEach(() => resetTestDatabase());

describe("POST /api/v1/accounts - successful registration", () => {
    // Also the visitor case of the access tests: POST /accounts is called without a session
    it("a visitor registers: 201 with the new hiker account, no password data, and the profile is stored", async () => {
        const res = await register(BODY);

        expect(res.status).toBe(201);
        expect(res.body).toEqual({
            id: expect.any(Number),
            email: NEW_HIKER,
            role: "hiker",
            must_change_password: false,
        });
        const found = await employee.get(ACCOUNTS_URL).query({ email: NEW_HIKER });
        expect(found.status).toBe(200);
        expect(found.body).toEqual([{
            id: res.body.id, bookingId: null, fullname: "New Hiker",
            mobile_number: "+39 300 000 0000", email: NEW_HIKER, hasAccount: true,
        }]);
        // No endpoint returns the notes and the emergency contact of a hiker
        expect(optionalFieldsByEmail(NEW_HIKER)).toEqual({
            notes: "Vegetarian",
            emergency_contact: "Anna Hiker, +39 300 111 1111",
        });
    });

    it("lets the new hiker log in right after registering", async () => {
        const { body: created } = await register(BODY);

        const res = await request(app).post(SESSION_URL).send({ email: NEW_HIKER, password: BODY.password });

        expect(res.status).toBe(201);
        expect(res.body).toEqual({ id: created.id, email: NEW_HIKER, role: "hiker", must_change_password: false });
    });

    it("stores the optional fields as NULL when they are omitted", async () => {
        const res = await register(REQUIRED);

        expect(res.status).toBe(201);
        expect(optionalFieldsByEmail(NEW_HIKER)).toEqual({ notes: null, emergency_contact: null });
    });

    it("trims the text fields and stores the email in lowercase", async () => {
        const res = await register({
            ...BODY,
            fullname: "  New Hiker  ",
            mobile_number: " +39 300 000 0000 ",
            email: "  New.Hiker@MountainHut.TEST ",
        });

        expect(res.status).toBe(201);
        expect(res.body.email).toBe(NEW_HIKER);
        const found = await employee.get(ACCOUNTS_URL).query({ email: NEW_HIKER });
        expect(found.status).toBe(200);
        expect(found.body).toMatchObject([{ fullname: "New Hiker", mobile_number: "+39 300 000 0000", email: NEW_HIKER }]);
    });
});

describe("POST /api/v1/accounts - email already registered", () => {
    it("returns 409 for the same email in another case, creates nothing and keeps the existing account usable", async () => {
        const before = accountCount();

        const res = await register({ ...BODY, email: "Mario@MountainHut.test" });

        expect(res.status).toBe(409);
        expect(res.body).toEqual({ code: 409, name: expect.any(String), message: expect.any(String) });
        expect(accountCount()).toBe(before);
        expect((await request(app).post(SESSION_URL).send({ email: MARIO, password: PASSWORD })).status).toBe(201);
    });
});

describe("POST /api/v1/accounts - invalid body", () => {
    it.each([
        ["fullname is missing", { ...REQUIRED, fullname: undefined }],
        ["fullname is only spaces", { ...REQUIRED, fullname: "   " }],
        ["mobile_number is missing", { ...REQUIRED, mobile_number: undefined }],
        ["mobile_number is only spaces", { ...REQUIRED, mobile_number: "   " }],
        ["email is missing", { ...REQUIRED, email: undefined }],
        ["email is not an email", { ...REQUIRED, email: "not-an-email" }],
        ["password is missing", { ...REQUIRED, password: undefined }],
        ["password is shorter than 8 characters", { ...REQUIRED, password: "1234567" }],
        ["password is longer than 128 characters", { ...REQUIRED, password: "x".repeat(129) }],
        ["notes are longer than 200 characters", { ...REQUIRED, notes: "a".repeat(201) }],
        ["emergency_contact is longer than 200 characters", { ...REQUIRED, emergency_contact: "a".repeat(201) }],
    ])("returns 400 when %s and creates nothing", async (_case, body) => {
        const before = accountCount();

        const res = await register(body);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        expect(accountCount()).toBe(before);
    });

    it("accepts notes of exactly 200 characters", async () => {
        const res = await register({ ...REQUIRED, notes: "a".repeat(200) });

        expect(res.status).toBe(201);
    });

    it("accepts an emergency_contact of exactly 200 characters", async () => {
        const res = await register({ ...REQUIRED, emergency_contact: "b".repeat(200) });

        expect(res.status).toBe(201);
    });
});

describe("POST /api/v1/accounts - access by role", () => {
    const body = (email: string) => ({ ...REQUIRED, email });

    // The visitor case is the first test of "successful registration"

    it("a hiker registers a new hiker account", async () => {
        const res = await mario.post(ACCOUNTS_URL).send(body("new.hiker2@mountainhut.test"));

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ email: "new.hiker2@mountainhut.test", role: "hiker" });
    });

    it("an employee registers a new hiker account", async () => {
        const res = await employee.post(ACCOUNTS_URL).send(body("new.employee@mountainhut.test"));

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ email: "new.employee@mountainhut.test", role: "hiker" });
    });

    it("a warden registers a new hiker account", async () => {
        const res = await warden.post(ACCOUNTS_URL).send(body("new.warden@mountainhut.test"));

        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ email: "new.warden@mountainhut.test", role: "hiker" });
    });
});
