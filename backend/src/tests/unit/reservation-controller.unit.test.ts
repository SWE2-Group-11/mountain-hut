import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeatedAt } from "../../models/entities/seated_at";
import { Slot } from "../../models/entities/slot";
import { BadRequestError } from "../../models/errors/badrequest-error";
import { ConflictError } from "../../models/errors/conflict-error";
import { notifyBookingCreated } from "../../notifications/booking-confirmation";
import { DietaryRequirement } from "../../models/entities/dietary_requirement";
import { cancelReservation, cancelReservationByWarden, createReservation, getReservations, joinWaitingList, updateReservation, updateStaffReservation } from "../../controllers/reservation-controller";
import { saveWaitingRequest } from "../../dao/waiting-list-dao";
import { getBookingCancellation, notifyBookingCancelled } from "../../notifications/booking-cancellation";
import { getSlot } from "../../dao/slot-dao";
import {
    saveBooking, hasBookingInSlot, getBooking, getActiveBookingsByHiker, getTablesAvailability,
    getBookingAvailability, insertSeatings, deleteBooking, type Reservation,
} from "../../dao/booking-dao";
import { replaceRequirements } from "../../dao/dietary-requirement-dao";
import { inTransaction } from "../../database/database";
import { RequirementDTO, type CreateReservationRequestDTO, type UpdateReservationRequestDTO, type UpdateStaffReservationRequestDTO } from "../../models/dto/reservation-dto";
import { NotFoundError } from "../../models/errors/notfound-error";
import { ForbiddenError } from "../../models/errors/forbidden-error";
import { Booking } from "../../models/entities/booking";
import { notifyBookingChanged } from "../../notifications/booking-change";


// Isolate persistence; keep real booking rules and response mapping
vi.mock("../../dao/booking-dao", () => ({
    hasBookingInSlot: vi.fn(), saveBooking: vi.fn(), getBooking: vi.fn(),
    getActiveBookingsByHiker: vi.fn(), getBookingAvailability: vi.fn(),
    deleteSeatings: vi.fn(), insertSeatings: vi.fn(), deleteBooking: vi.fn(),
    getTablesAvailability: vi.fn(),
}));
vi.mock("../../dao/dietary-requirement-dao", () => ({ replaceRequirements: vi.fn() }));
vi.mock("../../services/waiting-list-service", () => ({offerWaitingListSeats: vi.fn(() => []), }));
vi.mock("../../dao/waiting-list-dao", () => ({ saveWaitingRequest: vi.fn() }));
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

/** The seatings as the response shows them, from [table, seats] pairs. */
const seatsOf = (...pairs: [number, number][]) =>
    pairs.map(([table_number, assigned_seats]) => ({ table_number, assigned_seats }));

/** A reservation of the slot, with the given seats ([table, seats] pairs), requirements and hiker (null: temporary hiker). */
const makeReservation = (
    seats: [number, number][] = [[1, 4]],
    requirements: DietaryRequirement[] = [],
    hikerId: number | null = HIKER_ID,
): Reservation => ({
    status: "confirmed",
    booking: new Booking(BOOKING_ID, hikerId),
    date: DAY,
    start_time: START_TIME,
    party_size: seats.reduce((sum, [, n]) => sum + n, 0),
    seatings: seats.map(([t, n]) => makeSeating(t, n)),
    dietary_requirements: requirements,
});

/** A waiting list request of the hiker for the slot: it holds no seats. */
const makeWaiting = (id = BOOKING_ID, start_time = START_TIME, party_size = 4): Reservation => ({
    status: "waiting",
    booking: new Booking(id, HIKER_ID),
    date: DAY,
    start_time,
    party_size,
    dietary_requirements: [],
});

/** A pending offer of the hiker for the slot, holding [table, seats] pairs, made at offered_at (UTC). */
const makeOffered = (
    id = BOOKING_ID, start_time = START_TIME, offered_at = "2030-06-15T06:00:00Z", seats: [number, number][] = [[1, 4]],
): Reservation => ({
    status: "offered",
    booking: new Booking(id, HIKER_ID),
    date: DAY,
    start_time,
    party_size: seats.reduce((sum, [, n]) => sum + n, 0),
    seatings: seats.map(([t, n]) => new SeatedAt(id, DAY, start_time, t, n)),
    dietary_requirements: [],
    offered_at,
});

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
    const NEW_DATE = "2030-06-16";
    const NEW_START = "19:30";

    const update = (request: UpdateReservationRequestDTO) => updateReservation(HIKER_ID, BOOKING_ID, request);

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
                id: BOOKING_ID, date: NEW_DATE, slot: NEW_START, partySize: 4,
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
            vi.mocked(replaceRequirements).mockReturnValue([new DietaryRequirement(5, BOOKING_ID, true, "Peanuts")]);

            const response = update({ requirements: [{ hasAllergies: true, details: "Peanuts" }] });

            expect(response.requirements).toEqual([new RequirementDTO(true, "Peanuts")]);
            expect(response.requirements[0]).toBeInstanceOf(RequirementDTO);
        });

        it("removes all the requirements when an empty list is given", () => {
            vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 4]], [new DietaryRequirement(1, BOOKING_ID, false, "2 vegetarians")]));

            const response = update({ requirements: [] });

            expect(response.requirements).toEqual([]);
        });

        it("keeps the existing requirements when the field is omitted", () => {
            vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 4]], [new DietaryRequirement(1, BOOKING_ID, true, "1 shellfish allergy")]));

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

            expect(update({ partySize: 2 })).toMatchObject({ id: BOOKING_ID, partySize: 2 });
        });
    });
});


describe("DELETE /reservations/:id — cancelReservation controller", () => {
    const OTHER_HIKER_ID = 99;

    beforeEach(() => {
        vi.mocked(getBooking).mockReturnValue(makeReservation());
        vi.mocked(deleteBooking).mockReturnValue(true);
    });

    it("throws NotFoundError for an unknown reservation", () => {
        vi.mocked(getBooking).mockReturnValue(null);

        expect(() => cancelReservation(HIKER_ID, BOOKING_ID)).toThrow(NotFoundError);
    });

    it("throws ForbiddenError for another hiker's reservation", () => {
        vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 4]], [], OTHER_HIKER_ID));

        expect(() => cancelReservation(HIKER_ID, BOOKING_ID)).toThrow(ForbiddenError);
    });

    it("throws ConflictError if the DAO deletes nothing", () => {
        vi.mocked(deleteBooking).mockReturnValue(false);

        expect(() => cancelReservation(HIKER_ID, BOOKING_ID)).toThrow(ConflictError);
    });

    it("lets the hiker withdraw their own waiting request", () => {
        vi.mocked(getBooking).mockReturnValue(makeWaiting());

        expect(cancelReservation(HIKER_ID, BOOKING_ID)).toBeUndefined();
    });
});

describe("PATCH /reservations/:id — changing a waiting request or a pending offer", () => {
    // Waiting requests hold no seats and offers hold seats for the waiting list: neither can be changed
    it.each([
        ["hiker", "waiting", () => updateReservation(HIKER_ID, BOOKING_ID, { partySize: 2 }), makeWaiting],
        ["hiker", "offered", () => updateReservation(HIKER_ID, BOOKING_ID, { partySize: 2 }), makeOffered],
        ["staff", "waiting", () => updateStaffReservation(BOOKING_ID, { partySize: 2 }), makeWaiting],
        ["staff", "offered", () => updateStaffReservation(BOOKING_ID, { partySize: 2 }), makeOffered],
    ])("refuses a %s change of a %s reservation with ConflictError", (_who, _status, change, make) => {
        vi.mocked(getBooking).mockReturnValue(make());

        expect(change).toThrow(ConflictError);
    });
});

describe("PATCH /reservations/:id — updateStaffReservation controller (MH-13)", () => {
    const NEW_DATE = "2030-06-16";

    // Free seats once the reservation's own seats are released: T1 = 4, T2 = 4, T3 = 6, T4 = 2
    const TABLES = [
        { table_number: 1, seats: 4, free_seats: 4 },
        { table_number: 2, seats: 4, free_seats: 4 },
        { table_number: 3, seats: 6, free_seats: 6 },
        { table_number: 4, seats: 2, free_seats: 2 },
    ];

    const update = (request: UpdateStaffReservationRequestDTO) => updateStaffReservation(BOOKING_ID, request);

    beforeEach(() => {
        vi.mocked(getBooking).mockReturnValue(makeReservation());
        vi.mocked(getSlot).mockImplementation((date, start) => new Slot(date, start, 60));
        vi.mocked(getTablesAvailability).mockReturnValue(TABLES);
        vi.mocked(insertSeatings).mockImplementation(((id: number, date: string, start: string, assignment: { table_number: number; assigned_seats: number }[]) =>
            assignment.map((a) => new SeatedAt(id, date, start, a.table_number, a.assigned_seats))) as any);
        vi.mocked(replaceRequirements).mockReturnValue([]);
        vi.mocked(notifyBookingChanged).mockResolvedValue(undefined);
    });

    describe("preconditions", () => {
        it("allows a change after the hiker's 48 hour deadline, until the slot starts", () => {
            expect(() => update({ requirements: [] })).not.toThrow();
        });

        it("throws NotFoundError when the reservation does not exist", () => {
            vi.mocked(getBooking).mockReturnValue(null);

            expect(() => update({ partySize: 2 })).toThrow(NotFoundError);
        });

        it("rejects a change once the original slot has started", () => {
            // The original slot (10:00Z) has started; the requested one (16 Jun) has not
            vi.setSystemTime(new Date("2030-06-15T10:00:00Z"));

            expect(() => update({ date: NEW_DATE })).toThrow(BadRequestError);
        });

        it("throws NotFoundError when the requested slot does not exist", () => {
            vi.mocked(getSlot).mockReturnValue(null);

            expect(() => update({ date: NEW_DATE })).toThrow(NotFoundError);
        });

        it("rejects a move to a slot that has already started", () => {
            // 15 Jun 09:00 Rome = 07:00Z, which is now
            expect(() => update({ slot: "09:00" })).toThrow(BadRequestError);
        });

        it("rejects a move to a slot where the hiker already has another booking", () => {
            vi.mocked(hasBookingInSlot).mockImplementation((_hikerId, date) => date === NEW_DATE);

            expect(() => update({ date: NEW_DATE })).toThrow(ConflictError);
        });

        it("moves a temporary hiker's booking without the duplicate check, as they have no account", () => {
            vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 4]], [], null));
            vi.mocked(hasBookingInSlot).mockReturnValue(true);

            expect(update({ date: NEW_DATE }).date).toBe(NEW_DATE);
        });

        it("does not check for duplicates when the slot does not change", () => {
            // The real DAO would find the reservation itself
            vi.mocked(hasBookingInSlot).mockReturnValue(true);

            expect(update({ partySize: 2 }).partySize).toBe(2);
        });
    });

    describe("seats", () => {
        it("keeps the seats when only the requirements change", () => {
            // An automatic reassignment would pick T1
            vi.mocked(getBooking).mockReturnValue(makeReservation([[2, 4]]));

            expect(update({ requirements: [] }).seatings).toEqual(seatsOf([2, 4]));
        });

        it("assigns the seats with the MH-01 rules when no seatings are given", () => {
            // A party of 2 goes to the smallest table that fits: T4
            expect(update({ partySize: 2 }).seatings).toEqual(seatsOf([4, 2]));
        });

        it("refuses with ConflictError when the slot has not enough free seats", () => {
            expect(() => update({ partySize: 99 })).toThrow(ConflictError);
        });

        it("uses the tables chosen by the staff", () => {
            expect(update({ seatings: seatsOf([2, 4]) }).seatings).toEqual(seatsOf([2, 4]));
        });

        it.each([
            { label: "add up to less than the party size", seatings: seatsOf([2, 3]) },
            { label: "add up to more than the party size", seatings: seatsOf([3, 5]) },
            { label: "use a table that is not in the slot", seatings: seatsOf([9, 4]) },
            { label: "use more tables than needed", seatings: seatsOf([1, 2], [2, 2]) },
        ])("rejects with BadRequestError chosen seatings that $label", ({ seatings }) => {
            expect(() => update({ seatings })).toThrow(BadRequestError);
        });

        it("rejects with ConflictError a chosen table without enough free seats", () => {
            expect(() => update({ seatings: seatsOf([4, 4]) })).toThrow(ConflictError);
        });

        it("accepts chosen seatings that add up to the new party size", () => {
            // The reservation has 4 people; the request changes them to 2
            expect(update({ partySize: 2, seatings: seatsOf([4, 2]) }).seatings).toEqual(seatsOf([4, 2]));
        });

        it("rejects with BadRequestError chosen seatings that add up to the old party size", () => {
            // The reservation has 4 people; the request changes them to 2
            expect(() => update({ partySize: 2, seatings: seatsOf([1, 4]) })).toThrow(BadRequestError);
        });

        it("accepts chosen seatings with as many tables as the automatic assignment", () => {
            // The automatic assignment of 8 is T3 + T4: two tables, like the staff's choice
            expect(update({ partySize: 8, seatings: seatsOf([1, 4], [2, 4]) }).seatings)
                .toEqual(seatsOf([1, 4], [2, 4]));
        });

        it("assigns the seats among the tables of the requested slot", () => {
            vi.mocked(getTablesAvailability).mockImplementation((date) =>
                date === NEW_DATE ? [{ table_number: 5, seats: 4, free_seats: 4 }] : TABLES);

            expect(update({ date: NEW_DATE }).seatings).toEqual(seatsOf([5, 4]));
        });
    });

    describe("dietary requirements", () => {
        it("keeps the existing requirements when the field is omitted", () => {
            vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 4]], [new DietaryRequirement(1, BOOKING_ID, true, "1 shellfish allergy")]));

            expect(update({ partySize: 2 }).requirements).toEqual([{ hasAllergies: true, details: "1 shellfish allergy" }]);
        });
    });

    describe("notifications", () => {
        it("notifies a registered hiker", () => {
            update({ partySize: 2 });

            // Why: the email is fire-and-forget, so the call is the only observable effect
            expect(notifyBookingChanged).toHaveBeenCalled();
        });

        it("does not notify a temporary hiker, who has no email", () => {
            vi.mocked(getBooking).mockReturnValue(makeReservation([[1, 4]], [], null));

            update({ partySize: 2 });

            // Why: same as above
            expect(notifyBookingChanged).not.toHaveBeenCalled();
        });

        it("returns the response without waiting for the notification", () => {
            vi.mocked(notifyBookingChanged).mockReturnValue(new Promise<void>(() => {}));

            expect(update({ partySize: 2 })).toMatchObject({ id: BOOKING_ID, partySize: 2 });
        });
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
        vi.mocked(getBooking).mockReturnValue(makeReservation());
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

describe("POST /reservations/waiting-list — joinWaitingList controller", () => {
    // The slot starts at 10:00 UTC (12:00 in Rome); the file's clock is at 07:00 UTC
    const MENU = "**Alpine Menu**";
    const join = (partySize: number) => joinWaitingList(HIKER_ID, { date: DAY, slot: START_TIME, partySize });

    /** Two tables of 4 and 6 seats (capacity 10) with the given free seats. */
    const givenFreeSeats = (onTable1: number, onTable2: number) =>
        vi.mocked(getTablesAvailability).mockReturnValue([
            { table_number: 1, seats: 4, free_seats: onTable1 },
            { table_number: 2, seats: 6, free_seats: onTable2 },
        ]);

    beforeEach(() => {
        vi.mocked(getSlot).mockReturnValue(new Slot(DAY, START_TIME, 60, MENU));
        givenFreeSeats(0, 0);
        vi.mocked(saveWaitingRequest).mockImplementation((hiker_id, date, start_time, party_size) => ({
            status: "waiting",
            booking: new Booking(BOOKING_ID, hiker_id),
            date,
            start_time,
            party_size,
            dietary_requirements: [],
        }));
    });

    it("puts the party on the waiting list when the slot is full", () => {
        expect(join(4)).toEqual({
            id: BOOKING_ID,
            date: DAY,
            slot: START_TIME,
            partySize: 4,
            seatings: [],
            requirements: [],
            menu: MENU,
            status: "waiting",
        });
    });

    it("refuses with ConflictError while the slot still has seats for the party", () => {
        givenFreeSeats(4, 0);

        expect(() => join(4)).toThrow(ConflictError);
    });

    it("accepts a party one person larger than the free seats", () => {
        givenFreeSeats(3, 0);

        expect(join(4).status).toBe("waiting");
    });

    it("refuses a party larger than the total capacity of the slot", () => {
        expect(() => join(11)).toThrow(BadRequestError);
    });

    it("accepts a party as large as the total capacity of the slot", () => {
        expect(join(10).status).toBe("waiting");
    });

    it("lets the hiker join in the last 2 hours before the slot", () => {
        vi.setSystemTime(new Date("2030-06-15T09:00:00Z"));

        expect(join(4).status).toBe("waiting");
    });

    it("refuses once the slot has started", () => {
        vi.setSystemTime(new Date("2030-06-15T10:00:00Z"));

        expect(() => join(4)).toThrow(BadRequestError);
    });

    it("refuses with ConflictError when the hiker already has a booking in the slot", () => {
        vi.mocked(hasBookingInSlot).mockReturnValue(true);

        expect(() => join(4)).toThrow(ConflictError);
    });

    it("rejects an unknown date/time with BadRequestError", () => {
        vi.mocked(getSlot).mockReturnValue(null);

        expect(() => join(4)).toThrow(BadRequestError);
    });
});

describe("GET /reservations — getReservations controller", () => {
    // Slot 19:00 starts at 17:00 UTC; an offer made at 08:00 UTC ends 6 hours later, at 14:00 UTC
    const confirmed = makeReservation([[1, 4]]);
    const waitingRequest = makeWaiting(43, "19:00", 3);
    const offer = makeOffered(44, "19:00", "2030-06-15T08:00:00Z", [[2, 2]]);

    beforeEach(() => {
        vi.mocked(getActiveBookingsByHiker).mockReturnValue([confirmed, waitingRequest, offer]);
    });

    it("marks a waiting request as waiting, with no seats", () => {
        expect(getReservations(HIKER_ID)[1]).toMatchObject({ id: 43, partySize: 3, seatings: [], status: "waiting" });
    });

    it("marks a pending offer as offered, with the time it expires", () => {
        expect(getReservations(HIKER_ID)[2]).toMatchObject({
            id: 44,
            partySize: 2,
            seatings: seatsOf([2, 2]),
            status: "offered",
            offerExpiresAt: "2030-06-15T14:00:00Z",
        });
    });

    it("shows a confirmed reservation without status or deadline", () => {
        const [reservation] = getReservations(HIKER_ID);

        expect(reservation).toMatchObject({ id: BOOKING_ID, seatings: seatsOf([1, 4]) });
        expect(reservation).not.toHaveProperty("status");
        expect(reservation).not.toHaveProperty("offerExpiresAt");
    });
});
