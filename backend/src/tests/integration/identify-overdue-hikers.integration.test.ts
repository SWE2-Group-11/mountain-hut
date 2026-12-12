import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../../app";
import { db } from "../../database/database";
import { resetTestDatabase, errorBody } from "../helpers";
import { loginSeedRoles, SEED_ACTIVE_HIKE, SEED_OVERDUE_HIKE, TIMESTAMP, withTimes, type Agent } from "../hike-test-helpers";

/*
 * Identify overdue hikers - integration tests.
 * Requirement: a hiker who has not confirmed the return 2 hours after the expected time is missing;
 * the staff can list the missing hikers and are shown an alert every hour until 6 hours, and when
 * the hiker returns.
 *
 * In the seed no hike is missing: hike 3 (Laura) is only 1 hour overdue. No endpoint can create a
 * hike that is already 2 hours late, nor an alert (the background check creates them), so makeMissing
 * and addAlert write directly in the database.
 * The clock is not faked: the seed times are computed by SQLite's real "now".
 * The 2 and 7 hour limits are covered by the unit tests of hike-alert-rules.
 */

const MISSING_HIKES_URL = "/api/v1/hikes/active?missing=true";
const ALERTS_URL = "/api/v1/hikes/alerts";
const completionUrl = (hikeId: number): string => `/api/v1/hikes/${hikeId}/completion`;

const MISSING_HIKE = {
    ...SEED_OVERDUE_HIKE,
    hiker: { id: 4, fullname: "Laura Bianchi", mobileNumber: "+39 347 987 6543", emergencyContact: null },
    overdue: true,
};

const LAURA_HIKE = { hikeId: SEED_OVERDUE_HIKE.id, hikerName: "Laura Bianchi", destination: SEED_OVERDUE_HIKE.destination };
const MARIO_HIKE = { hikeId: SEED_ACTIVE_HIKE.id, hikerName: "Mario Rossi", destination: SEED_ACTIVE_HIKE.destination };

/** Makes a seed hike missing: departed 6 hours ago, expected back 3 hours ago. */
const makeMissing = (hikeId: number): void => {
    db.prepare(`UPDATE hike SET planned_departure_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-6 hours'),
                                expected_return_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-3 hours')
                WHERE id = ?`).run(hikeId);
};

/**
 * Saves an alert as the background check would: no endpoint creates them.
 * The ids restart from 1 at every reset.
 */
const addAlert = (hikeId: number, kind: "overdue" | "returned", overdueHours: number | null = null): void => {
    db.prepare(`INSERT INTO hike_alert (hike_id, kind, overdue_hours, created_at)
                VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`).run(hikeId, kind, overdueHours);
};

const alertOf = (id: number, kind: "overdue" | "returned", overdueHours: number | null, hike = LAURA_HIKE) => ({
    id, ...hike, expectedReturnAt: expect.stringMatching(TIMESTAMP),
    kind, overdueHours, createdAt: expect.stringMatching(TIMESTAMP),
});

let mario: Agent;
let laura: Agent;
let employee: Agent;
let warden: Agent;

// Each role logs in once (see loginSeedRoles): sessions survive the reset before each test.
beforeAll(async () => {
    ({ mario, laura, employee, warden } = await loginSeedRoles());
});

describe("GET /api/v1/hikes/active?missing=true", () => {
    beforeEach(() => {
        resetTestDatabase();
        makeMissing(SEED_OVERDUE_HIKE.id);
    });

    describe("access", () => {
        it("answers 401 to a visitor", async () => {
            const res = await request(app).get(MISSING_HIKES_URL);

            expect(res.status).toBe(401);
            expect(res.body).toEqual(errorBody(401));
        });

        it("answers 403 to a hiker", async () => {
            const res = await mario.get(MISSING_HIKES_URL);

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
        });

        it.each([
            ["an employee", () => employee],
            ["a warden", () => warden],
        ])("lists the missing hikers for %s", async (_role, agent) => {
            const res = await agent().get(MISSING_HIKES_URL);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([withTimes(MISSING_HIKE)]);
        });
    });

    describe("validation", () => {
        it("answers 400 when missing is not true or false", async () => {
            const res = await employee.get("/api/v1/hikes/active?missing=yes");

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
        });
    });

    describe("behaviour", () => {
        it("does not list a hike less than 2 hours past its expected return", async () => {
            // The seed hike 3 is only 1 hour overdue
            resetTestDatabase();

            const res = await employee.get(MISSING_HIKES_URL);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([]);
        });

        it("removes a missing hiker from the list once the return is confirmed", async () => {
            expect((await laura.post(completionUrl(MISSING_HIKE.id)).send({ action: "confirm_return" })).status).toBe(200);

            const res = await employee.get(MISSING_HIKES_URL);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([]);
        });

        it("lists every active hike, missing ones included, with missing=false", async () => {
            const res = await employee.get("/api/v1/hikes/active?missing=false");

            expect(res.status).toBe(200);
            expect(res.body.map((hike: { id: number }) => hike.id)).toEqual([3, 1, 6]);
        });
    });
});

describe("GET /api/v1/hikes/alerts", () => {
    beforeEach(() => {
        resetTestDatabase();
        makeMissing(SEED_OVERDUE_HIKE.id);
        addAlert(SEED_OVERDUE_HIKE.id, "overdue", 2); // id 1
        addAlert(SEED_OVERDUE_HIKE.id, "overdue", 3); // id 2
    });

    describe("access", () => {
        it("answers 401 to a visitor", async () => {
            const res = await request(app).get(ALERTS_URL);

            expect(res.status).toBe(401);
            expect(res.body).toEqual(errorBody(401));
        });

        it("answers 403 to a hiker", async () => {
            const res = await mario.get(ALERTS_URL);

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
        });

        it.each([
            ["an employee", () => employee],
            ["a warden", () => warden],
        ])("lists the alerts for %s", async (_role, agent) => {
            const res = await agent().get(ALERTS_URL);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([alertOf(2, "overdue", 3)]);
        });
    });

    describe("validation", () => {
        it.each([
            ["negative", "-1"],
            ["not a whole number", "1.5"],
        ])("answers 400 when afterId is %s", async (_label, afterId) => {
            const res = await employee.get(ALERTS_URL).query({ afterId });

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
        });
    });

    describe("behaviour", () => {
        it("returns every alert after the given id, in order", async () => {
            addAlert(SEED_OVERDUE_HIKE.id, "overdue", 4); // id 3

            const res = await employee.get(ALERTS_URL).query({ afterId: 1 });

            expect(res.body).toEqual([alertOf(2, "overdue", 3), alertOf(3, "overdue", 4)]);
        });

        it("hides the overdue alerts only of the hikes whose hiker returned", async () => {
            makeMissing(SEED_ACTIVE_HIKE.id);
            addAlert(SEED_ACTIVE_HIKE.id, "overdue", 2); // id 3
            expect((await mario.post(completionUrl(SEED_ACTIVE_HIKE.id)).send({ action: "confirm_return" })).status).toBe(200);
            addAlert(SEED_ACTIVE_HIKE.id, "returned"); // id 4
            addAlert(SEED_OVERDUE_HIKE.id, "overdue", 4); // id 5

            const res = await employee.get(ALERTS_URL).query({ afterId: 1 });

            expect(res.status).toBe(200);
            expect(res.body).toEqual([
                alertOf(2, "overdue", 3),
                alertOf(4, "returned", null, MARIO_HIKE),
                alertOf(5, "overdue", 4),
            ]);
        });

        it("returns the latest alert of each hike on the first request", async () => {
            makeMissing(SEED_ACTIVE_HIKE.id);
            addAlert(SEED_ACTIVE_HIKE.id, "overdue", 2); // id 3

            const res = await employee.get(ALERTS_URL);

            expect(res.status).toBe(200);
            expect(res.body).toEqual([alertOf(2, "overdue", 3), alertOf(3, "overdue", 2, MARIO_HIKE)]);
        });
    });
});
