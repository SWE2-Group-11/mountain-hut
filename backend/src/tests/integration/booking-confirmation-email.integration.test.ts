import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import type TestAgent from "supertest/lib/agent";
import { DateTime } from "luxon";
import { MAIL_FROM } from "../../config/mail-config";
import { clearInbox, failNextSend, inbox } from "../fake-mail-sender";
import {
    resetTestDatabase, dayFromToday, loginAs, createHikerWithoutBookings,
    MARIO, LAURA, NEW_HIKER,
} from "../helpers";

/*
 * Booking confirmation email (MH-03, MH-43) sent by POST /api/v1/reservations (route of MH-61).
 * Everything is real (session, route, controller, DAO, query, template) except the SMTP
 * transport: the shared fake mail sender collects the emails in an in-memory inbox.
 * The layout details (end time, singular party, HTML escaping) are unit tested with the template.
 */
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const RESERVATIONS_URL = "/api/v1/reservations";

const tomorrow = dayFromToday(1);
// The seed dates follow the real clock (SQLite "now"), so the expected date text is computed here, e.g. "Tue 1 Dec 2026"
const tomorrowText = DateTime.fromISO(tomorrow).setLocale("en-GB").toFormat("ccc d LLL yyyy");
// The documented reference: "MH-" and the booking id on six digits, e.g. 123 → "MH-000123"
const reference = (id: number) => `MH-${String(id).padStart(6, "0")}`;

let mario: TestAgent;
let hiker: TestAgent;
let laura: TestAgent;

/** The email is sent in the background after the response: wait until it reaches the inbox. */
const waitForEmails = (count: number) =>
    vi.waitFor(() => expect(inbox).toHaveLength(count));

/**
 * Proves a rejected request scheduled no email: confirmations are sent in request order
 * (setImmediate is FIFO), so once a later valid booking has been confirmed, any email of
 * the rejected request would already be in the inbox.
 */
const expectOnlyNextBookingConfirmed = async () => {
    expect((await hiker.post(RESERVATIONS_URL).send({ date: tomorrow, slot: "13:00", partySize: 1 })).status).toBe(201);
    await vi.waitFor(() => expect(inbox.map((m) => m.to)).toContain(NEW_HIKER));
    expect(inbox.map((m) => m.to)).toEqual([NEW_HIKER]);
};

describe("Booking confirmation email - integration", () => {
    const book = (slot: string, partySize: number, date = tomorrow) => ({ date, slot, partySize });

    beforeAll(async () => {
        resetTestDatabase();
        createHikerWithoutBookings();
        mario = await loginAs(MARIO);
        hiker = await loginAs(NEW_HIKER);
        laura = await loginAs(LAURA);
    });

    beforeEach(() => {
        resetTestDatabase();
        createHikerWithoutBookings();
        clearInbox();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    describe("after a successful booking", () => {
        it("sends one email to the hiker with the booking details", async () => {
            const res = await mario.post(RESERVATIONS_URL).send(book("13:00", 3));

            expect(res.status).toBe(201);
            await waitForEmails(1);
            const [email] = inbox;
            const ref = reference(res.body.id);
            expect(email).toMatchObject({
                from: MAIL_FROM,
                to: MARIO,
                subject: `Booking confirmed: ${ref}`,
            });
            expect(email.text).toContain("Hello Mario Rossi,");
            expect(email.text).toContain(`Booking reference: ${ref}`);
            expect(email.text).toContain(`Date: ${tomorrowText}`);
            expect(email.text).toContain("Time slot: 13:00–14:00");
            expect(email.text).toContain("Party size: 3 people");
            expect(email.text).toContain("No party requirements.");
            expect(email.html).toContain("Your booking is confirmed");
            expect(email.html).toContain(ref);
            expect(email.html).toContain("3 people");
        });

        it("lists every party requirement and flags the allergies", async () => {
            const res = await hiker.post(RESERVATIONS_URL).send({
                ...book("13:00", 4),
                requirements: [
                    { hasAllergies: true, details: "1 peanut allergy" },
                    { hasAllergies: false, details: "2 vegetarians" },
                ],
            });

            expect(res.status).toBe(201);
            await waitForEmails(1);
            const [email] = inbox;
            expect(email.text).toContain("Party requirements:\n- [ALLERGY] 1 peanut allergy\n- 2 vegetarians\n");
            expect(email.html).toContain("ALLERGY: 1 peanut allergy");
            expect(email.html).toContain("2 vegetarians");
            expect(email.html).not.toContain("ALLERGY: 2 vegetarians");
        });

        it("sends each hiker their own confirmation", async () => {
            const first = await mario.post(RESERVATIONS_URL).send(book("13:00", 2));
            const second = await laura.post(RESERVATIONS_URL).send(book("13:00", 4));

            await waitForEmails(2);
            expect(inbox.map(({ to, subject }) => ({ to, subject }))).toEqual(
                expect.arrayContaining([
                    { to: MARIO, subject: `Booking confirmed: ${reference(first.body.id)}` },
                    { to: LAURA, subject: `Booking confirmed: ${reference(second.body.id)}` },
                ])
            );
        });
    });

    describe("when the mail server fails", () => {
        it("still answers 201, keeps the booking, logs the failure and sends the next confirmation", async () => {
            const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
            failNextSend(new Error("connect ECONNREFUSED 127.0.0.1:1025"));

            const res = await mario.post(RESERVATIONS_URL).send(book("13:00", 2));

            expect(res.status).toBe(201);
            const bookings = await mario.get(RESERVATIONS_URL);
            expect(bookings.body).toContainEqual(expect.objectContaining({ id: res.body.id }));
            await expectOnlyNextBookingConfirmed();
            // The log is the only trace of a confirmation that never reached the hiker: no endpoint shows it
            expect(errorLog).toHaveBeenCalledWith(
                `Booking confirmation failed for booking ${res.body.id}:`,
                "connect ECONNREFUSED 127.0.0.1:1025",
            );
        });
    });

    describe("when no booking is created", () => {
        it("sends nothing for a party larger than the free seats (409)", async () => {
            const res = await mario.post(RESERVATIONS_URL).send(book("13:00", 17)); // only 16 free

            expect(res.status).toBe(409);
            await expectOnlyNextBookingConfirmed();
        });
    });
});
