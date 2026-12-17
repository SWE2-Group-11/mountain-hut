import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deleteBooking, getBookingAvailability } from "../../dao/booking-dao";
import { getUnconfirmedBookings, getWaitingRequests, makeOffer } from "../../dao/waiting-list-dao";
import { inTransaction } from "../../database/database";
import { SeatedAt } from "../../models/entities/seated_at";
import { offerWaitingListSeats, processWaitingListExpirations } from "../../services/waiting-list-service";

/*
 * UNIT tests for offering freed seats to the waiting list and for the periodic expiry check.
 * The DAOs are replaced by an in-memory fake of one slot: its free seats and its waiting and offered
 * bookings. The tests assert on that state and on the returned values, never on calls.
 * The offer email is a no-op here; it has its own tests.
 * Slot times are in Europe/Rome: in June, 19:00 is 17:00 UTC and 12:00 is 10:00 UTC.
 */

vi.mock("../../dao/booking-dao", () => ({ getBookingAvailability: vi.fn(), deleteBooking: vi.fn() }));
vi.mock("../../dao/waiting-list-dao", () => ({
    getWaitingRequests: vi.fn(), makeOffer: vi.fn(), getUnconfirmedBookings: vi.fn(),
}));
vi.mock("../../database/database", () => ({ inTransaction: vi.fn() }));
vi.mock("../../notifications/waiting-list-offer", () => ({ notifyWaitingListOffers: () => {} }));

const DAY = "2030-06-15";

type FakeBooking = {
    id: number;
    party_size: number;
    status: "waiting" | "offered";
    offered_at: string | null;
};

// The fake slot: its free seats and its waiting and offered bookings
let startTime: string;
let freeSeats: number;
let bookings: FakeBooking[];
// Waiting requests withdrawn by their hiker right after the queue was read
let withdrawnAfterRead: number[];

const waiting = (id: number, party_size: number): FakeBooking =>
    ({ id, party_size, status: "waiting", offered_at: null });
const offered = (id: number, party_size: number, offered_at: string): FakeBooking =>
    ({ id, party_size, status: "offered", offered_at });

/** Sets up the fake slot. */
const givenSlot = (start_time: string, seats: number, ...slotBookings: FakeBooking[]) => {
    startTime = start_time;
    freeSeats = seats;
    bookings = slotBookings;
};

const statusOf = (id: number) => bookings.find((b) => b.id === id)?.status ?? "removed";
const idsWith = (status: FakeBooking["status"]) => bookings.filter((b) => b.status === status).map((b) => b.id);

beforeEach(() => {
    vi.resetAllMocks();
    withdrawnAfterRead = [];
    vi.mocked(inTransaction).mockImplementation(((callback: () => unknown) => callback()) as any);

    // The queue in the order the DAO gives it: largest party first, then the earliest request
    vi.mocked(getWaitingRequests).mockImplementation(() => {
        const queue = bookings
            .filter((b) => b.status === "waiting")
            .sort((a, b) => b.party_size - a.party_size || a.id - b.id)
            .map(({ id, party_size }) => ({ booking_id: id, party_size }));
        bookings = bookings.filter((b) => !withdrawnAfterRead.includes(b.id));
        return queue;
    });
    vi.mocked(getBookingAvailability).mockImplementation((_date, _start, party_size) =>
        party_size <= freeSeats ? [{ table_number: 1, assigned_seats: party_size }] : null);
    vi.mocked(makeOffer).mockImplementation((booking_id, assignment, offered_at) => {
        const booking = bookings.find((b) => b.id === booking_id && b.status === "waiting");
        if (!booking) return null;
        booking.status = "offered";
        booking.offered_at = offered_at.toISOString();
        freeSeats -= assignment.reduce((sum, a) => sum + a.assigned_seats, 0);
        return assignment.map((a) => new SeatedAt(booking_id, DAY, startTime, a.table_number, a.assigned_seats));
    });
    vi.mocked(getUnconfirmedBookings).mockImplementation(() => bookings.map((b) => ({
        booking_id: b.id, status: b.status, slot_date: DAY, slot_start_time: startTime, offered_at: b.offered_at,
    })));
    vi.mocked(deleteBooking).mockImplementation((booking_id) => {
        const booking = bookings.find((b) => b.id === booking_id);
        if (!booking) return false;
        bookings = bookings.filter((b) => b !== booking);
        // Only an offer holds seats; a waiting request has none to release
        if (booking.status === "offered") freeSeats += booking.party_size;
        return true;
    });
});

afterEach(() => vi.useRealTimers());

describe("offerWaitingListSeats", () => {
    const NOW = new Date("2030-06-15T09:00:00Z");

    it("offers the freed seats to the largest waiting party that fits", () => {
        // 4 free seats, requests of 2, 3, 4 and 4 people in this order: the first 4 gets the offer
        givenSlot("19:00", 4, waiting(11, 2), waiting(12, 3), waiting(13, 4), waiting(14, 4));

        expect(offerWaitingListSeats(DAY, "19:00", NOW)).toEqual([13]);
        expect(idsWith("offered")).toEqual([13]);
        expect(idsWith("waiting")).toEqual([11, 12, 14]);
        expect(freeSeats).toBe(0);
    });

    it("skips a party that does not fit and offers to a smaller one", () => {
        givenSlot("19:00", 3, waiting(11, 4), waiting(12, 2));

        expect(offerWaitingListSeats(DAY, "19:00", NOW)).toEqual([12]);
        expect(statusOf(11)).toBe("waiting");
        expect(freeSeats).toBe(1);
    });

    it("makes several offers when their parties fit together", () => {
        // 6 free seats: 4 fits, then 3 no longer does, then 2 fits
        givenSlot("19:00", 6, waiting(11, 4), waiting(12, 3), waiting(13, 2));

        expect(offerWaitingListSeats(DAY, "19:00", NOW)).toEqual([11, 13]);
        expect(idsWith("offered")).toEqual([11, 13]);
        expect(statusOf(12)).toBe("waiting");
        expect(freeSeats).toBe(0);
    });

    it("makes no offer when no waiting party fits", () => {
        givenSlot("19:00", 1, waiting(11, 3), waiting(12, 2));

        expect(offerWaitingListSeats(DAY, "19:00", NOW)).toEqual([]);
        expect(idsWith("waiting")).toEqual([11, 12]);
        expect(freeSeats).toBe(1);
    });

    it("makes no offer once the slot has started", () => {
        givenSlot("19:00", 10, waiting(11, 2));

        expect(offerWaitingListSeats(DAY, "19:00", new Date("2030-06-15T17:00:00Z"))).toEqual([]);
        expect(statusOf(11)).toBe("waiting");
        expect(freeSeats).toBe(10);
    });

    it("does not offer to a request withdrawn in the meantime, and gives its seats to the next party", () => {
        givenSlot("19:00", 4, waiting(11, 4), waiting(12, 2));
        withdrawnAfterRead = [11];

        expect(offerWaitingListSeats(DAY, "19:00", NOW)).toEqual([12]);
        expect(statusOf(11)).toBe("removed");
        expect(statusOf(12)).toBe("offered");
        expect(freeSeats).toBe(2);
    });
});

describe("processWaitingListExpirations", () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }));

    it("removes an offer not accepted within 6 hours and offers its seats to the next waiting party", () => {
        // Offered at 08:00 UTC, the slot starts at 17:00 UTC: the offer ends at 14:00 UTC
        givenSlot("19:00", 0, offered(20, 4, "2030-06-15T08:00:00Z"), waiting(21, 4));
        vi.setSystemTime(new Date("2030-06-15T14:00:00Z"));

        processWaitingListExpirations();

        expect(statusOf(20)).toBe("removed");
        expect(statusOf(21)).toBe("offered");
        expect(freeSeats).toBe(0);
    });

    it("keeps an offer that is still within its deadline", () => {
        givenSlot("19:00", 0, offered(20, 4, "2030-06-15T08:00:00Z"), waiting(21, 4));
        vi.setSystemTime(new Date("2030-06-15T13:59:59.999Z"));

        processWaitingListExpirations();

        expect(statusOf(20)).toBe("offered");
        expect(statusOf(21)).toBe("waiting");
    });

    it("keeps waiting requests whose slot has not started", () => {
        givenSlot("19:00", 0, waiting(21, 2));
        vi.setSystemTime(new Date("2030-06-15T16:59:59.999Z"));

        processWaitingListExpirations();

        expect(statusOf(21)).toBe("waiting");
    });

    it("cancels every waiting request and pending offer once the slot has started, without new offers", () => {
        // Slot 12:00 starts at 10:00 UTC, which is also the end of the offer made at 07:00 UTC
        givenSlot("12:00", 0, offered(20, 4, "2030-06-15T07:00:00Z"), waiting(21, 2));
        vi.setSystemTime(new Date("2030-06-15T10:00:00Z"));

        processWaitingListExpirations();

        expect(bookings).toEqual([]);
    });
});
