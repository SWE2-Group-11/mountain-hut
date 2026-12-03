import { expect } from "vitest";
import request from "supertest";
import { app } from "../app";
import { dayFromToday, loginAs, resetTestDatabase, MARIO, LAURA, EMPLOYEE, WARDEN } from "./helpers";

/*
 * Shared setup for the integration tests of the hike endpoints.
 */

export type Agent = Awaited<ReturnType<typeof loginAs>>;

/**
 * Seeds the database and logs in Mario, Laura, the employee and the warden, for a beforeAll.
 * Sessions live in memory and survive the reset before each test; the in-memory database starts
 * empty, so it is seeded here for the accounts to exist.
 */
export const loginSeedRoles = async () => {
    resetTestDatabase();
    return {
        mario: await loginAs(MARIO),
        laura: await loginAs(LAURA),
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
