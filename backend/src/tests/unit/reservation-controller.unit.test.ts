import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeatedAt } from "../../models/entities/seated_at";
import { Slot } from "../../models/entities/slot";
import { BadRequestError } from "../../models/errors/badrequest-error";
import { ConflictError } from "../../models/errors/conflict-error";
import { notifyBookingCreated } from "../../notifications/booking-confirmation";
import { DietaryRequirement } from "../../models/entities/dietary_requirement";
import { cancelReservation, cancelReservationByWarden, createReservation, updateReservation } from "../../controllers/reservation-controller";
import { getBookingCancellation, notifyBookingCancelled } from "../../notifications/booking-cancellation";
import { getSlot } from "../../dao/slot-dao";
import {
    saveBooking, hasBookingInSlot, getBooking, getActiveBookingsByHiker,
    getBookingAvailability, insertSeatings, deleteBooking, type Reservation,
} from "../../dao/booking-dao";
import { replaceRequirements } from "../../dao/dietary-requirement-dao";
import { inTransaction } from "../../database/database";
import { RequirementDTO, type CreateReservationRequestDTO, type UpdateReservationRequestDTO } from "../../models/dto/reservation-dto";
import { NotFoundError } from "../../models/errors/notfound-error";
import { ForbiddenError } from "../../models/errors/forbidden-error";
import { Booking } from "../../models/entities/booking";
import { notifyBookingChanged } from "../../notifications/booking-change";


// Isolate persistence; keep real booking rules and response mapping
vi.mock("../../dao/booking-dao", () => ({
    hasBookingInSlot: vi.fn(), saveBooking: vi.fn(), getBooking: vi.fn(),
    getActiveBookingsByHiker: vi.fn(), getBookingAvailability: vi.fn(),
    deleteSeatings: vi.fn(), insertSeatings: vi.fn(), deleteBooking: vi.fn(),
}));
vi.mock("../../dao/dietary-requirement-dao", () => ({ replaceRequirements: vi.fn() }));
vi.mock("../../database/database", () => ({ inTransaction: vi.fn() }));
vi.mock("../../notifications/booking-confirmation", () => ({ notifyBookingCreated: vi.fn() }));
vi.mock("../../notifications/booking-change", () => ({ notifyBookingChanged: vi.fn() }));
vi.mock("../../dao/slot-dao", () => ({ getSlot: vi.fn() }));
vi.mock("../../dao/hiker-dao", () => ({ searchHikersFilter: vi.fn(), getHikerById: vi.fn() }));
vi.mock("../../dao/account-dao", () => ({ createHikerAccount: vi.fn() }));
vi.mock("../../notifications/booking-cancellation", () => ({ getBookingCancellation: vi.fn(), notifyBookingCancelled: vi.fn() }));

const DAY = "2030-06-15";
const START_TIME = "12:00";
const HIKER_ID = 7;
const BOOKING_ID = 42;
const VALID_REQUEST: CreateReservationRequestDTO = {
    date: DAY, slot: START_TIME, partySize: 4,
};

function makeSeating(tableNumber: number, assignedSeats: number): SeatedAt {
    return new SeatedAt(
        BOOKING_ID, DAY, START_TIME, tableNumber, assignedSeats,
    );
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.mocked(inTransaction).mockImplementation(((callback: () => unknown) => callback()) as any);
    vi.setSystemTime(new Date("2030-06-15T07:00:00Z"));
    vi.mocked(notifyBookingCreated).mockResolvedValue(undefined);
    vi.mocked(getSlot).mockReturnValue(new Slot(DAY, START_TIME, 60));
    vi.mocked(hasBookingInSlot).mockReturnValue(false);
    vi.mocked(saveBooking).mockReturnValue(null);
});

afterEach(() => vi.useRealTimers());

describe("POST /reservations — createReservation controller", () => {
    it.each([
        { label: "one table and a menu", assignment: [[1, 4]], menu: "**Lunch**\n- Soup" },
        { label: "multiple tables and no menu", assignment: [[1, 3], [2, 1]], menu: null },
    ])("returns the created reservation with $label", ({ assignment, menu }) => {
        const seatings = assignment.map(([table, seats]) =>
            makeSeating(table, seats));
        vi.mocked(getSlot).mockReturnValue(new Slot(DAY, START_TIME, 60, menu));
        vi.mocked(saveBooking).mockReturnValue({
            booking: new Booking(BOOKING_ID, HIKER_ID),
            seatings: seatings,
            dietary_requirements: [],
        });

        const response = createReservation(HIKER_ID, { ...VALID_REQUEST });

        expect(response).toEqual({
            id: BOOKING_ID,
            date: DAY,
            slot: START_TIME,
            partySize: 4,
            seatings: assignment.map(([table_number, assigned_seats]) => ({
                table_number, assigned_seats,
            })),
            requirements: [],
            menu,
        });
        expect(response).not.toHaveProperty("hiker_id");
        expect(response.seatings[0]).not.toHaveProperty("booking_id");
    });

    it("rejects an unknown date/time with BadRequestError", () => {
        vi.mocked(getSlot).mockReturnValue(null);

        expect(() => createReservation(HIKER_ID, VALID_REQUEST))
            .toThrow(BadRequestError);
    });

    it("rejects a future slot after the cutoff with BadRequestError", () => {
        vi.setSystemTime(new Date("2030-06-15T08:00:00.001Z"));

        expect(() => createReservation(HIKER_ID, VALID_REQUEST))
            .toThrow(BadRequestError);
    });

    it("rejects a past slot with BadRequestError", () => {
        vi.setSystemTime(new Date("2030-06-15T13:00:00Z"));

        expect(() => createReservation(HIKER_ID, VALID_REQUEST))
            .toThrow(BadRequestError);
    });

    it("still saves exactly at the booking cutoff", () => {
        vi.setSystemTime(new Date("2030-06-15T08:00:00Z"));
        vi.mocked(saveBooking).mockReturnValue({
            booking: new Booking(BOOKING_ID, HIKER_ID),
            seatings: [makeSeating(1, 4)],
            dietary_requirements: [],
        });

        expect(createReservation(HIKER_ID, VALID_REQUEST).id).toBe(BOOKING_ID);
    });

    it("rejects a second booking of the same hiker in the slot with ConflictError", () => {
        vi.mocked(hasBookingInSlot).mockReturnValue(true);

        expect(() => createReservation(HIKER_ID, VALID_REQUEST))
            .toThrow(ConflictError);
    });

    it("throws ConflictError if capacity has become unavailable", () => {
        vi.mocked(saveBooking).mockReturnValue(null);

        expect(() => createReservation(HIKER_ID, VALID_REQUEST))
            .toThrow(ConflictError);
    });

    it("returns the reservation without waiting for the notification promise", async () => {
        vi.mocked(saveBooking).mockReturnValue({
            booking: new Booking(BOOKING_ID, HIKER_ID),
            seatings: [makeSeating(1, 4)],
            dietary_requirements: []
        });

        let finishNotification!: () => void;

        const notification = new Promise<void>((resolve) => {
            finishNotification = resolve;
        });

        vi.mocked(notifyBookingCreated).mockReturnValue(notification);

        const response = createReservation(HIKER_ID, VALID_REQUEST);

        expect(response).toMatchObject({
            id: BOOKING_ID,
            partySize: 4,
        });

        finishNotification();
        await notification;
    });

    it("includes mapped requirements in the response DTO when returned by saveBooking", () => {
        const requestWithRequirements = {
            ...VALID_REQUEST,
            requirements: [{ hasAllergies: true, details: "Peanuts" }]
        };

        vi.mocked(saveBooking).mockReturnValue({
            booking: new Booking(BOOKING_ID, HIKER_ID),
            seatings: [makeSeating(1, 4)],
            dietary_requirements: [
                new DietaryRequirement(1, BOOKING_ID, true, "Peanuts")
            ]
        });

        const response = createReservation(HIKER_ID, requestWithRequirements);

        expect(response.requirements).toEqual([
            new RequirementDTO(true, "Peanuts")
        ]);
        expect(response.requirements[0]).toBeInstanceOf(RequirementDTO);
    });

});


describe("PATCH /reservations/:id — updateReservation controller (MH-06)", () => {
    const RES_ID = BOOKING_ID;
    const NEW_DATE = "2030-06-16";
    const NEW_START = "19:30";

    const seatsOf = (...pairs: [number, number][]) => pairs.map(([table_number, assigned_seats]) => ({ table_number, assigned_seats }));

    const makeReservation = (
        seats: [number, number][] = [[1, 4]],
        requirements: DietaryRequirement[] = [],
        hikerId = HIKER_ID,
    ): Reservation => ({
        booking: new Booking(RES_ID, hikerId),
        date: DAY,
        start_time: START_TIME,
        party_size: seats.reduce((sum, [, n]) => sum + n, 0),
        seatings: seats.map(([t, n]) => makeSeating(t, n)),
        dietary_requirements: requirements,
    });

    const update = (request: UpdateReservationRequestDTO) => updateReservation(HIKER_ID, RES_ID, request);

    beforeEach(() => {
        // The reservation (15 Jun 12:00 Rome) can be changed until 13 Jun 10:00Z
        vi.setSystemTime(new Date("2030-06-10T07:00:00Z"));
        vi.mocked(getBooking).mockReturnValue(makeReservation());
        vi.mocked(getActiveBookingsByHiker).mockReturnValue([]);
        // Any reassignment fits the whole party on T1 unless a test says otherwise
        vi.mocked(getBookingAvailability).mockImplementation((_date, _start, party_size) => seatsOf([1, party_size]));
        vi.mocked(replaceRequirements).mockReturnValue([]);
        vi.mocked(getSlot).mockImplementation((date, start) => new Slot(date, start, 60));
        vi.mocked(insertSeatings).mockImplementation(((id: number, date: string, start: string, assignment: { table_number: number; assigned_seats: number }[]) =>
            assignment.map((a) => new SeatedAt(id, date, start, a.table_number, a.assigned_seats))) as any);
    });

    describe("preconditions", () => {
        it("throws NotFoundError when the reservation does not exist", () => {
            vi.mocked(getBooking).mockReturnValue(null);

            expect(() => update({ partySize: 2 })).toThrow(NotFoundError);
        });

        it("throws ForbiddenError when the reservation belongs to another hiker", () => {
            vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 4]], [], 99));

            expect(() => update({ partySize: 2 })).toThrow(ForbiddenError);
        });

        it("rejects a change one millisecond after the 48 hour deadline", () => {
            vi.setSystemTime(new Date("2030-06-13T10:00:00.001Z"));

            expect(() => update({ partySize: 2, requirements: [] })).toThrow(BadRequestError);
        });

        it("keeps the original time when only the date is given", () => {
            vi.mocked(getBookingAvailability).mockReturnValue(seatsOf([1, 4]));

            expect(update({ date: NEW_DATE })).toMatchObject({ date: NEW_DATE, slot: START_TIME });
        });

        it("throws NotFoundError when the requested slot does not exist", () => {
            vi.mocked(getSlot).mockReturnValue(null);

            expect(() => update({ date: NEW_DATE })).toThrow(NotFoundError);
        });

        it("rejects a requested slot that starts in less than the booking cutoff", () => {
            // 10 Jun 09:30 Rome = 07:30Z, now is 07:00Z: only 30 minutes left
            expect(() => update({ date: "2030-06-10", slot: "09:30" })).toThrow(BadRequestError);
        });

        it("rejects a move to a slot where the hiker already has another booking", () => {
            vi.mocked(hasBookingInSlot).mockReturnValue(true);

            expect(() => update({ date: NEW_DATE, slot: NEW_START })).toThrow(ConflictError);
        });

        it("does not treat the reservation itself as a conflict when the slot is unchanged", () => {
            vi.mocked(hasBookingInSlot).mockReturnValue(true);

            expect(update({ partySize: 2 }).partySize).toBe(2);
        });
    });

    describe("party size, same slot", () => {
        it("keeps the current seats when nothing about the seating changes", () => {
            vi.mocked(getBookingAvailability).mockReturnValue(seatsOf([2, 4]));

            const response = update({ partySize: 4, requirements: [] });

            expect(response.seatings).toEqual(seatsOf([1, 4]));
        });

        // MH-06 clarification: any party size change is treated as a new booking
        it.each([
            { label: "decreases", from: [[1, 3], [2, 2]], to: 3, arrangement: [[4, 3]] },
            { label: "increases", from: [[1, 2]], to: 4, arrangement: [[3, 4]] },
        ] as { label: string; from: [number, number][]; to: number; arrangement: [number, number][] }[])(
            "when the party $label, returns the tables assigned again with the MH-01 rules",
            ({ from, to, arrangement }) => {
                const newSeats = seatsOf(...arrangement);

                vi.mocked(getBooking).mockReturnValue(makeReservation(from));
                vi.mocked(getBookingAvailability).mockReturnValue(newSeats);

                const response = update({ partySize: to });

                expect(response.partySize).toBe(to);
                expect(response.seatings).toEqual(newSeats);
            },
        );

        it.each([
            { label: "null", availability: null },
            { label: "an empty arrangement", availability: [] },
        ])("refuses the increase with ConflictError when there are not enough seats ($label)", ({ availability }) => {
            vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 2]]));
            vi.mocked(getBookingAvailability).mockReturnValue(availability);

            expect(() => update({ partySize: 9 })).toThrow(ConflictError);
        });
    });

    describe("date and time", () => {
        it("moves the booking to the new slot with the same party size and newly assigned seats", () => {
            const menu = "**Dinner**\n- Soup";
            vi.mocked(getSlot).mockReturnValue(new Slot(NEW_DATE, NEW_START, 60, menu));
            vi.mocked(getBookingAvailability).mockReturnValue(seatsOf([2, 4]));

            const response = update({ date: NEW_DATE, slot: NEW_START });

            expect(response).toEqual({
                id: RES_ID, date: NEW_DATE, slot: NEW_START, partySize: 4,
                seatings: seatsOf([2, 4]), requirements: [], menu,
            });
        });

        it("uses the new party size when slot and party size change together", () => {
            vi.mocked(getBookingAvailability).mockReturnValue(seatsOf([3, 6]));

            const response = update({ date: NEW_DATE, slot: NEW_START, partySize: 6 });

            expect(response.partySize).toBe(6);
        });

        it("refuses the move with ConflictError when the new slot has not enough seats", () => {
            vi.mocked(getBookingAvailability).mockReturnValue(null);

            expect(() => update({ date: NEW_DATE, slot: NEW_START })).toThrow(ConflictError);
        });
    });

    describe("dietary requirements", () => {
        it("returns the replaced requirements", () => {
            vi.mocked(replaceRequirements).mockReturnValue([new DietaryRequirement(5, RES_ID, true, "Peanuts")]);

            const response = update({ requirements: [{ hasAllergies: true, details: "Peanuts" }] });

            expect(response.requirements).toEqual([new RequirementDTO(true, "Peanuts")]);
            expect(response.requirements[0]).toBeInstanceOf(RequirementDTO);
        });

        it("removes all the requirements when an empty list is given", () => {
            vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 4]], [new DietaryRequirement(1, RES_ID, false, "2 vegetarians")]));

            const response = update({ requirements: [] });

            expect(response.requirements).toEqual([]);
        });

        it("keeps the existing requirements when the field is omitted", () => {
            vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 4]], [new DietaryRequirement(1, RES_ID, true, "1 shellfish allergy")]));

            const response = update({ partySize: 2 });

            expect(response.requirements).toEqual([{ hasAllergies: true, details: "1 shellfish allergy" }]);
        });

        it("refuses new requirements with ConflictError when the capacity is refused", () => {
            vi.mocked(getBookingAvailability).mockReturnValue(null);

            expect(() => update({ date: NEW_DATE, requirements: [{ hasAllergies: false, details: "1 vegan" }] }))
                .toThrow(ConflictError);
        });
    });

    describe("notifications", () => {
        beforeEach(() => {
            vi.mocked(notifyBookingChanged).mockResolvedValue(undefined);
        });

        it.each([
            {
                label: "the reservation does not exist",
                setup: () => vi.mocked(getBooking).mockReturnValue(null),
                error: NotFoundError,
            },
            {
                label: "the reservation belongs to another hiker",
                setup: () => vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 4]], [], 99)),
                error: ForbiddenError,
            },
            {
                label: "the change deadline has passed",
                setup: () => vi.setSystemTime(new Date("2030-06-13T10:00:00.001Z")),
                error: BadRequestError,
            },
            {
                label: "the capacity is refused and the release is rolled back",
                setup: () => vi.mocked(getBookingAvailability).mockReturnValue(null),
                error: ConflictError,
            },
        ])("rejects the update when $label", ({ setup, error }) => {
            setup();

            expect(() => update({ partySize: 2 })).toThrow(error);
        });

        it("returns the response without waiting for the notification promise", () => {
            vi.mocked(notifyBookingChanged).mockReturnValue(new Promise<void>(() => {}));

            expect(update({ partySize: 2 })).toMatchObject({ id: RES_ID, partySize: 2 });
        });
    });
});


describe("DELETE /reservations/:id — cancelReservation controller", () => {
    const OTHER_HIKER_ID = 99;

    function makeReservation(hikerId = HIKER_ID): Reservation {
        return {
            booking: new Booking(BOOKING_ID, hikerId),
            date: DAY,
            start_time: START_TIME,
            party_size: 4,
            seatings: [makeSeating(1, 4)],
            dietary_requirements: [],
        } as Reservation;
    }

    beforeEach(() => {
        vi.mocked(getBooking).mockReturnValue(makeReservation());
        vi.mocked(deleteBooking).mockReturnValue(true);
    });

    it("throws NotFoundError for an unknown reservation", () => {
        vi.mocked(getBooking).mockReturnValue(null);

        expect(() => cancelReservation(HIKER_ID, BOOKING_ID)).toThrow(NotFoundError);
    });

    it("throws ForbiddenError for another hiker's reservation", () => {
        vi.mocked(getBooking).mockReturnValue(makeReservation(OTHER_HIKER_ID));

        expect(() => cancelReservation(HIKER_ID, BOOKING_ID)).toThrow(ForbiddenError);
    });

    it("throws ConflictError if the DAO deletes nothing", () => {
        vi.mocked(deleteBooking).mockReturnValue(false);

        expect(() => cancelReservation(HIKER_ID, BOOKING_ID)).toThrow(ConflictError);
    });
});

describe("DELETE /reservations/:id — cancelReservationByWarden controller", () => {
    const CANCELLATION = {
        to: "mario@example.test",
        bookingReference: "MH-000042",
        hikerName: "Mario Rossi",
        date: "Sat 15 Jun 2030",
        slot: "12:00-13:00",
    };

    beforeEach(() => {
        vi.mocked(getBookingCancellation).mockReturnValue(CANCELLATION);
        vi.mocked(deleteBooking).mockReturnValue(true);
        vi.mocked(notifyBookingCancelled).mockResolvedValue(undefined);
    });

    it("cancels the reservation and notifies the hiker", () => {
        expect(cancelReservationByWarden(BOOKING_ID)).toBeUndefined();
        // Why: the email is fire-and-forget, so the call is the only observable effect of the notification
        expect(notifyBookingCancelled).toHaveBeenCalled();
    });

    it("throws NotFoundError for an unknown reservation and does not notify anyone", () => {
        vi.mocked(getBookingCancellation).mockReturnValue(null);
        vi.mocked(deleteBooking).mockReturnValue(false);

        expect(() => cancelReservationByWarden(BOOKING_ID)).toThrow(NotFoundError);
        // Why: the controller returns nothing and the email is fire-and-forget,
        // so the call is the only observable effect of "a refused cancellation is not notified"
        expect(notifyBookingCancelled).not.toHaveBeenCalled();
    });

    it("cancels a reservation that has no email recipient, such as a temporary hiker's, without notifying", () => {
        vi.mocked(getBookingCancellation).mockReturnValue(null);

        expect(cancelReservationByWarden(BOOKING_ID)).toBeUndefined();
        // Why: same as above, there is no other way to observe that no email is sent
        expect(notifyBookingCancelled).not.toHaveBeenCalled();
    });
});
