import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { db } from "../../database/database";
import { CLIENT_ORIGIN } from "../../config/config";
import type { MailMessage } from "../../notifications/mail-sender";
import { clearInbox, emailsTo, inbox } from "../fake-mail-sender";
import { resetTestDatabase, dayFromToday, loginAs, MARIO, EMPLOYEE, WARDEN, PASSWORD } from "../helpers";

/*
 * MH-171 First login after employee registration (backend MH-172) - integration tests.
 * Requirement (MH-07 clarification): an account created by staff gets a random password, told to
 * the hiker; the hiker must change it at the next login and can always recover it by email; reset
 * links expire after 24 hours. Contract: docs/api.json (PUT /accounts/current/password,
 * POST /accounts/password-reset, POST /accounts/password-reset/confirm, POST /reservations in
 * "registered" mode) and docs/database.md (password_reset_token).
 *
 * Everything is real (HTTP app, sessions, validation, controllers, DAOs, SQLite in memory, email
 * template) except the SMTP transport: notifications/mail-sender is replaced by the shared
 * in-memory inbox of fake-mail-sender. The reset token is read from the emailed link.
 */
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const SESSION_URL = "/api/v1/session";
const CURRENT_SESSION_URL = "/api/v1/session/current";
const PASSWORD_URL = "/api/v1/accounts/current/password";
const RESET_URL = "/api/v1/accounts/password-reset";
const CONFIRM_URL = "/api/v1/accounts/password-reset/confirm";
const RESERVATIONS_URL = "/api/v1/reservations";
const SLOTS_URL = "/api/v1/slots";

const ANNA = "anna.first@mountainhut.test";
const RESET_SUBJECT = "Reset your Mountain Hut password";
const INITIAL_PASSWORD_SUBJECT = "Your Mountain Hut account";
const NEW_PASSWORD = "my own secret 42";
const OTHER_PASSWORD = "another secret 43";
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// Computed once: tests that fake the clock would otherwise shift it
const tomorrow = dayFromToday(1);

type StaffHiker = { id: number; email: string; initialPassword: string; bookingId: number };

// Logged in once in beforeAll: the session survives resetTestDatabase()
let employee: TestAgent;
let mario: TestAgent;
let warden: TestAgent;

/** The employee books tomorrow 13:00 in "registered" mode: creates the account and returns the initial password. */
const createHikerByStaff = async (email = ANNA, fullname = "Anna First"): Promise<StaffHiker> => {
    const res = await employee.post(RESERVATIONS_URL).send({
        date: tomorrow,
        slot: "13:00",
        partySize: 2,
        hiker: { mode: "registered", fullname, mobile_number: "+39 333 1112222", email },
    });
    if (res.status !== 201) {
        throw new Error(`Staff booking failed: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return { id: res.body.hikerId, email, initialPassword: res.body.initialPassword, bookingId: res.body.id };
};

/** A new session logged in with any password; returns the agent and the login response. */
const login = async (email: string, password: string) => {
    const agent = request.agent(app);
    const res = await agent.post(SESSION_URL).send({ email, password });
    return { agent, res };
};

const loggedIn = async (email: string, password: string) => {
    const { agent, res } = await login(email, password);
    if (res.status !== 201) {
        throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return agent;
};

type TokenRow = { token_hash: string; account_id: number; created_at: string; expires_at: string };
const tokenRows = () => db.prepare<[], TokenRow>("SELECT * FROM password_reset_token ORDER BY account_id").all();

const resetEmails = () => inbox.filter((m) => m.subject === RESET_SUBJECT);
const resetEmailsTo = (email: string) => inbox.filter((m) => m.to === email && m.subject === RESET_SUBJECT);

/** The email is sent in the background after the 202: wait for the n-th reset email to that address. */
const waitForResetEmails = (email: string, count: number) =>
    vi.waitFor(() => expect(resetEmailsTo(email)).toHaveLength(count));

const tokenFrom = (message: MailMessage): string => {
    const match = /reset-password\?token=([A-Za-z0-9_-]+)/.exec(message.text);
    if (!match) {
        throw new Error(`No reset link in the email: ${message.text}`);
    }
    return match[1];
};

/** Asks for a reset email for `email` and returns the token of the link it receives. */
const requestToken = async (email: string): Promise<string> => {
    const before = resetEmailsTo(email).length;
    expect((await request(app).post(RESET_URL).send({ email })).status).toBe(202);
    await waitForResetEmails(email, before + 1);
    return tokenFrom(resetEmailsTo(email)[before]);
};

const confirm = (token: string, new_password: string) =>
    request(app).post(CONFIRM_URL).send({ token, new_password });

/** Fakes only Date (setImmediate and the waits stay real), starting on a whole second. */
const freezeClock = (): number => {
    const start = Math.floor(Date.now() / 1000) * 1000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    return start;
};

describe("First login after employee registration - integration", () => {
    beforeAll(async () => {
        resetTestDatabase();
        employee = await loginAs(EMPLOYEE);
        mario = await loginAs(MARIO);
        warden = await loginAs(WARDEN);
    });

    beforeEach(() => {
        resetTestDatabase();
        clearInbox();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    describe("forced change after a staff registration", () => {
        it("a hiker created by staff receives the initial password by email", async () => {
            const anna = await createHikerByStaff();

            await vi.waitFor(() =>
                expect(inbox.filter((m) => m.to === ANNA && m.subject === INITIAL_PASSWORD_SUBJECT)).toHaveLength(1)
            );
            const email = inbox.find((m) => m.to === ANNA && m.subject === INITIAL_PASSWORD_SUBJECT)!;
            expect(email.text).toContain(anna.initialPassword);
            expect(email.html).toContain(anna.initialPassword);
        });

        it("a hiker created by staff logs in with the initial password and is told to change it", async () => {
            // PO: the password is randomly generated and must be changed at the next login
            const anna = await createHikerByStaff();
            const other = await createHikerByStaff("other.first@mountainhut.test", "Other First");

            const { res } = await login(ANNA, anna.initialPassword);

            expect(res.status).toBe(201);
            expect(res.body).toEqual({ id: anna.id, email: ANNA, role: "hiker", must_change_password: true });
            expect(typeof anna.initialPassword).toBe("string");
            expect(anna.initialPassword).not.toBe("");
            expect(anna.initialPassword).not.toBe(other.initialPassword);
        });

        it("until the change, every hiker route answers 403 Password change required and changes nothing", async () => {
            // api.json: every other route that requires authentication answers 403 until the change
            const anna = await createHikerByStaff();
            const hiker = await loggedIn(ANNA, anna.initialPassword);
            const before = {
                bookings: db.prepare("SELECT * FROM booking ORDER BY id").all(),
                seats: db.prepare("SELECT * FROM seated_at ORDER BY booking_id, table_number").all(),
            };

            const responses = [
                await hiker.post(RESERVATIONS_URL).send({ date: tomorrow, slot: "19:30", partySize: 1 }),
                await hiker.get(RESERVATIONS_URL),
                await hiker.patch(`${RESERVATIONS_URL}/${anna.bookingId}`).send({ partySize: 3 }),
                await hiker.delete(`${RESERVATIONS_URL}/${anna.bookingId}`),
            ];

            for (const res of responses) {
                expect(res.status).toBe(403);
                expect(res.body).toEqual({ code: 403, name: expect.any(String), message: "Password change required" });
            }
            expect({
                bookings: db.prepare("SELECT * FROM booking ORDER BY id").all(),
                seats: db.prepare("SELECT * FROM seated_at ORDER BY booking_id, table_number").all(),
            }).toEqual(before);
        });

        it("until the change, public routes and logout still work", async () => {
            // api.json: only routes that require authentication are blocked; GET /slots does not
            const anna = await createHikerByStaff();
            const hiker = await loggedIn(ANNA, anna.initialPassword);

            expect((await hiker.get(SLOTS_URL).query({ date: tomorrow })).status).toBe(200);
            expect((await hiker.delete(CURRENT_SESSION_URL)).status).toBe(204);
            expect((await hiker.get(CURRENT_SESSION_URL)).status).toBe(401);
        });

        describe("a refused change", () => {
            let anna: StaffHiker;
            let hiker: TestAgent;

            beforeEach(async () => {
                anna = await createHikerByStaff();
                hiker = await loggedIn(ANNA, anna.initialPassword);
            });

            it("a wrong current password answers 401", async () => {
                // api.json: 401 if current_password is wrong
                const res = await hiker.put(PASSWORD_URL).send({ current_password: "not the one", new_password: NEW_PASSWORD });

                expect(res.status).toBe(401);
                expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
            });

            // api.json: current_password required and non-empty; new_password required, 8 to 128 characters,
            // different from current_password
            it.each([
                ["current_password is missing", () => ({ new_password: NEW_PASSWORD })],
                ["current_password is empty", () => ({ current_password: "", new_password: NEW_PASSWORD })],
                ["new_password is missing", (current: string) => ({ current_password: current })],
                ["new_password is shorter than 8 characters", (current: string) => ({ current_password: current, new_password: "1234567" })],
                ["new_password is longer than 128 characters", (current: string) => ({ current_password: current, new_password: "x".repeat(129) })],
                ["new_password is the same as current_password", (current: string) => ({ current_password: current, new_password: current })],
            ])("answers 400 when %s", async (_case, body) => {
                const res = await hiker.put(PASSWORD_URL).send(body(anna.initialPassword));

                expect(res.status).toBe(400);
                expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
            });

            it("leaves the hiker blocked with the initial password", async () => {
                expect((await hiker.put(PASSWORD_URL).send({ current_password: "not the one", new_password: NEW_PASSWORD })).status).toBe(401);

                expect((await hiker.get(RESERVATIONS_URL)).status).toBe(403);
                const relogin = await login(ANNA, anna.initialPassword);
                expect(relogin.res.status).toBe(201);
                expect(relogin.res.body.must_change_password).toBe(true);
            });
        });

        it("after the change the same session can book right away and only the new password works", async () => {
            // PO + api.json: the change clears the flag, also in the current session
            const anna = await createHikerByStaff();
            const hiker = await loggedIn(ANNA, anna.initialPassword);

            const res = await hiker.put(PASSWORD_URL).send({ current_password: anna.initialPassword, new_password: NEW_PASSWORD });

            expect(res.status).toBe(200);
            expect(res.body).toEqual({ id: anna.id, email: ANNA, role: "hiker", must_change_password: false });
            const session = await hiker.get(CURRENT_SESSION_URL);
            expect(session.status).toBe(200);
            expect(session.body.must_change_password).toBe(false);
            const bookings = await hiker.get(RESERVATIONS_URL);
            expect(bookings.status).toBe(200);
            expect(bookings.body.map((b: { id: number }) => b.id)).toContain(anna.bookingId);
            const booked = await hiker.post(RESERVATIONS_URL).send({ date: tomorrow, slot: "19:30", partySize: 1 });
            expect(booked.status).toBe(201);

            expect((await login(ANNA, anna.initialPassword)).res.status).toBe(401);
            const fresh = await login(ANNA, NEW_PASSWORD);
            expect(fresh.res.status).toBe(201);
            expect(fresh.res.body.must_change_password).toBe(false);
        });

        it("a password change cancels a pending reset link", async () => {
            // api.json: the change invalidates any pending reset link; database.md: the token row is deleted
            const anna = await createHikerByStaff();
            const token = await requestToken(ANNA);
            const hiker = await loggedIn(ANNA, anna.initialPassword);
            expect((await hiker.put(PASSWORD_URL).send({ current_password: anna.initialPassword, new_password: NEW_PASSWORD })).status).toBe(200);

            expect((await confirm(token, OTHER_PASSWORD)).status).toBe(400);
            expect((await login(ANNA, NEW_PASSWORD)).res.status).toBe(201);
        });

        describe("access control", () => {
            const change = (agent: Pick<TestAgent, "put">) =>
                agent.put(PASSWORD_URL).send({ current_password: PASSWORD, new_password: NEW_PASSWORD });

            it("a visitor gets 401 and no password changes", async () => {
                const res = await change(request(app));

                expect(res.status).toBe(401);
                expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
                expect((await login(MARIO, PASSWORD)).res.status).toBe(201);
                expect((await login(MARIO, NEW_PASSWORD)).res.status).toBe(401);
            });

            it("a hiker changes their own password", async () => {
                const hiker = await loginAs(MARIO);

                const res = await change(hiker);

                expect(res.status).toBe(200);
                expect(res.body).toMatchObject({ email: MARIO, role: "hiker" });
                expect((await login(MARIO, NEW_PASSWORD)).res.status).toBe(201);
            });

            it("an employee changes their own password", async () => {
                const staff = await loginAs(EMPLOYEE);

                const res = await change(staff);

                expect(res.status).toBe(200);
                expect(res.body).toMatchObject({ email: EMPLOYEE, role: "employee" });
                expect((await login(EMPLOYEE, NEW_PASSWORD)).res.status).toBe(201);
            });

            it("a warden changes their own password", async () => {
                const staff = await loginAs(WARDEN);

                const res = await change(staff);

                expect(res.status).toBe(200);
                expect(res.body).toMatchObject({ email: WARDEN, role: "warden" });
                expect((await login(WARDEN, NEW_PASSWORD)).res.status).toBe(201);
            });
        });
    });

    describe("reset email request", () => {
        it("a hiker created by staff can ask for a reset email before ever logging in", async () => {
            // PO: in any case the hiker can recover the password via email; api.json: link to <CLIENT_ORIGIN>/reset-password?token=
            await createHikerByStaff();

            const res = await request(app).post(RESET_URL).send({ email: ANNA });

            expect(res.status).toBe(202);
            expect(res.text).toBe("");
            await waitForResetEmails(ANNA, 1);
            const [email] = resetEmailsTo(ANNA);
            expect(email.text).toMatch(new RegExp(`${CLIENT_ORIGIN}/reset-password\\?token=[A-Za-z0-9_-]+`));
            expect(email.html).toContain(`${CLIENT_ORIGIN}/reset-password?token=${tokenFrom(email)}`);
            expect(email.text).toMatch(/24 hours/);
        });

        it("the request answers the same for an unknown address, a staff address and a hiker", async () => {
            // api.json: 202 always, so the endpoint does not reveal which addresses have an account; staff never get the email
            await createHikerByStaff();
            const answers = [];
            // The hiker comes last: setImmediate is FIFO, so once its email is in the inbox any email
            // of the earlier requests would be there too
            for (const email of ["nobody@mountainhut.test", EMPLOYEE, ANNA]) {
                const res = await request(app).post(RESET_URL).send({ email });
                answers.push({
                    status: res.status,
                    text: res.text,
                    type: res.headers["content-type"],
                    length: res.headers["content-length"],
                });
            }

            expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
            expect(answers[0].status).toBe(202);
            await waitForResetEmails(ANNA, 1);
            expect(resetEmails().map((m) => m.to)).toEqual([ANNA]);
        });

        it("the email address is case-insensitive", async () => {
            // api.json: email is case-insensitive
            await createHikerByStaff();

            expect((await request(app).post(RESET_URL).send({ email: "  ANNA.First@MountainHut.TEST " })).status).toBe(202);

            await waitForResetEmails(ANNA, 1);
        });

        // api.json: 400 for a missing or invalid email
        it("a missing email answers 400", async () => {
            const res = await request(app).post(RESET_URL).send({});

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        });

        it("an invalid email answers 400", async () => {
            const res = await request(app).post(RESET_URL).send({ email: "not-an-email" });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
        });

        // The 5-minute comparison lives in the SQL of password-reset-dao: no unit test can cover it, so the
        // two sides of the limit are checked here (5 minutes minus a second, then exactly 5 minutes).
        it("a second request within 5 minutes sends no new email and keeps the first link", async () => {
            // api.json: a new email is sent at most every 5 minutes per account
            const start = freezeClock();
            await createHikerByStaff();
            const token = await requestToken(ANNA);

            vi.setSystemTime(start + 5 * MINUTE - 1000);
            expect((await request(app).post(RESET_URL).send({ email: ANNA })).status).toBe(202);

            // setImmediate is FIFO: once a later request's email has arrived, any email of the refused one would have too
            await requestToken(MARIO);
            expect(resetEmails().map((m) => m.to)).toEqual([ANNA, MARIO]);
            expect((await confirm(token, NEW_PASSWORD)).status).toBe(204);
        });

        it("a request after 5 minutes sends a new link that replaces the older one", async () => {
            // api.json: the link replaces any earlier link
            const start = freezeClock();
            await createHikerByStaff();
            const oldToken = await requestToken(ANNA);

            vi.setSystemTime(start + 5 * MINUTE);
            const newToken = await requestToken(ANNA);

            expect(newToken).not.toBe(oldToken);
            expect((await confirm(oldToken, NEW_PASSWORD)).status).toBe(400);
            expect((await confirm(newToken, NEW_PASSWORD)).status).toBe(204);
        });

        describe("access control", () => {
            const resetMario = (agent: Pick<TestAgent, "post">) => agent.post(RESET_URL).send({ email: MARIO });

            it("a visitor gets 202 and Mario receives the reset email", async () => {
                expect((await resetMario(request(app))).status).toBe(202);
                await vi.waitFor(() => expect(emailsTo(MARIO)).toHaveLength(1));
            });

            it("a hiker gets 202 and Mario receives the reset email", async () => {
                expect((await resetMario(mario)).status).toBe(202);
                await vi.waitFor(() => expect(emailsTo(MARIO)).toHaveLength(1));
            });

            it("an employee gets 202 and Mario receives the reset email", async () => {
                expect((await resetMario(employee)).status).toBe(202);
                await vi.waitFor(() => expect(emailsTo(MARIO)).toHaveLength(1));
            });

            it("a warden gets 202 and Mario receives the reset email", async () => {
                expect((await resetMario(warden)).status).toBe(202);
                await vi.waitFor(() => expect(emailsTo(MARIO)).toHaveLength(1));
            });
        });
    });

    describe("reset with the link", () => {
        it("the link sets a new password and clears the forced change", async () => {
            // PO: the hiker can recover the password via email; api.json: the reset clears must_change_password
            const anna = await createHikerByStaff();
            const token = await requestToken(ANNA);

            const res = await confirm(token, NEW_PASSWORD);

            expect(res.status).toBe(204);
            expect(res.text).toBe("");
            expect((await login(ANNA, anna.initialPassword)).res.status).toBe(401);
            const { agent, res: fresh } = await login(ANNA, NEW_PASSWORD);
            expect(fresh.status).toBe(201);
            expect(fresh.body.must_change_password).toBe(false);
            expect((await agent.get(RESERVATIONS_URL)).status).toBe(200);
        });

        it("the link works only once", async () => {
            // api.json: the link works only once
            await createHikerByStaff();
            const token = await requestToken(ANNA);
            expect((await confirm(token, NEW_PASSWORD)).status).toBe(204);

            expect((await confirm(token, OTHER_PASSWORD)).status).toBe(400);
            expect((await login(ANNA, OTHER_PASSWORD)).res.status).toBe(401);
            expect((await login(ANNA, NEW_PASSWORD)).res.status).toBe(201);
        });

        // The 24-hour comparison lives in the SQL of password-reset-dao: no unit test can cover it, so the
        // two sides of the limit are checked here (24 hours minus a second, then exactly 24 hours).
        it("the link still works just before 24 hours", async () => {
            // PO + api.json: the link expires after 24 hours
            const start = freezeClock();
            await createHikerByStaff();
            const token = await requestToken(ANNA);

            vi.setSystemTime(start + 24 * HOUR - 1000);

            expect((await confirm(token, NEW_PASSWORD)).status).toBe(204);
        });

        it("the link is refused after 24 hours and the password stays the same", async () => {
            // PO + api.json: the link expires after 24 hours
            const start = freezeClock();
            const anna = await createHikerByStaff();
            const token = await requestToken(ANNA);

            vi.setSystemTime(start + 24 * HOUR);

            expect((await confirm(token, NEW_PASSWORD)).status).toBe(400);
            expect((await login(ANNA, NEW_PASSWORD)).res.status).toBe(401);
            expect((await login(ANNA, anna.initialPassword)).res.status).toBe(201);
        });

        it("an unknown token is refused", async () => {
            // api.json: 400 if the token is unknown
            await createHikerByStaff();
            await requestToken(ANNA);

            expect((await confirm("an-unknown-token-0123456789abcdefghijklmnop", NEW_PASSWORD)).status).toBe(400);
        });

        describe("invalid request fields", () => {
            let token: string;

            beforeEach(async () => {
                await createHikerByStaff();
                token = await requestToken(ANNA);
            });

            // api.json: token required, at most 256 characters; new_password required, 8 to 128 characters
            it.each([
                ["token is missing", () => ({ new_password: NEW_PASSWORD })],
                ["token is empty", () => ({ token: "", new_password: NEW_PASSWORD })],
                ["token is longer than 256 characters", () => ({ token: "x".repeat(257), new_password: NEW_PASSWORD })],
                ["new_password is missing", (valid: string) => ({ token: valid })],
                ["new_password is shorter than 8 characters", (valid: string) => ({ token: valid, new_password: "1234567" })],
                ["new_password is longer than 128 characters", (valid: string) => ({ token: valid, new_password: "x".repeat(129) })],
            ])("answers 400 when %s", async (_case, body) => {
                const res = await request(app).post(CONFIRM_URL).send(body(token));

                expect(res.status).toBe(400);
                expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
            });

            it("a rule error does not use up the link", async () => {
                // MH-173 UI: after a rule error the link is still good
                expect((await confirm(token, "1234567")).status).toBe(400);

                expect((await confirm(token, NEW_PASSWORD)).status).toBe(204);
            });
        });

        it("sessions already open are not logged out by a reset", async () => {
            // api.json: sessions already open are not logged out (their flag is an open question, not asserted)
            const anna = await createHikerByStaff();
            const open = await loggedIn(ANNA, anna.initialPassword);
            const token = await requestToken(ANNA);

            expect((await confirm(token, NEW_PASSWORD)).status).toBe(204);

            const session = await open.get(CURRENT_SESSION_URL);
            expect(session.status).toBe(200);
            expect(session.body.email).toBe(ANNA);
            const fresh = await login(ANNA, NEW_PASSWORD);
            expect(fresh.res.status).toBe(201);
            expect(fresh.res.body.must_change_password).toBe(false);
        });

        describe("access control", () => {
            const confirmAs = async (agent: Pick<TestAgent, "post">) => {
                const token = await requestToken(MARIO);
                return agent.post(CONFIRM_URL).send({ token, new_password: NEW_PASSWORD });
            };

            it("a visitor sets Mario's new password", async () => {
                expect((await confirmAs(request(app))).status).toBe(204);
                expect((await login(MARIO, NEW_PASSWORD)).res.status).toBe(201);
            });

            it("a hiker sets Mario's new password", async () => {
                expect((await confirmAs(mario)).status).toBe(204);
                expect((await login(MARIO, NEW_PASSWORD)).res.status).toBe(201);
            });

            it("an employee sets Mario's new password", async () => {
                expect((await confirmAs(employee)).status).toBe(204);
                expect((await login(MARIO, NEW_PASSWORD)).res.status).toBe(201);
            });

            it("a warden sets Mario's new password", async () => {
                expect((await confirmAs(warden)).status).toBe(204);
                expect((await login(MARIO, NEW_PASSWORD)).res.status).toBe(201);
            });
        });
    });

    describe("stored reset tokens", () => {
        it("only a hash of the token is stored", async () => {
            // database.md: token_hash is the hex SHA-256 of the emailed token
            const anna = await createHikerByStaff();
            const token = await requestToken(ANNA);

            const rows = tokenRows();
            expect(rows).toHaveLength(1);
            const [row] = rows;
            expect(row.account_id).toBe(anna.id);
            expect(row.token_hash).toBe(createHash("sha256").update(token).digest("hex"));
            expect(row.token_hash).not.toContain(token);
        });

        it("expired tokens are removed on the next request", async () => {
            // database.md: a row is deleted when it is expired (on the next request)
            const start = freezeClock();
            const anna = await createHikerByStaff();
            await requestToken(ANNA);

            vi.setSystemTime(start + 24 * HOUR);
            await requestToken(MARIO);

            expect(tokenRows().filter((t) => t.account_id === anna.id)).toEqual([]);
        });
    });
});
