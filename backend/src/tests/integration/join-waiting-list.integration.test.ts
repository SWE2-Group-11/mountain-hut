import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import type { ActiveReservationResponseDTO } from "../../models/dto/reservation-dto";
import { clearInbox, inbox } from "../fake-mail-sender";
import { ELENA } from "../hike-test-helpers";
import {
    ALPINE_MENU, EMPLOYEE, LAURA, MARIO, WARDEN,
    availableSeats, dayFromToday, errorBody, huTime, loginAs, resetTestDatabase,
} from "../helpers";

vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const RESERVATIONS_URL = "/api/v1/reservations";
const WAITING_LIST_URL = `${RESERVATIONS_URL}/waiting-list`;
const SLOT = "13:00"; // The seed leaves all 16 seats free.
const requirements = [{ hasAllergies: true, details: "1 peanut allergy" }];
const reservationUrl = (id: number) => `${RESERVATIONS_URL}/${id}`;
const acceptanceUrl = (id: number | string) => `${RESERVATIONS_URL}/${id}/acceptance`;

const expectRejected = async (test: request.Test, status: number) => {
    const res = await test.expect(status);
    expect(res.body).toEqual(errorBody(status));
};

const reservationsOf = async (agent: TestAgent): Promise<ActiveReservationResponseDTO[]> => {
    const res = await agent.get(RESERVATIONS_URL).expect(200);
    return res.body;
};

const reservationOf = async (agent: TestAgent, id: number) =>
    (await reservationsOf(agent)).find((reservation) => reservation.id === id);

describe("Join a waiting list - integration", () => {
    let tomorrow: string;
    let mario: TestAgent;
    let laura: TestAgent;
    let elena: TestAgent;
    let employee: TestAgent;
    let warden: TestAgent;

    const booking = (partySize = 4) => ({ date: tomorrow, slot: SLOT, partySize });
    const setTime = (time: string) => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(huTime(tomorrow, time));
    };

    const bookForGuest = async (partySize: number, fullname: string): Promise<number> => {
        const res = await employee.post(RESERVATIONS_URL)
            .send({ ...booking(partySize), hiker: { mode: "temporary", fullname } })
            .expect(201);
        return res.body.id;
    };

    const join = async (agent: TestAgent, partySize: number): Promise<number> => {
        const res = await agent.post(WAITING_LIST_URL).send(booking(partySize)).expect(201);
        return res.body.id;
    };

    beforeAll(async () => {
        resetTestDatabase();
        mario = await loginAs(MARIO);
        laura = await loginAs(LAURA);
        elena = await loginAs(ELENA);
        employee = await loginAs(EMPLOYEE);
        warden = await loginAs(WARDEN);
    });

    beforeEach(() => {
        resetTestDatabase();
        tomorrow = dayFromToday(1);
        clearInbox();
    });

    afterEach(() => vi.useRealTimers());

    describe("POST /reservations/waiting-list", () => {
        it.each([
            ["visitor", 401, () => request(app)],
            ["employee", 403, () => employee],
            ["warden", 403, () => warden],
        ] as const)("rejects a %s with %i", async (_role, status, client) => {
            await bookForGuest(16, "Lunch Group");

            await expectRejected(client().post(WAITING_LIST_URL).send(booking()), status);
        });

        it.each([
            ["missing date", () => ({ slot: SLOT, partySize: 4 })],
            ["invalid date format", () => ({ ...booking(), date: "2026/12/18" })],
            ["nonexistent date", () => ({ ...booking(), date: "2026-02-30" })],
            ["missing slot time", () => ({ date: tomorrow, partySize: 4 })],
            ["invalid slot time", () => ({ ...booking(), slot: "25:00" })],
            ["missing party size", () => ({ date: tomorrow, slot: SLOT })],
            ["zero party size", () => booking(0)],
            ["fractional party size", () => booking(1.5)],
            ["missing allergy flag", () => ({ ...booking(), requirements: [{ details: "1 peanut allergy" }] })],
            ["missing requirement details", () => ({ ...booking(), requirements: [{ hasAllergies: true }] })],
            ["blank requirement details", () => ({
                ...booking(), requirements: [{ hasAllergies: true, details: "  " }],
            })],
        ] as const)("rejects a request with %s", async (_label, body) => {
            await expectRejected(mario.post(WAITING_LIST_URL).send(body()), 400);
        });

        it("lists a full slot on request and saves the waiting request with its requirements", async () => {
            setTime("08:00");
            await bookForGuest(16, "Lunch Group");

            expect(await availableSeats(tomorrow, SLOT)).toBeUndefined();
            const slots = await request(app).get("/api/v1/slots")
                .query({ date: tomorrow, includeFull: true }).expect(200);
            expect(slots.body).toContainEqual(expect.objectContaining({ start_time: SLOT, available_seats: 0 }));

            const res = await mario.post(WAITING_LIST_URL).send({ ...booking(), requirements }).expect(201);
            const waiting = {
                ...booking(),
                id: expect.any(Number),
                menu: ALPINE_MENU,
                requirements,
                seatings: [],
                status: "waiting",
            };

            expect(res.body).toEqual(waiting);
            expect(await reservationOf(mario, res.body.id)).toEqual(waiting);
            expect(await reservationOf(laura, res.body.id)).toBeUndefined();

            // The later confirmation also proves that joining sent no email.
            await laura.post(RESERVATIONS_URL).send({ ...booking(1), slot: "19:30" }).expect(201);
            await vi.waitFor(() => expect(inbox.map((mail) => mail.to)).toEqual([LAURA]));
        });

        it("queues a party that fits the slot's capacity but exceeds the free seats", async () => {
            await bookForGuest(13, "Lunch Group");

            const id = await join(mario, 16);

            expect(await reservationOf(mario, id)).toMatchObject({
                partySize: 16, requirements: [], seatings: [], status: "waiting",
            });
            expect(await availableSeats(tomorrow, SLOT)).toBe(3);
        });

        it("allows joining during the final two hours and rejects joining at the slot start", async () => {
            await bookForGuest(16, "Lunch Group");
            setTime("12:59");
            await join(mario, 4);

            setTime(SLOT);
            await expectRejected(laura.post(WAITING_LIST_URL).send(booking()), 400);
        });

        it.each([
            ["nonexistent slot", () => ({ ...booking(), slot: "15:00" }), 400],
            ["party that exceeds total capacity", () => booking(17), 400],
            ["party that fits the free seats", () => booking(16), 409],
            ["slot the hiker already booked", () => ({ ...booking(8), slot: "12:00" }), 409],
        ] as const)("rejects a %s without saving a reservation", async (_label, body, status) => {
            const before = await reservationsOf(mario);

            await expectRejected(mario.post(WAITING_LIST_URL).send(body()), status);

            expect(await reservationsOf(mario)).toEqual(before);
        });

        it("rejects a second waiting request from the same hiker for the same slot", async () => {
            await bookForGuest(16, "Lunch Group");
            await join(mario, 4);
            const before = await reservationsOf(mario);

            await expectRejected(mario.post(WAITING_LIST_URL).send(booking()), 409);

            expect(await reservationsOf(mario)).toEqual(before);
        });
    });

    describe("POST /reservations/:reservationId/acceptance", () => {
        const releaseLunch = async (partySize: number) => {
            const released = await bookForGuest(partySize, "Lunch Group A");
            await bookForGuest(16 - partySize, "Lunch Group B");
            return released;
        };

        it.each([
            ["visitor", 401, () => request(app)],
            ["employee", 403, () => employee],
            ["warden", 403, () => warden],
        ] as const)("rejects a %s with %i", async (_role, status, client) => {
            await expectRejected(client().post(acceptanceUrl(1)), status);
        });

        it.each([0, 1.5, "invalid"])("rejects invalid reservation ID %s", async (id) => {
            await expectRejected(mario.post(acceptanceUrl(id)), 400);
        });

        it("answers 404 for a nonexistent reservation", async () => {
            await expectRejected(mario.post(acceptanceUrl(9999)), 404);
        });

        it("rejects acceptance while the request is still waiting", async () => {
            await bookForGuest(16, "Lunch Group");
            const waiting = await join(mario, 4);

            await expectRejected(mario.post(acceptanceUrl(waiting)), 409);
            expect(await reservationOf(mario, waiting)).toMatchObject({ status: "waiting" });
        });

        it("offers seats to the largest fitting party, breaks ties by arrival and reoffers declined seats", async () => {
            setTime("08:00");
            const released = await releaseLunch(6);
            const smaller = await join(mario, 3);
            const earlier = await join(laura, 4);
            const later = await join(elena, 4);

            await warden.delete(reservationUrl(released)).expect(204);

            const offer = await reservationOf(laura, earlier);
            expect(offer).toMatchObject({
                status: "offered",
                offerExpiresAt: huTime(tomorrow, SLOT).toISOString().replace(".000Z", "Z"),
            });
            expect(await reservationOf(mario, smaller)).toMatchObject({ status: "waiting" });
            expect(await reservationOf(elena, later)).toMatchObject({ status: "waiting" });
            expect(await availableSeats(tomorrow, SLOT)).toBe(2);

            await expectRejected(mario.post(acceptanceUrl(earlier)), 403);
            await vi.waitFor(() => expect(inbox.map((mail) => mail.to)).toEqual([LAURA]));
            expect(inbox[0].subject).toMatch(/waiting list offer/i);

            await laura.delete(reservationUrl(earlier)).expect(204);

            expect(await reservationOf(laura, earlier)).toBeUndefined();
            const nextOffer = await reservationOf(elena, later);
            expect(nextOffer).toMatchObject({ status: "offered" });
            await vi.waitFor(() => expect(inbox.map((mail) => mail.to)).toEqual([LAURA, ELENA]));
            expect(inbox[1].subject).toMatch(/waiting list offer/i);

            await elena.post(acceptanceUrl(later)).expect(204);

            const { status: _status, offerExpiresAt: _offerExpiresAt, ...confirmation } = nextOffer!;
            expect(await reservationOf(elena, later)).toEqual(confirmation);
            expect(await availableSeats(tomorrow, SLOT)).toBe(2);
            await vi.waitFor(() => expect(inbox[2]).toMatchObject({
                to: ELENA, subject: expect.stringMatching(/^Booking confirmed:/),
            }));
        });

        it("skips a party that cannot fit and makes offers while enough seats remain", async () => {
            setTime("06:00");
            const released = await releaseLunch(5);
            const tooLarge = await join(mario, 6);
            const two = await join(laura, 2);
            const three = await join(elena, 3);

            await warden.delete(reservationUrl(released)).expect(204);

            expect(await reservationOf(mario, tooLarge)).toMatchObject({ status: "waiting" });
            expect(await reservationOf(laura, two)).toMatchObject({ status: "offered" });
            expect(await reservationOf(elena, three)).toMatchObject({ status: "offered" });
            await vi.waitFor(() => expect(inbox.map((mail) => mail.to).sort()).toEqual([ELENA, LAURA].sort()));
        });

        it("rejects acceptance at the six-hour deadline", async () => {
            setTime("06:00");
            const released = await releaseLunch(4);
            const id = await join(mario, 4);
            await warden.delete(reservationUrl(released)).expect(204);
            await vi.waitFor(() => expect(inbox.map((mail) => mail.to)).toEqual([MARIO]));

            const deadline = huTime(tomorrow, "12:00").toISOString().replace(".000Z", "Z");
            expect(await reservationOf(mario, id)).toMatchObject({ status: "offered", offerExpiresAt: deadline });

            setTime("12:00");
            await expectRejected(mario.post(acceptanceUrl(id)), 409);
        });
    });
});
