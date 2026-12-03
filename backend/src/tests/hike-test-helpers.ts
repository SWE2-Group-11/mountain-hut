import { expect } from "vitest";
import request from "supertest";
import { app } from "../app";
import { dayFromToday, loginAs, resetTestDatabase, MARIO, LAURA, EMPLOYEE, WARDEN } from "./helpers";

/*
 * Shared setup for the integration tests of the hike endpoints (confirm arrival, view active hikes,
 * list the hiker's hikes). The seed hikes are in fixtures/seed.sql.
 */

export type Agent = Awaited<ReturnType<typeof loginAs>>;

/** A UTC time formatted YYYY-MM-DDTHH:mm:ssZ, as the API returns the hike times. */
export const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** The ErrorDTO body of an error response. */
export const errorBody = (code: number) => ({ code, name: expect.any(String), message: expect.any(String) });

/** Elena, the seed hiker added after the seed accounts (fixtures/seed.sql), with the password of Mario. */
export const ELENA = "elena.conti@mountainhut.test";

// Seed hikes 1 (Mario, active), 2 (Laura, registered), 3 (Laura, overdue), 4 (Mario, completed),
// 5 (Mario, cancelled), 6 (Elena, active): the fields that do not depend on the clock.
export const SEED_ACTIVE_HIKE = {
    id: 1,
    destination: "Viso Mozzo",
    route: "via the Chiaretto lake",
    passagePoints: ["Pian del Re", "Chiaretto lake"],
};
export const SEED_REGISTERED_HIKE = {
    id: 2,
    destination: "Monte Granero",
    route: "along the ridge from the hut",
    passagePoints: [] as string[],
};
export const SEED_OVERDUE_HIKE = {
    id: 3,
    destination: "Colle delle Traversette",
    route: "via the Po springs",
    passagePoints: ["Pian del Re", "Fiorenza lake"],
};
export const SEED_COMPLETED_HIKE = {
    id: 4,
    destination: "Chiaretto lake",
    route: "short loop from the hut",
    passagePoints: [] as string[],
};
export const SEED_CANCELLED_HIKE = {
    id: 5,
    destination: "Monte Granero",
    route: "along the ridge from the hut",
    passagePoints: [] as string[],
};
export const SEED_IN_PROGRESS_HIKE = {
    id: 6,
    destination: "Punta Udine",
    route: "along the Viso lakes path",
    passagePoints: ["Pian del Re", "Lausetto lake"],
};

/** An expected list item: the given fields, and the planned times in the UTC format. */
export const withTimes = <T extends object>(hike: T) => ({
    ...hike,
    plannedDepartureAt: expect.stringMatching(TIMESTAMP),
    expectedReturnAt: expect.stringMatching(TIMESTAMP),
});

/**
 * Seeds the database and logs in Mario, Laura, Elena, the employee and the warden, for a beforeAll.
 * Sessions live in memory and survive the reset before each test; the in-memory database starts
 * empty, so it is seeded here for the accounts to exist.
 */
export const loginSeedRoles = async () => {
    resetTestDatabase();
    return {
        mario: await loginAs(MARIO),
        laura: await loginAs(LAURA),
        elena: await loginAs(ELENA),
        employee: await loginAs(EMPLOYEE),
        warden: await loginAs(WARDEN),
    };
};

// A hiker created by staff with an account: the initial password must be changed at the first login
const STAFF_CREATED_HIKER = {
    fullname: "Anna First",
    mobile_number: "+39 333 1112222",
    email: "anna.first@mountainhut.test",
};

/**
 * Creates a hiker account through a staff booking in "registered" mode (tomorrow 13:00, party of 2)
 * and logs it in with the initial password, so it must change the password. The account has no hikes.
 * The booking emails the initial password: the test file must mock the mail sender.
 */
export const loginHikerWhoMustChangePassword = async (employee: Agent): Promise<Agent> => {
    const booking = await employee
        .post("/api/v1/reservations")
        .send({ date: dayFromToday(1), slot: "13:00", partySize: 2, hiker: { mode: "registered", ...STAFF_CREATED_HIKER } });
    expect(booking.status).toBe(201);

    const hiker = request.agent(app);
    const login = await hiker
        .post("/api/v1/session")
        .send({ email: STAFF_CREATED_HIKER.email, password: booking.body.initialPassword });
    expect(login.status).toBe(201);
    expect(login.body.must_change_password).toBe(true);
    return hiker;
};
