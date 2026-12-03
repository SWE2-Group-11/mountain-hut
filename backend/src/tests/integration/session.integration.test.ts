import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import {
    resetTestDatabase, loginAs, createHikerWithoutBookings,
    MARIO, NEW_HIKER, PASSWORD, EMPLOYEE, WARDEN,
} from "../helpers";

/*
 * Session (login, current user, logout) - integration tests.
 * POST /api/v1/session, GET and DELETE /api/v1/session/current, through the real HTTP stack
 * and the seeded in-memory database (Mario, the employee and the warden share PASSWORD).
 */
const SESSION_URL = "/api/v1/session";
const CURRENT_URL = `${SESSION_URL}/current`;

const expectError = (body: unknown, code: number) =>
    expect(body).toEqual({ code, name: expect.any(String), message: expect.any(String) });

describe("Session - integration", () => {
    let mario: TestAgent;
    let employee: TestAgent;
    let warden: TestAgent;

    beforeAll(async () => {
        resetTestDatabase();
        mario = await loginAs(MARIO);
        employee = await loginAs(EMPLOYEE);
        warden = await loginAs(WARDEN);
    });

    beforeEach(() => {
        resetTestDatabase();
        createHikerWithoutBookings();
    });

    it("logs in, reads the current user and logs out", async () => {
        const agent = request.agent(app);

        const login = await agent.post(SESSION_URL).send({ email: NEW_HIKER, password: PASSWORD });
        expect(login.status).toBe(201);

        const current = await agent.get(CURRENT_URL);
        expect(current.status).toBe(200);
        expect(current.body).toMatchObject({ email: NEW_HIKER, role: "hiker" });
        expect(current.body).not.toHaveProperty("password_hash");

        const logout = await agent.delete(CURRENT_URL);
        expect(logout.status).toBe(204);

        expect((await agent.get(CURRENT_URL)).status).toBe(401);
    });

    describe("POST /session", () => {
        // Logging in again with one's own credentials yields one's own account
        const loginAgain = async (agent: TestAgent, email: string, role: string) => {
            const res = await agent.post(SESSION_URL).send({ email, password: PASSWORD });
            expect(res.status).toBe(201);
            const current = await agent.get(CURRENT_URL);
            expect(current.body).toMatchObject({ email, role });
        };

        it("a visitor logs in", async () => {
            await loginAgain(request.agent(app), NEW_HIKER, "hiker");
        });

        it("a hiker logs in again and gets their own account", async () => {
            await loginAgain(mario, MARIO, "hiker");
        });

        it("an employee logs in again and gets their own account", async () => {
            await loginAgain(employee, EMPLOYEE, "employee");
        });

        it("a warden logs in again and gets their own account", async () => {
            await loginAgain(warden, WARDEN, "warden");
        });

        it("rejects a wrong password", async () => {
            const res = await request(app).post(SESSION_URL).send({ email: MARIO, password: "wrong" });

            expect(res.status).toBe(401);
            expectError(res.body, 401);
        });

        it("rejects an unknown email", async () => {
            const res = await request(app).post(SESSION_URL).send({ email: "nobody@mountainhut.test", password: PASSWORD });

            expect(res.status).toBe(401);
            expectError(res.body, 401);
        });

        describe("validation (400)", () => {
            it.each([
                ["a missing email", { password: PASSWORD }],
                ["an email that is not an email", { email: "mario", password: PASSWORD }],
                ["a missing password", { email: MARIO }],
                ["an empty password", { email: MARIO, password: "" }],
            ])("rejects %s", async (_label, body) => {
                const res = await request(app).post(SESSION_URL).send(body);

                expect(res.status).toBe(400);
                expectError(res.body, 400);
            });
        });
    });

    describe("GET /session/current", () => {
        it("a visitor gets 401", async () => {
            const res = await request(app).get(CURRENT_URL);

            expect(res.status).toBe(401);
            expectError(res.body, 401);
        });

        it("a hiker gets their own email and role", async () => {
            const res = await mario.get(CURRENT_URL);

            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ email: MARIO, role: "hiker" });
        });

        it("an employee gets their own email and role", async () => {
            const res = await employee.get(CURRENT_URL);

            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ email: EMPLOYEE, role: "employee" });
        });

        it("a warden gets their own email and role", async () => {
            const res = await warden.get(CURRENT_URL);

            expect(res.status).toBe(200);
            expect(res.body).toMatchObject({ email: WARDEN, role: "warden" });
        });
    });

    describe("DELETE /session/current", () => {
        // Logging out ends the session, so each test logs in on its own
        const logout = async (agent: TestAgent) => {
            const res = await agent.delete(CURRENT_URL);
            expect(res.status).toBe(204);
            expect((await agent.get(CURRENT_URL)).status).toBe(401);
        };

        it("a visitor gets 204 and stays logged out", async () => {
            await logout(request.agent(app));
        });

        it("a hiker gets 204 and is logged out", async () => {
            await logout(await loginAs(MARIO));
        });

        it("an employee gets 204 and is logged out", async () => {
            await logout(await loginAs(EMPLOYEE));
        });

        it("a warden gets 204 and is logged out", async () => {
            await logout(await loginAs(WARDEN));
        });
    });
});
