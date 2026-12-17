import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acceptWaitingListOffer } from "../../controllers/waiting-list-controller";
import { getBooking, type Reservation } from "../../dao/booking-dao";
import { confirmOffer } from "../../dao/waiting-list-dao";
import { inTransaction } from "../../database/database";
import { Booking } from "../../models/entities/booking";
import { SeatedAt } from "../../models/entities/seated_at";
import { ConflictError } from "../../models/errors/conflict-error";
import { ForbiddenError } from "../../models/errors/forbidden-error";
import { NotFoundError } from "../../models/errors/notfound-error";
import { notifyBookingCreated } from "../../notifications/booking-confirmation";

/*
 * UNIT tests for accepting a waiting list offer. The DAOs are mocked; the deadline rule is the real one.
 * Slot times are in Europe/Rome: in June, 19:00 is 17:00 UTC and 12:00 is 10:00 UTC.
 */

vi.mock("../../dao/booking-dao", () => ({ getBooking: vi.fn() }));
vi.mock("../../dao/waiting-list-dao", () => ({ confirmOffer: vi.fn() }));
vi.mock("../../database/database", () => ({ inTransaction: vi.fn() }));
vi.mock("../../notifications/booking-confirmation", () => ({ notifyBookingCreated: vi.fn() }));

const DAY = "2030-06-15";
const HIKER_ID = 7;
const BOOKING_ID = 42;

/** A reservation of the hiker for 2 people, in the given status, offered at the given time if offered. */
const makeBooking = (
    status: Reservation["status"],
    { start_time = "19:00", offered_at = "2030-06-15T08:00:00Z", hikerId = HIKER_ID } = {},
): Reservation => {
    const base = {
        booking: new Booking(BOOKING_ID, hikerId),
        date: DAY,
        start_time,
        party_size: 2,
        dietary_requirements: [],
    };
    const seatings = [new SeatedAt(BOOKING_ID, DAY, start_time, 1, 2)];
    switch (status) {
        case "offered": return { ...base, status, seatings, offered_at };
        case "confirmed": return { ...base, status, seatings };
        case "waiting": return { ...base, status };
    }
};

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.mocked(inTransaction).mockImplementation(((callback: () => unknown) => callback()) as any);
    vi.mocked(notifyBookingCreated).mockResolvedValue(undefined);
    vi.mocked(getBooking).mockReturnValue(makeBooking("offered"));
    vi.mocked(confirmOffer).mockReturnValue(true);
});

afterEach(() => vi.useRealTimers());

describe("acceptWaitingListOffer", () => {
    it("accepts the hiker's own pending offer before the deadline", () => {
        // Offered at 08:00 UTC: the 6 hours end at 14:00 UTC, before the slot starts at 17:00 UTC
        vi.setSystemTime(new Date("2030-06-15T13:59:59.999Z"));

        expect(acceptWaitingListOffer(HIKER_ID, BOOKING_ID)).toBeUndefined();
    });

    it("refuses the offer once its 6 hours are over", () => {
        vi.setSystemTime(new Date("2030-06-15T14:00:00Z"));

        expect(() => acceptWaitingListOffer(HIKER_ID, BOOKING_ID)).toThrow(ConflictError);
    });

    it("refuses the offer once the slot has started, even within 6 hours", () => {
        // Slot 12:00 starts at 10:00 UTC, 3 hours after the offer
        vi.mocked(getBooking).mockReturnValue(makeBooking("offered", { start_time: "12:00", offered_at: "2030-06-15T07:00:00Z" }));
        vi.setSystemTime(new Date("2030-06-15T10:00:00Z"));

        expect(() => acceptWaitingListOffer(HIKER_ID, BOOKING_ID)).toThrow(ConflictError);
    });

    it("throws NotFoundError for an unknown reservation", () => {
        vi.setSystemTime(new Date("2030-06-15T09:00:00Z"));
        vi.mocked(getBooking).mockReturnValue(null);

        expect(() => acceptWaitingListOffer(HIKER_ID, BOOKING_ID)).toThrow(NotFoundError);
    });

    it("throws ForbiddenError for another hiker's offer", () => {
        vi.setSystemTime(new Date("2030-06-15T09:00:00Z"));
        vi.mocked(getBooking).mockReturnValue(makeBooking("offered", { hikerId: 99 }));

        expect(() => acceptWaitingListOffer(HIKER_ID, BOOKING_ID)).toThrow(ForbiddenError);
    });

    it.each(["waiting", "confirmed"] as const)("refuses a %s reservation, which has no pending offer", (status) => {
        vi.setSystemTime(new Date("2030-06-15T09:00:00Z"));
        vi.mocked(getBooking).mockReturnValue(makeBooking(status));

        expect(() => acceptWaitingListOffer(HIKER_ID, BOOKING_ID)).toThrow(ConflictError);
    });

    it("refuses the offer if it was removed in the meantime", () => {
        vi.setSystemTime(new Date("2030-06-15T09:00:00Z"));
        vi.mocked(confirmOffer).mockReturnValue(false);

        expect(() => acceptWaitingListOffer(HIKER_ID, BOOKING_ID)).toThrow(ConflictError);
    });
});
