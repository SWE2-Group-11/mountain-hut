import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { resetTestDatabase } from "../helpers";
import {
    ELENA,
    errorBody,
    loginSeedRoles,
    SEED_ACTIVE_HIKE,
    SEED_IN_PROGRESS_HIKE,
    SEED_OVERDUE_HIKE,
    withTimes,
    type Agent
} from "../hike-test-helpers";

/*
 * View active hikes (story MH-21) - integration tests.
 * Requirement: the staff see every hike in progress (departed and not completed yet), with the
 * hiker's contacts, so they can monitor the expected return times. Overdue hikes are flagged.
 *
 * The clock is not faked: the seed times are computed by SQLite's real "now", so faking the
 * JavaScript clock would no longer match them. The seed's margins (at least one hour) keep each
 * hike in its state while the tests run.
 */

const ACTIVE_HIKES_URL = "/api/v1/hikes/active";
const completionUrl = (hikeId: number): string => `/api/v1/hikes/${hikeId}/completion`;
const ACCOUNTS_URL = "/api/v1/accounts";

// Seed hikes 1 (Mario, active), 2 (Laura, registered), 3 (Laura, overdue), 4 (Mario, completed),
// 5 (Mario, cancelled), 6 (Elena, active). Only 1, 3 and 6 are in progress.
const OVERDUE_HIKE = {
    ...SEED_OVERDUE_HIKE,
    hiker: { id: 4, fullname: "Laura Bianchi", mobileNumber: "+39 347 987 6543", emergencyContact: null },
    overdue: true,
};
const ACTIVE_HIKE = {
    ...SEED_ACTIVE_HIKE,
    hiker: { id: 3, fullname: "Mario Rossi", mobileNumber: "+39 333 123 4567", emergencyContact: "Giulia Rossi, +39 333 765 4321" },
    overdue: false,
};
// Elena's account id follows the seed accounts: read in beforeAll
const inProgressHike = (elenaId: number) => ({
    ...SEED_IN_PROGRESS_HIKE,
    hiker: { id: elenaId, fullname: "Elena Conti", mobileNumber: "+39 345 222 3344", emergencyContact: "Marco Conti, +39 345 999 8877" },
    overdue: false,
});

type ActiveHikeBody = {
    id: number;
    plannedDepartureAt: string;
    expectedReturnAt: string;
    overdue: boolean;
};

describe("GET /api/v1/hikes/active", () => {
    let mario: Agent;
    let laura: Agent;
    let elena: Agent;
    let employee: Agent;
    let warden: Agent;
    let IN_PROGRESS_HIKE: ReturnType<typeof inProgressHike>;

    // Each role logs in once (see loginSeedRoles): sessions survive the reset before each test.
    beforeAll(async () => {
        ({ mario, laura, elena, employee, warden } = await loginSeedRoles());
        // Elena's account id, as the hiker search gives it to the staff
        const found = await employee.get(ACCOUNTS_URL).query({ email: ELENA });
        expect(found.status).toBe(200);
        IN_PROGRESS_HIKE = inProgressHike(found.body[0].id);
    });

    beforeEach(resetTestDatabase);

    /** Lists the active hikes and records the time just before (truncated to the second) and just after the request. */
    const listActive = async (agent: Agent) => {
        const before = Math.floor(Date.now() / 1000) * 1000;
        const res = await agent.get(ACTIVE_HIKES_URL);
        const after = Date.now();
        return { res, before, after };
    };

    /**
     * Checks the seed list: only the overdue hike and the two active hikes, earliest expected return first,
     * with every field. Every hike has departed, returns after its departure, and is flagged overdue
     * only if its expected return has passed.
     */
    const expectSeedList = (body: ActiveHikeBody[], before: number, after: number): void => {
        expect(body).toEqual([withTimes(OVERDUE_HIKE), withTimes(ACTIVE_HIKE), withTimes(IN_PROGRESS_HIKE)]);
        for (const hike of body) {
            const departure = Date.parse(hike.plannedDepartureAt);
            const expectedReturn = Date.parse(hike.expectedReturnAt);
            expect(departure).toBeLessThanOrEqual(before);
            expect(departure).toBeLessThan(expectedReturn);
        }
        const [overdue, ...inTime] = body;
        expect(Date.parse(overdue.expectedReturnAt)).toBeLessThan(before);
        for (const hike of inTime) expect(Date.parse(hike.expectedReturnAt)).toBeGreaterThan(after);
    };

    describe("access", () => {
        it("answers 401 to a visitor", async () => {
            const res = await request(app).get(ACTIVE_HIKES_URL);

            expect(res.status).toBe(401);
            expect(res.body).toEqual(errorBody(401));
        });

        it("answers 403 to a hiker", async () => {
            const res = await mario.get(ACTIVE_HIKES_URL);

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
        });

        it("lists the active hikes for an employee", async () => {
            const { res, before, after } = await listActive(employee);

            expect(res.status).toBe(200);
            expectSeedList(res.body, before, after);
        });

        it("lists the active hikes for a warden", async () => {
            const { res, before, after } = await listActive(warden);

            expect(res.status).toBe(200);
            expectSeedList(res.body, before, after);
        });
    });

    describe("behaviour", () => {
        it("lists only the departed, not completed hikes, earliest expected return first, with all their fields", async () => {
            // The registered, completed and cancelled hikes of the seed are not in the list
            const { res, before, after } = await listActive(employee);

            expect(res.status).toBe(200);
            expectSeedList(res.body, before, after);
        });

        it("removes a hike from the list once its hiker confirms the end", async () => {
            expect((await mario.post(completionUrl(ACTIVE_HIKE.id))).status).toBe(200);

            const res = await employee.get(ACTIVE_HIKES_URL);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([withTimes(OVERDUE_HIKE), withTimes(IN_PROGRESS_HIKE)]);
        });

        it("returns an empty list when no hike is active", async () => {
            expect((await mario.post(completionUrl(ACTIVE_HIKE.id))).status).toBe(200);
            expect((await laura.post(completionUrl(OVERDUE_HIKE.id))).status).toBe(200);
            expect((await elena.post(completionUrl(IN_PROGRESS_HIKE.id))).status).toBe(200);

            const res = await employee.get(ACTIVE_HIKES_URL);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([]);
        });
    });
});
