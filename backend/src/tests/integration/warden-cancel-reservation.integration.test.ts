import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { availableSeats, dayFromToday, loginAs, resetTestDatabase, MARIO, LAURA, EMPLOYEE, WARDEN, errorBody } from "../helpers";
import { clearInbox, emailsTo, inbox } from "../fake-mail-sender";

vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

/*
 * Cancel a reservation (story MH-15) - integration tests.
 * Requirement: the warden can cancel any reservation;
 * the hiker of a registered booking is notified by email.
 *
 * Seed: booking 1 (Mario, D1 12:00, 2 seats) and booking 4 (temporary hiker, no account, D2 12:00, 3 seats).
 * Free seats: D1 12:00 = 7 | D2 12:00 = 13.
 * The hiker's own cancellation (MH-8) is tested in cancel-booking.integration.test.ts.
 */

const RESERVATIONS_URL = "/api/v1/reservations";
const D1 = dayFromToday(1);
const D2 = dayFromToday(2);

let mario: TestAgent;
let laura: TestAgent;
let employee: TestAgent;
let warden: TestAgent;

// Each role logs in once: sessions survive the reset before each test.
beforeAll(async () => {
    resetTestDatabase();
    mario = await loginAs(MARIO);
    laura = await loginAs(LAURA);
    employee = await loginAs(EMPLOYEE);
    warden = await loginAs(WARDEN);
});

beforeEach(() => {
    resetTestDatabase();
    clearInbox();
});

describe("DELETE /api/v1/reservations/:reservationId by the warden", () => {
    describe("access", () => {
        // The warden's access is the first behaviour test
        it("answers 401 to a visitor", async () => {
            const res = await request(app).delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(401);
            expect(res.body).toEqual(errorBody(401));
        });

        it("answers 403 to a hiker cancelling another hiker's reservation", async () => {
            const res = await laura.delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
        });

        it("answers 403 to an employee", async () => {
            const res = await employee.delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
            expect(await availableSeats(D1, "12:00")).toBe(7);
        });
    });

    describe("behaviour", () => {
        it("cancels a hiker's reservation, gives its seats back and emails the hiker", async () => {
            const res = await warden.delete(`${RESERVATIONS_URL}/1`);

            expect(res.status).toBe(204);
            expect((await mario.get(RESERVATIONS_URL)).body.map((b: { id: number }) => b.id)).toEqual([3]);
            expect(await availableSeats(D1, "12:00")).toBe(9);
            await vi.waitFor(() => expect(emailsTo(MARIO)).toHaveLength(1));
            expect(emailsTo(MARIO)[0].subject).toContain("cancelled");
            expect(emailsTo(MARIO)[0].text).toContain("MH-000001");
        });

        it("cancels a temporary hiker's reservation without sending any email", async () => {
            const res = await warden.delete(`${RESERVATIONS_URL}/4`);

            expect(res.status).toBe(204);
            expect(await availableSeats(D2, "12:00")).toBe(16);
            // To prove that nothing was sent without waiting: a later email must be the only one
            await warden.delete(`${RESERVATIONS_URL}/1`);
            await vi.waitFor(() => expect(inbox).toHaveLength(1));
            expect(inbox[0].to).toBe(MARIO);
        });

        it("answers 404 when the reservation does not exist", async () => {
            const res = await warden.delete(`${RESERVATIONS_URL}/9999`);

            expect(res.status).toBe(404);
            expect(res.body).toEqual(errorBody(404));
        });
    });
});