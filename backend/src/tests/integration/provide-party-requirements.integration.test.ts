import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import type TestAgent from "supertest/lib/agent";
import { db } from "../../database/database";
import {
    resetTestDatabase, dayFromToday, loginAs, createHikerWithoutBookings,
    NEW_HIKER,
} from "../helpers";

vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

/*
 * Provide party requirements - integration tests.
 * They go through the real HTTP stack (session, role check, validation, controller, DAO)
 * and the real in-memory database, and check through GET /reservations what is stored
 * for the kitchen. NEW_HIKER has no booking in the seed.
 */
const RESERVATIONS_URL = "/api/v1/reservations";

// No endpoint shows a requirement without a booking: counted in the database
const countRequirements = (): number =>
    (db.prepare("SELECT COUNT(*) AS n FROM dietary_requirement").get() as { n: number }).n;

describe("Provide party requirements - integration", () => {
    const tomorrow = dayFromToday(1);
    const reservation = (partySize: number, requirements?: unknown) =>
        ({ date: tomorrow, slot: "13:00", partySize, requirements });

    let hiker: TestAgent;

    beforeAll(async () => {
        resetTestDatabase();
        createHikerWithoutBookings();
        hiker = await loginAs(NEW_HIKER);
    });

    beforeEach(() => {
        resetTestDatabase();
        createHikerWithoutBookings();
    });

    describe("saving the requirements with the booking", () => {
        it("stores every requirement with the new booking, in the order they were sent", async () => {
            const requirements = [
                { hasAllergies: true, details: "1 peanut allergy" },
                { hasAllergies: false, details: "2 vegetarians" },
            ];

            const res = await hiker.post(RESERVATIONS_URL).send(reservation(4, requirements));

            expect(res.status).toBe(201);
            expect(res.body.requirements).toEqual(requirements);
            const stored = await hiker.get(RESERVATIONS_URL);
            expect(stored.body).toEqual([expect.objectContaining({ id: res.body.id, requirements })]);
        });
    });

    describe("validation (400)", () => {
        it.each([
            ["details made only of spaces",
                [{ hasAllergies: false, details: "2 vegetarians" }, { hasAllergies: true, details: " " }]],
            ["a requirement without the allergy flag", [{ details: "1 vegan" }]],
            ["a requirement without details", [{ hasAllergies: false }]],
        ])("rejects %s and saves neither the booking nor the requirements", async (_label, requirements) => {
            const res = await hiker.post(RESERVATIONS_URL).send(reservation(3, requirements));

            expect(res.status).toBe(400);
            expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.stringMatching(/^requirements/) });
            expect((await hiker.get(RESERVATIONS_URL)).body).toEqual([]);
        });
    });

    describe("capacity (409)", () => {
        it("saves neither the booking nor the requirements when the capacity check fails", async () => {
            const requirements = countRequirements();

            const res = await hiker.post(RESERVATIONS_URL).send({
                date: tomorrow, slot: "12:00", partySize: 8, // only 7 free
                requirements: [{ hasAllergies: false, details: "2 vegetarians" }],
            });

            expect(res.status).toBe(409);
            expect(res.body).toEqual({ code: 409, name: expect.any(String), message: expect.any(String) });
            expect((await hiker.get(RESERVATIONS_URL)).body).toEqual([]);
            expect(countRequirements()).toBe(requirements);
        });
    });
});
