import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { toTimestamp } from "../../services/date-service";
import {
    resetTestDatabase, loginAs, createHikerWithoutBookings,
    MARIO, LAURA, EMPLOYEE, WARDEN, NEW_HIKER,
} from "../helpers";

/*
 * Register a hike (story MH-20) - integration tests.
 * Requirement: a hiker registers a planned hike (destination, route, passage points, planned
 * departure, expected return), possibly starting from a predefined (popular) hike.
 * Clarifications: two overlapping hikes cannot be registered (the latest is rejected); the hike
 * must be registered before it starts. Team decision: no registration while a hike is in progress.
 *
 * The clock is not faked: the seed times are computed by SQLite's real "now". New hikes are
 * placed at least one hour away from now, so the tests do not depend on how long they take.
 */

const HIKES_URL = "/api/v1/hikes";
const POPULAR_URL = "/api/v1/hikes/popular";

/** A UTC timestamp in the API format, `hours` from now (negative for the past). */
const at = (hours: number): string => toTimestamp(new Date(Date.now() + hours * 60 * 60 * 1000));

/** A valid registration from `departure` to `back`, in hours from now. */
const hikeRequest = (departure: number, back: number) => ({
    destination: "Monte Granero",
    route: "along the ridge from the hut",
    passagePoints: ["Pian del Re", "Fiorenza lake"],
    plannedDepartureAt: at(departure),
    expectedReturnAt: at(back),
});

const errorBody = (code: number) => ({ code, name: expect.any(String), message: expect.any(String) });

/** The hikes of the hiker behind `agent`, read through the API. */
const hikesOf = async (agent: TestAgent) => (await agent.get(HIKES_URL)).body;

describe("POST /api/v1/hikes", () => {
    let mario: TestAgent;
    let laura: TestAgent;
    let hiker: TestAgent;
    let employee: TestAgent;
    let warden: TestAgent;

    // Each role logs in once: sessions live in memory and survive the reset before each test.
    // NEW_HIKER has no hikes, so it can register; Mario (active hike) and Laura (overdue hike) cannot.
    beforeAll(async () => {
        resetTestDatabase();
        createHikerWithoutBookings();
        mario = await loginAs(MARIO);
        laura = await loginAs(LAURA);
        hiker = await loginAs(NEW_HIKER);
        employee = await loginAs(EMPLOYEE);
        warden = await loginAs(WARDEN);
    });

    beforeEach(() => {
        resetTestDatabase();
        createHikerWithoutBookings();
    });

    describe("access", () => {
        it("answers 401 to a visitor", async () => {
            const res = await request(app).post(HIKES_URL).send(hikeRequest(24, 30));

            expect(res.status).toBe(401);
            expect(res.body).toEqual(errorBody(401));
        });

        it.each([["employee", () => employee], ["warden", () => warden]])(
            "answers 403 to the %s",
            async (_role, agent) => {
                const res = await agent().post(HIKES_URL).send(hikeRequest(24, 30));

                expect(res.status).toBe(403);
                expect(res.body).toEqual(errorBody(403));
            },
        );
    });

    describe("registration", () => {
        it("registers the hike and returns it with its id and no completion time", async () => {
            const body = hikeRequest(24, 30);

            const res = await hiker.post(HIKES_URL).send(body);

            expect(res.status).toBe(201);
            expect(res.body).toEqual({ id: expect.any(Number), ...body, completedAt: null });
            // Follow-up through the API: the hike is saved and has not departed yet
            expect(await hikesOf(hiker)).toEqual([{ ...res.body, status: "registered" }]);
        });

        it("registers a hike without passage points", async () => {
            const { passagePoints: _omitted, ...body } = hikeRequest(24, 30);

            const res = await hiker.post(HIKES_URL).send(body);

            expect(res.status).toBe(201);
            expect(res.body.passagePoints).toEqual([]);
        });
    });

    describe("validation", () => {
        it.each([
            ["destination missing", { destination: undefined }],
            ["destination blank", { destination: "   " }],
            ["route missing", { route: undefined }],
            ["route blank", { route: "   " }],
            ["a blank passage point", { passagePoints: ["Pian del Re", "  "] }],
            ["plannedDepartureAt missing", { plannedDepartureAt: undefined }],
            ["plannedDepartureAt with milliseconds", { plannedDepartureAt: at(24).replace("Z", ".000Z") }],
            ["expectedReturnAt missing", { expectedReturnAt: undefined }],
            ["expectedReturnAt equal to the departure", { expectedReturnAt: at(24) }],
        ])("answers 400 with %s and saves nothing", async (_case, change) => {
            const res = await hiker.post(HIKES_URL).send({ ...hikeRequest(24, 30), ...change });

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
            expect(await hikesOf(hiker)).toEqual([]);
        });

        it("answers 400 to a malformed JSON body", async () => {
            const res = await hiker.post(HIKES_URL)
                .set("Content-Type", "application/json")
                .send('{"destination": ');

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
        });

        it("answers 400 when the planned departure has already been reached and saves nothing", async () => {
            const res = await hiker.post(HIKES_URL).send(hikeRequest(-1, 5));

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
            expect(await hikesOf(hiker)).toEqual([]);
        });
    });

    describe("conflicts", () => {
        it.each([
            ["an active hike (Mario)", () => mario],
            ["an overdue hike (Laura)", () => laura],
        ])("answers 409 to a hiker with %s and saves nothing", async (_case, agent) => {
            const before = await hikesOf(agent());

            // 48 hours ahead: no overlap with the seed hikes, so only the hike in progress blocks it
            const res = await agent().post(HIKES_URL).send(hikeRequest(48, 54));

            expect(res.status).toBe(409);
            expect(res.body).toEqual(errorBody(409));
            expect(await hikesOf(agent())).toEqual(before);
        });

        it("answers 409 to a hike overlapping another planned hike and saves nothing", async () => {
            expect((await hiker.post(HIKES_URL).send(hikeRequest(24, 30))).status).toBe(201);

            const res = await hiker.post(HIKES_URL).send(hikeRequest(26, 28));

            expect(res.status).toBe(409);
            expect(res.body).toEqual(errorBody(409));
            expect(await hikesOf(hiker)).toHaveLength(1);
        });

        it.each([
            ["right after it", 30, 33],
            ["right before it", 20, 24],
        ])("accepts a hike that only touches another planned hike (%s)", async (_case, departure, back) => {
            expect((await hiker.post(HIKES_URL).send(hikeRequest(24, 30))).status).toBe(201);

            const res = await hiker.post(HIKES_URL).send(hikeRequest(departure, back));

            expect(res.status).toBe(201);
        });

        it("ignores a cancelled hike", async () => {
            const first = await hiker.post(HIKES_URL).send(hikeRequest(24, 30));
            expect(first.status).toBe(201);
            const cancellation = await hiker.post(`${HIKES_URL}/${first.body.id}/completion`).send({ action: "cancel" });
            expect(cancellation.status).toBe(200);

            const res = await hiker.post(HIKES_URL).send(hikeRequest(26, 28));

            expect(res.status).toBe(201);
        });
    });
});

describe("GET /api/v1/hikes/popular", () => {
    let hiker: TestAgent;
    let employee: TestAgent;
    let warden: TestAgent;

    beforeAll(async () => {
        resetTestDatabase();
        hiker = await loginAs(MARIO);
        employee = await loginAs(EMPLOYEE);
        warden = await loginAs(WARDEN);
    });

    beforeEach(() => {
        resetTestDatabase();
    });

    // The reference popular hikes of database/sql/seed.sql (seeded in every mode),
    // in the order the API returns them: by destination, then by id
    const ALL_POPULAR = [
        { id: 2, destination: "Colle delle Traversette", route: "via the Po springs and the Fiorenza lake", passagePoints: ["Pian del Re", "Fiorenza lake"] },
        { id: 1, destination: "Viso Mozzo", route: "via the Chiaretto lake", passagePoints: ["Pian del Re", "Chiaretto lake"] },
    ];

    describe("access", () => {
        it("answers 401 to a visitor", async () => {
            const res = await request(app).get(POPULAR_URL);

            expect(res.status).toBe(401);
            expect(res.body).toEqual(errorBody(401));
        });

        it.each([["employee", () => employee], ["warden", () => warden]])(
            "answers 403 to the %s",
            async (_role, agent) => {
                const res = await agent().get(POPULAR_URL);

                expect(res.status).toBe(403);
                expect(res.body).toEqual(errorBody(403));
            },
        );
    });

    describe("results", () => {
        it("returns all the popular hikes ordered by destination, with passage points in route order", async () => {
            const res = await hiker.get(POPULAR_URL);

            expect(res.status).toBe(200);
            expect(res.body).toEqual(ALL_POPULAR);
        });

        it("returns at most `limit` popular hikes", async () => {
            const res = await hiker.get(`${POPULAR_URL}?limit=1`);

            expect(res.status).toBe(200);
            expect(res.body).toEqual(ALL_POPULAR.slice(0, 1));
        });
    });

    describe("validation", () => {
        it.each(["0", "1.5"])("answers 400 to limit=%s", async (limit) => {
            const res = await hiker.get(`${POPULAR_URL}?limit=${limit}`);

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
        });
    });
});