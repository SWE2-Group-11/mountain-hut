import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextFunction, Request, Response } from "express";
import { getAccountByCredentials } from "../../dao/account-dao";
import { Hiker } from "../../models/entities/account";
import { authenticateLocal, requireRole } from "../../services/auth-service";

/*
 * Unit tests of the auth middlewares in services/auth-service.ts.
 * Covered here: the role check of requireRole and the login of authenticateLocal (local strategy,
 * session login, ErrorDTO on failure). requireAuthenticated and the must_change_password check of
 * requireRole are in first-login-services.unit.test.ts.
 * Request, response and session are fakes; the account DAO is replaced by an in-memory lookup.
 */

vi.mock("../../dao/account-dao", () => ({ getAccountByCredentials: vi.fn() }));

const EMAIL = "anna.neri@mountainhut.test";
const PASSWORD = "correct-password";
const ANNA = new Hiker(7, EMAIL, "salt", "hash", false, "Anna Neri", "+39 333 444 5555", null, null);
const ANNA_DTO = { id: 7, email: EMAIL, role: "hiker", must_change_password: false };

type FakeRes = { statusCode?: number; body?: unknown; status(code: number): FakeRes; json(body: unknown): FakeRes };

const fakeRes = (): FakeRes => ({
    status(code) {
        this.statusCode = code;
        return this;
    },
    json(body) {
        this.body = body;
        return this;
    },
});

type FakeSession = {
    passport?: { user?: unknown };
    regenerate(cb: (err?: unknown) => void): void;
    save(cb: (err?: unknown) => void): void;
};

/** An express-session stand-in; `failure` makes regenerating the session fail, as a broken store would. */
const fakeSession = (failure?: Error): FakeSession => ({
    regenerate: (cb) => cb(failure),
    save: (cb) => cb(),
});

let res: FakeRes;
let nextCalls: unknown[][];
const next: NextFunction = (...args: unknown[]) => {
    nextCalls.push(args);
};

beforeEach(() => {
    res = fakeRes();
    nextCalls = [];
    vi.mocked(getAccountByCredentials).mockImplementation((email, password) =>
        email === EMAIL && password === PASSWORD ? ANNA : null);
});

describe("requireRole: role check (unit)", () => {
    const loggedIn = (role: Express.User["role"]) =>
        ({ isAuthenticated: () => true, user: { id: 7, email: EMAIL, role, must_change_password: false } }) as unknown as Request;

    it.each(["employee", "warden"] as const)("lets a %s through a route open to employee and warden", (role) => {
        requireRole("employee", "warden")(loggedIn(role), res as unknown as Response, next);

        expect(nextCalls).toEqual([[]]);
    });

    it.each([
        ["hiker", ["employee", "warden"]],
        ["employee", ["hiker"]],
        ["warden", ["hiker"]],
    ] as const)("answers 403 Not allowed for this role to a %s on a route for %j", (role, allowed) => {
        requireRole(...allowed)(loggedIn(role), res as unknown as Response, next);

        expect(res.statusCode).toBe(403);
        expect(res.body).toEqual({ code: 403, name: "ForbiddenError", message: "Not allowed for this role" });
        expect(nextCalls).toEqual([]);
    });
});

describe("authenticateLocal (unit)", () => {
    const loginRequest = (body: object, session: FakeSession = fakeSession()) =>
        ({ body, query: {}, session }) as unknown as Request & { session: FakeSession };

    it("logs in with valid credentials: the request and the session hold the account without password data", () => {
        const req = loginRequest({ email: EMAIL, password: PASSWORD });

        authenticateLocal(req, res as unknown as Response, next);

        expect(nextCalls).toEqual([[]]);
        expect(req.user).toEqual(ANNA_DTO);
        expect(req.session.passport?.user).toEqual(ANNA_DTO);
    });

    it.each([
        ["a wrong password", { email: EMAIL, password: "wrong-password" }],
        ["an unknown email", { email: "nobody@mountainhut.test", password: PASSWORD }],
    ])("answers 401 in ErrorDTO format to %s and opens no session", (_case, body) => {
        const req = loginRequest(body);

        authenticateLocal(req, res as unknown as Response, next);

        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ code: 401, name: "UnauthorizedError", message: "Incorrect email or password" });
        expect(nextCalls).toEqual([]);
        expect(req.user).toBeUndefined();
        expect(req.session.passport).toBeUndefined();
    });

    it("answers 401 in ErrorDTO format, not Passport's plain text, when a credential is missing", () => {
        const req = loginRequest({ email: EMAIL });

        authenticateLocal(req, res as unknown as Response, next);

        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ code: 401, name: "UnauthorizedError", message: expect.any(String) });
        expect(nextCalls).toEqual([]);
    });

    it("passes an error of the account lookup to the error handler", () => {
        const failure = new Error("database is locked");
        vi.mocked(getAccountByCredentials).mockImplementation(() => {
            throw failure;
        });
        const req = loginRequest({ email: EMAIL, password: PASSWORD });

        authenticateLocal(req, res as unknown as Response, next);

        expect(nextCalls).toEqual([[failure]]);
        expect(req.session.passport).toBeUndefined();
    });

    it("passes a session error to the error handler and leaves the request logged out", () => {
        const failure = new Error("session store unavailable");
        const req = loginRequest({ email: EMAIL, password: PASSWORD }, fakeSession(failure));

        authenticateLocal(req, res as unknown as Response, next);

        expect(nextCalls).toEqual([[failure]]);
        expect(req.user).toBeNull();
        expect(req.session.passport).toBeUndefined();
    });
});
