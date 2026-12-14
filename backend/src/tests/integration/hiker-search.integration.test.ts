import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { resetTestDatabase, dayFromToday, loginAs, MARIO, EMPLOYEE, WARDEN, huTime } from "../helpers";

vi.mock("../../notifications/initial-password", () => ({ notifyInitialPassword: vi.fn() }));

/*
 * MH-07 Hiker search - integration tests.
 * Real HTTP/session middleware, query validation, controller and SQL.
 * The seed contains registered hikers Mario and Laura and temporary guest Paolo.
 * Additional hikers are registered through POST /accounts.
 */
const ACCOUNTS_URL = "/api/v1/accounts";
const RESERVATIONS_URL = "/api/v1/reservations";
const CURRENT_SESSION_URL = "/api/v1/session/current";

type Match = {
    id: number | null; bookingId: number | null; fullname: string;
    mobile_number: string | null; email: string | null; hasAccount: boolean;
};

let staff: TestAgent;
let mario: TestAgent;
let warden: TestAgent;
let marioId: number;

/** Registers a hiker with this full name through the API. */
const registerHiker = async (fullname: string, email: string): Promise<void> => {
    const res = await request(app).post(ACCOUNTS_URL)
        .send({ fullname, mobile_number: "+39 300 000 0000", email, password: "S3cret-pass" });
    if (res.status !== 201) {
        throw new Error(`Registration failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
    }
};

beforeAll(async () => {
    resetTestDatabase();
    staff = await loginAs(EMPLOYEE);
    mario = await loginAs(MARIO);
    warden = await loginAs(WARDEN);
    marioId = (await mario.get(CURRENT_SESSION_URL)).body.id;
});

beforeEach(() => resetTestDatabase());

describe("Hiker search - integration", () => {
    describe("access control", () => {
        const search = (agent: Pick<TestAgent, "get">) => agent.get(ACCOUNTS_URL).query({ email: MARIO });

        it("a visitor gets 401", async () => {
            const res = await search(request(app));

            expect(res.status).toBe(401);
            expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
        });

        it("a hiker gets 403", async () => {
            const res = await search(mario);

            expect(res.status).toBe(403);
            expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
        });

        it("an employee finds Mario", async () => {
            const res = await search(staff);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([expect.objectContaining({ email: MARIO, hasAccount: true })]);
        });

        it("a warden finds Mario", async () => {
            const res = await search(warden);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([expect.objectContaining({ email: MARIO, hasAccount: true })]);
        });
    });

    describe("matching and response", () => {
        it.each([
            { label: "partial name with spaces and mixed case", query: { name: " rOsS " } },
            { label: "partial phone with spaces ignored", query: { phone: "333123" } },
            { label: "trimmed case-insensitive email", query: { email: ` ${MARIO.toUpperCase()} ` } },
        ])("finds a registered hiker by $label", async ({ query }) => {
            const res = await staff.get(ACCOUNTS_URL).query(query);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([{
                id: marioId, bookingId: null, fullname: "Mario Rossi",
                mobile_number: "+39 333 123 4567", email: MARIO, hasAccount: true,
            }]);
        });

        it("combines criteria with AND rather than OR", async () => {
            const res = await staff.get(ACCOUNTS_URL).query({ email: MARIO, name: "Laura" });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([]);
        });

        it("does not match only part of an email address", async () => {
            const res = await staff.get(ACCOUNTS_URL).query({ email: "ario@mountainhut.test" });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([]);
        });

        it("returns a temporary guest with its booking id and no account", async () => {
            const res = await staff.get(ACCOUNTS_URL).query({ name: "paolo", phone: "340111" });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([{
                id: null, bookingId: 4, fullname: "Paolo Verdi",
                mobile_number: "+39 340 111 2233", email: null, hasAccount: false,
            }]);
        });

        it("includes registered and temporary hikers in the same name search", async () => {
            const res = await staff.get(ACCOUNTS_URL).query({ name: "o" });

            expect(res.status).toBe(200);
            const matches: Match[] = res.body;
            expect(matches).toContainEqual(expect.objectContaining({ email: MARIO, hasAccount: true }));
            expect(matches).toContainEqual(expect.objectContaining({ fullname: "Paolo Verdi", hasAccount: false }));
        });

        describe("temporary guest whose booking has started", () => {
            afterEach(() => vi.useRealTimers());

            // A temporary guest exists only for its booking: once the slot starts it can no longer be changed.
            it("is no longer returned", async () => {
                vi.useFakeTimers({ toFake: ["Date"] });
                vi.setSystemTime(huTime(dayFromToday(2), "12:00"));

                const res = await staff.get(ACCOUNTS_URL).query({ name: "paolo" });

                expect(res.status).toBe(200);
                expect(res.body).toEqual([]);
            });
        });

        it("never returns a staff account", async () => {
            const res = await staff.get(ACCOUNTS_URL).query({ email: EMPLOYEE });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([]);
        });

        // The escaping lives in the SQL query: no unit test covers it, so both wildcards are checked here.
        it.each(["%", "_"])("treats the LIKE wildcard %s as a literal character", async (name) => {
            const email = "trail.guest@mountainhut.test";
            await registerHiker("Trail %_ Guest", email);

            const res = await staff.get(ACCOUNTS_URL).query({ name });

            expect(res.status).toBe(200);
            expect(res.body).toHaveLength(1);
            expect(res.body[0]).toMatchObject({ fullname: "Trail %_ Guest", email });
        });

        it("returns at most 50 matches ordered by full name", async () => {
            // Insert in reverse order so the assertion verifies the SQL ORDER BY.
            for (let i = 54; i >= 0; i--) {
                const email = `search.${i}@mountainhut.test`;
                await registerHiker(`Search Hiker ${String(i).padStart(2, "0")}`, email);
            }

            const res = await staff.get(ACCOUNTS_URL).query({ name: "Search Hiker" });

            expect(res.status).toBe(200);
            expect(res.body).toHaveLength(50);
            expect(res.body.map((match: Match) => match.fullname)).toEqual(Array.from({ length: 50 }, (_, i) => `Search Hiker ${String(i).padStart(2, "0")}`));
        }, 10_000); // Registers 55 hikers through the API: scrypt makes it slower than the default 5 s timeout.
    });

    describe("validation", () => {
        it.each([
            { label: "missing criteria", query: {} },
            { label: "blank name", query: { name: "   " } },
            { label: "blank phone", query: { phone: "   " } },
            { label: "blank email", query: { email: "   " } },
            { label: "invalid email", query: { email: "not-an-email" } },
            { label: "unknown parameter", query: { name: "Mario", role: "hiker" } },
        ])("answers 400 for $label", async ({ query }) => {
            const res = await staff.get(ACCOUNTS_URL).query(query);

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: "BadRequestError", message: expect.any(String) });
        });
    });

    describe("reservation and search together", () => {
        it("finds a new registered hiker using the account created by the reservation", async () => {
            const email = "search.new@mountainhut.test";
            const created = await staff.post(RESERVATIONS_URL).send({
                date: dayFromToday(1), slot: "13:00", partySize: 2,
                hiker: { mode: "registered", fullname: "Anna Integration", mobile_number: "+39 333 7654321", email },
            });
            expect(created.status).toBe(201);

            const found = await staff.get(ACCOUNTS_URL).query({ email });

            expect(found.status).toBe(200);
            expect(found.body).toEqual([{
                id: created.body.hikerId, bookingId: null, fullname: "Anna Integration",
                mobile_number: "+39 333 7654321", email, hasAccount: true,
            }]);
        });
    });
});
