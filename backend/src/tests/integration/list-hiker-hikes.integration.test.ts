import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { resetTestDatabase, dayFromToday, loginAs, MARIO, LAURA, EMPLOYEE, WARDEN, PASSWORD } from "../helpers";

/*
 * List the authenticated hiker's hikes (story MH-20) - integration tests.
 * Requirement: a hiker sees all the hikes they registered, in any state (registered, active, overdue,
 * completed, cancelled), most recent planned departure first. The state is computed at request time
 * from the hike times.
 *
 * The clock is not faked: the seed times are computed by SQLite's real "now", so faking the
 * JavaScript clock would no longer match them. The seed's margins (at least one hour) keep each
 * hike in its state while the tests run.
 */
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const HIKES_URL = "/api/v1/hikes";
const ACCOUNTS_URL = "/api/v1/accounts";
const RESERVATIONS_URL = "/api/v1/reservations";
const SESSION_URL = "/api/v1/session";

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

type HikeStatus = "registered" | "active" | "overdue" | "completed" | "cancelled";

// Seed hikes 1 (Mario, active), 2 (Laura, registered), 3 (Laura, overdue), 4 (Mario, completed),
// 5 (Mario, cancelled). Only the fields that do not depend on the clock.
const MARIO_ACTIVE = {
    id: 1,
    destination: "Viso Mozzo",
    route: "via the Chiaretto lake",
    passagePoints: ["Pian del Re", "Chiaretto lake"],
    completedAt: null,
    status: "active",
};
const LAURA_REGISTERED = {
    id: 2,
    destination: "Monte Granero",
    route: "along the ridge from the hut",
    passagePoints: [],
    completedAt: null,
    status: "registered",
};
const LAURA_OVERDUE = {
    id: 3,
    destination: "Colle delle Traversette",
    route: "via the Po springs",
    passagePoints: ["Pian del Re", "Fiorenza lake"],
    completedAt: null,
    status: "overdue",
};
const MARIO_COMPLETED = {
    id: 4,
    destination: "Chiaretto lake",
    route: "short loop from the hut",
    passagePoints: [],
    completedAt: expect.stringMatching(TIMESTAMP),
    status: "completed",
};
const MARIO_CANCELLED = {
    id: 5,
    destination: "Monte Granero",
    route: "along the ridge from the hut",
    passagePoints: [],
    completedAt: expect.stringMatching(TIMESTAMP),
    status: "cancelled",
};

const tomorrow = dayFromToday(1);

const errorBody = (code: number) => ({ code, name: expect.any(String), message: expect.any(String) });

/** An expected list item: the seed's fields, and the planned times in the UTC format. */
const withTimes = (hike: object) => ({
    ...hike,
    plannedDepartureAt: expect.stringMatching(TIMESTAMP),
    expectedReturnAt: expect.stringMatching(TIMESTAMP),
});

type Agent = Awaited<ReturnType<typeof loginAs>>;
type HikeBody = {
    id: number;
    plannedDepartureAt: string;
    expectedReturnAt: string;
    completedAt: string | null;
    status: HikeStatus;
};

describe("GET /api/v1/hikes", () => {
    let mario: Agent;
    let laura: Agent;
    let employee: Agent;
    let warden: Agent;

    // Each role logs in once: sessions live in memory and survive the reset before each test.
    // The in-memory database starts empty, so it is seeded once here for the accounts to exist.
    beforeAll(async () => {
        resetTestDatabase();
        mario = await loginAs(MARIO);
        laura = await loginAs(LAURA);
        employee = await loginAs(EMPLOYEE);
        warden = await loginAs(WARDEN);
    });

    beforeEach(() => {
        resetTestDatabase();
    });

    /** Lists the hikes and records the time just before (truncated to the second) and just after the request. */
    const listHikes = async (agent: Agent) => {
        const before = Math.floor(Date.now() / 1000) * 1000;
        const res = await agent.get(HIKES_URL);
        const after = Date.now();
        return { res, before, after };
    };

    /**
     * Checks that the times of a hike agree with its state, as the state is derived from the times:
     * registered: not departed yet; active: departed, expected return not passed; overdue: expected
     * return passed; completed: confirmed at or after departure; cancelled: confirmed before departure.
     */
    const expectStatusMatchesTimes = (hike: HikeBody, before: number, after: number): void => {
        const departure = Date.parse(hike.plannedDepartureAt);
        const expectedReturn = Date.parse(hike.expectedReturnAt);
        expect(expectedReturn).toBeGreaterThan(departure);
        switch (hike.status) {
            case "registered":
                expect(hike.completedAt).toBeNull();
                expect(departure).toBeGreaterThan(after);
                break;
            case "active":
                expect(hike.completedAt).toBeNull();
                expect(departure).toBeLessThanOrEqual(before);
                expect(expectedReturn).toBeGreaterThan(after);
                break;
            case "overdue":
                expect(hike.completedAt).toBeNull();
                expect(departure).toBeLessThanOrEqual(before);
                expect(expectedReturn).toBeLessThan(before);
                break;
            case "completed":
                expect(Date.parse(hike.completedAt!)).toBeGreaterThanOrEqual(departure);
                break;
            case "cancelled":
                expect(Date.parse(hike.completedAt!)).toBeLessThan(departure);
                break;
        }
    };

    /** Checks that the list is ordered by planned departure, most recent first. */
    const expectMostRecentDepartureFirst = (body: HikeBody[]): void => {
        const departures = body.map((hike) => Date.parse(hike.plannedDepartureAt));
        for (let i = 1; i < departures.length; i++) {
            expect(departures[i]).toBeLessThan(departures[i - 1]);
        }
    };

    describe("access", () => {
        it("answers 401 to a visitor", async () => {
            const res = await request(app).get(HIKES_URL);

            expect(res.status).toBe(401);
            expect(res.body).toEqual(errorBody(401));
        });

        it("answers 403 to an employee", async () => {
            const res = await employee.get(HIKES_URL);

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
        });

        it("answers 403 to a warden", async () => {
            const res = await warden.get(HIKES_URL);

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
        });

        it("answers 403 to a hiker who must change the password", async () => {
            // The account is created by a staff booking in "registered" mode, after the reset that deletes it
            const booking = await employee.post(RESERVATIONS_URL).send({
                date: tomorrow,
                slot: "13:00",
                partySize: 2,
                hiker: { mode: "registered", fullname: "Anna First", mobile_number: "+39 333 1112222", email: "anna.first@mountainhut.test" },
            });
            expect(booking.status).toBe(201);
            const newHiker = request.agent(app);
            const login = await newHiker.post(SESSION_URL).send({ email: "anna.first@mountainhut.test", password: booking.body.initialPassword });
            expect(login.status).toBe(201);
            expect(login.body.must_change_password).toBe(true);

            // The hiker has no hikes: without the password-change guard the answer would be 200 with []
            const res = await newHiker.get(HIKES_URL);

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
        });

        it("lists only the hiker's own hikes, most recent planned departure first, with every field and their state", async () => {
            // Laura's hikes 2 and 3 are not in Mario's list
            const { res, before, after } = await listHikes(mario);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([withTimes(MARIO_CANCELLED), withTimes(MARIO_ACTIVE), withTimes(MARIO_COMPLETED)]);
            expectMostRecentDepartureFirst(res.body);
            for (const hike of res.body) expectStatusMatchesTimes(hike, before, after);
        });
    });

    describe("behaviour", () => {
        it("shows a registered hike and an overdue hike, with their state", async () => {
            // Mario's hikes 1, 4 and 5 are not in Laura's list
            const { res, before, after } = await listHikes(laura);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([withTimes(LAURA_REGISTERED), withTimes(LAURA_OVERDUE)]);
            expectMostRecentDepartureFirst(res.body);
            for (const hike of res.body) expectStatusMatchesTimes(hike, before, after);
        });

        it("returns an empty list to a hiker with no hikes", async () => {
            // A new account registered through the API, after the reset that deletes it
            const account = await request(app).post(ACCOUNTS_URL).send({
                fullname: "Nora Nohikes",
                mobile_number: "+39 333 0001111",
                email: "nora.nohikes@mountainhut.test",
                password: PASSWORD,
            });
            expect(account.status).toBe(201);
            const newHiker = await loginAs("nora.nohikes@mountainhut.test");

            const res = await newHiker.get(HIKES_URL);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([]);
        });
    });
});
