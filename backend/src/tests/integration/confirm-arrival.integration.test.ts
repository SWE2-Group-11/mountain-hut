import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { resetTestDatabase } from "../helpers";
import {
    errorBody,
    loginHikerWhoMustChangePassword,
    loginSeedRoles,
    SEED_ACTIVE_HIKE as ACTIVE_HIKE,
    SEED_CANCELLED_HIKE,
    SEED_COMPLETED_HIKE,
    SEED_OVERDUE_HIKE as OVERDUE_HIKE,
    SEED_REGISTERED_HIKE as REGISTERED_HIKE,
    TIMESTAMP,
    type Agent,
} from "../hike-test-helpers";

/*
 * MH-187 Confirm safe arrival (story MH-22) - integration tests.
 * Requirement: a hiker marks their own hike as safely completed, so the hut knows no follow-up
 * action is required. A hike not started yet becomes cancelled.
 *
 * The clock is not faked: the seed times are computed by SQLite's real "now", so faking the
 * JavaScript clock would no longer match them. The seed's margins (at least one hour) keep each
 * hike in its state while the tests run.
 */
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const completionUrl = (hikeId: number | string): string => `/api/v1/hikes/${hikeId}/completion`;

// Seed hikes: see hike-test-helpers. No hike has id 99.
const COMPLETED_HIKE_ID = SEED_COMPLETED_HIKE.id;
const CANCELLED_HIKE_ID = SEED_CANCELLED_HIKE.id;
const MISSING_HIKE_ID = 99;

type HikeBody = {
    id: number;
    destination: string;
    route: string;
    passagePoints: string[];
    plannedDepartureAt: string;
    expectedReturnAt: string;
    completedAt: string;
};

describe("POST /api/v1/hikes/:hikeId/completion", () => {
    let mario: Agent;
    let laura: Agent;
    let employee: Agent;
    let warden: Agent;

    // Each role logs in once (see loginSeedRoles): sessions survive the reset before each test.
    beforeAll(async () => {
        ({ mario, laura, employee, warden } = await loginSeedRoles());
    });

    beforeEach(resetTestDatabase);

    /** Sends the completion and records the time just before (truncated to the second) and just after it. */
    const complete = async (agent: Agent, hikeId: number) => {
        const before = Math.floor(Date.now() / 1000) * 1000;
        const res = await agent.post(completionUrl(hikeId));
        const after = Date.now();
        return { res, before, after };
    };

    /** Checks the fields of a completed hike that do not depend on the clock, and the format of the times. */
    const expectCompletedHike = (body: HikeBody, seed: Omit<HikeBody, "plannedDepartureAt" | "expectedReturnAt" | "completedAt">, before: number, after: number): void => {
        expect(body).toEqual({
            ...seed,
            plannedDepartureAt: expect.stringMatching(TIMESTAMP),
            expectedReturnAt: expect.stringMatching(TIMESTAMP),
            completedAt: expect.stringMatching(TIMESTAMP),
        });
        const completedAt = Date.parse(body.completedAt);
        expect(completedAt).toBeGreaterThanOrEqual(before);
        expect(completedAt).toBeLessThanOrEqual(after);
    };

    /** Follow-up of a refused request: the owner can still complete the hike, so it was not changed. */
    const expectStillOpen = async (owner: Agent, seed: Omit<HikeBody, "plannedDepartureAt" | "expectedReturnAt" | "completedAt">): Promise<void> => {
        const { res, before, after } = await complete(owner, seed.id);
        expect(res.status).toBe(200);
        expectCompletedHike(res.body, seed, before, after);
    };

    describe("access", () => {
        it("answers 401 to a visitor and leaves the hike unchanged", async () => {
            const res = await request(app).post(completionUrl(ACTIVE_HIKE.id));

            expect(res.status).toBe(401);
            expect(res.body).toEqual(errorBody(401));
            await expectStillOpen(mario, ACTIVE_HIKE);
        });

        it("answers 403 to an employee and leaves the hike unchanged", async () => {
            const res = await employee.post(completionUrl(ACTIVE_HIKE.id));

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
            await expectStillOpen(mario, ACTIVE_HIKE);
        });

        it("answers 403 to a warden and leaves the hike unchanged", async () => {
            const res = await warden.post(completionUrl(ACTIVE_HIKE.id));

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
            await expectStillOpen(mario, ACTIVE_HIKE);
        });

        it("answers 403 to a hiker who must change the password, before looking up the hike", async () => {
            // The account is created by a staff booking in "registered" mode, after the reset that deletes it
            const newHiker = await loginHikerWhoMustChangePassword(employee);

            // The hike does not exist: without the password-change guard the answer would be 404, not 403
            const res = await newHiker.post(completionUrl(MISSING_HIKE_ID));

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
        });

        // The hiker, the only allowed role, is covered by the behaviour tests below with their own hikes.
    });

    describe("validation of hikeId", () => {
        it("answers 400 when hikeId is not positive", async () => {
            const res = await mario.post(completionUrl(0));

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
        });

        it("answers 400 when hikeId is not an integer", async () => {
            const res = await mario.post(completionUrl("1.5"));

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
        });
    });

    describe("behaviour", () => {
        it("completes an active hike of the hiker at the current time, after its departure", async () => {
            const { res, before, after } = await complete(mario, ACTIVE_HIKE.id);

            expect(res.status).toBe(200);
            expectCompletedHike(res.body, ACTIVE_HIKE, before, after);
            expect(Date.parse(res.body.completedAt)).toBeGreaterThanOrEqual(Date.parse(res.body.plannedDepartureAt));

            const again = await mario.post(completionUrl(ACTIVE_HIKE.id));
            expect(again.status).toBe(409);
            expect(again.body).toEqual(errorBody(409));
        });

        it("completes an overdue hike: back late but safe", async () => {
            const { res, before, after } = await complete(laura, OVERDUE_HIKE.id);

            expect(res.status).toBe(200);
            expectCompletedHike(res.body, OVERDUE_HIKE, before, after);
            expect(Date.parse(res.body.completedAt)).toBeGreaterThanOrEqual(Date.parse(res.body.plannedDepartureAt));
            expect(Date.parse(res.body.completedAt)).toBeGreaterThan(Date.parse(res.body.expectedReturnAt));

            const again = await laura.post(completionUrl(OVERDUE_HIKE.id));
            expect(again.status).toBe(409);
            expect(again.body).toEqual(errorBody(409));
        });

        it("cancels a hike that has not started yet: completedAt is before the departure", async () => {
            const { res, before, after } = await complete(laura, REGISTERED_HIKE.id);

            expect(res.status).toBe(200);
            expectCompletedHike(res.body, REGISTERED_HIKE, before, after);
            expect(Date.parse(res.body.completedAt)).toBeLessThan(Date.parse(res.body.plannedDepartureAt));

            const again = await laura.post(completionUrl(REGISTERED_HIKE.id));
            expect(again.status).toBe(409);
            expect(again.body).toEqual(errorBody(409));
        });

        it("answers 404 for a hike that does not exist", async () => {
            const res = await mario.post(completionUrl(MISSING_HIKE_ID));

            expect(res.status).toBe(404);
            expect(res.body).toEqual(errorBody(404));
        });

        it("answers 403 for another hiker's hike and leaves it unchanged", async () => {
            const res = await mario.post(completionUrl(OVERDUE_HIKE.id));

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
            await expectStillOpen(laura, OVERDUE_HIKE);
        });

        it("answers 409 for a hike already completed", async () => {
            const res = await mario.post(completionUrl(COMPLETED_HIKE_ID));

            expect(res.status).toBe(409);
            expect(res.body).toEqual(errorBody(409));
        });

        it("answers 409 for a hike already cancelled", async () => {
            const res = await mario.post(completionUrl(CANCELLED_HIKE_ID));

            expect(res.status).toBe(409);
            expect(res.body).toEqual(errorBody(409));
        });
    });
});
