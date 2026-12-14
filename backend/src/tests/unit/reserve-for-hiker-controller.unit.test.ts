import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStaffReservation, searchStaffHikers } from "../../controllers/reservation-controller";
import { getSlot } from "../../dao/slot-dao";
import { hasBookingInSlot, saveBooking } from "../../dao/booking-dao";
import { getHikerById, searchHikersFilter, type HikerProfile } from "../../dao/hiker-dao";
import { createHikerAccount } from "../../dao/account-dao";
import { inTransaction } from "../../database/database";
import { RequirementDTO, type CreateStaffReservationRequestDTO } from "../../models/dto/reservation-dto";
import { Booking } from "../../models/entities/booking";
import { SeatedAt } from "../../models/entities/seated_at";
import { Slot } from "../../models/entities/slot";
import { Hiker } from "../../models/entities/account";
import { DietaryRequirement } from "../../models/entities/dietary_requirement";
import { BadRequestError } from "../../models/errors/badrequest-error";
import { ConflictError } from "../../models/errors/conflict-error";
import { NotFoundError } from "../../models/errors/notfound-error";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../../config/config";

/*
UNIT tests for the controllers of MH-07 "Reserve for a hiker" (an employee books a table for a hiker).
Covered: createStaffReservation (existing, temporary and registered hiker) and searchStaffHikers.
*/

vi.mock("../../dao/slot-dao", () => ({ getSlot: vi.fn() }));
vi.mock("../../dao/booking-dao", () => ({ hasBookingInSlot: vi.fn(), saveBooking: vi.fn() }));
vi.mock("../../dao/hiker-dao", () => ({ getHikerById: vi.fn(), searchHikersFilter: vi.fn() }));
vi.mock("../../dao/account-dao", () => ({ createHikerAccount: vi.fn() }));
vi.mock("../../dao/dietary-requirement-dao", () => ({ replaceRequirements: vi.fn() }));
vi.mock("../../database/database", () => ({ inTransaction: vi.fn() }));
vi.mock("../../notifications/booking-confirmation", () => ({ notifyBookingCreated: vi.fn() }));
vi.mock("../../notifications/initial-password", () => ({ notifyInitialPassword: vi.fn() }));

const DAY = "2030-06-15";
const START_TIME = "12:00";          // 10:00Z in the hut timezone (Europe/Rome, CEST)
const SLOT_START_UTC = "2030-06-15T10:00:00Z";
const BOOKING_ID = 42;
const HIKER_ID = 7;
const NEW_ACCOUNT_ID = 11;

const BASE = { date: DAY, slot: START_TIME, partySize: 4 };

const EXISTING: CreateStaffReservationRequestDTO = { ...BASE, hiker: { mode: "existing", hikerId: HIKER_ID } };
const TEMPORARY: CreateStaffReservationRequestDTO = {
    ...BASE, hiker: { mode: "temporary", fullname: "Paolo Verdi", mobile_number: "+39 340 111 2233" },
};
const REGISTERED: CreateStaffReservationRequestDTO = {
    ...BASE,
    hiker: {
        mode: "registered",
        fullname: "Anna Neri",
        mobile_number: "+39 333 444 5555",
        email: "anna.neri@mountainhut.test",
        notes: "Arrives late",
        emergency_contact: "Luca Neri +39 333 000 0000",
    },
};

const profile = (id: number | null, booking_id: number | null = null): HikerProfile => ({
    id, booking_id, full_name: "Mario Rossi", mobile_number: "+39 300 123 4567", email: id === null ? null : "mario@mountainhut.test",
});

const saved = (hiker_id: number | null, requirements: DietaryRequirement[] = []) => ({
    booking: new Booking(BOOKING_ID, hiker_id, "confirmed"),
    seatings: [new SeatedAt(BOOKING_ID, DAY, START_TIME, 1, 4)],
    dietary_requirements: requirements,
});

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    // 30 minutes before the slot: inside the hiker cutoff, still open for staff
    vi.setSystemTime(new Date("2030-06-15T09:30:00Z"));
    vi.mocked(inTransaction).mockImplementation((callback) => callback());
    vi.mocked(getSlot).mockReturnValue(new Slot(DAY, START_TIME, 60));
    vi.mocked(hasBookingInSlot).mockReturnValue(false);
    vi.mocked(getHikerById).mockReturnValue(profile(HIKER_ID));
    vi.mocked(createHikerAccount).mockReturnValue(new Hiker(
        NEW_ACCOUNT_ID, "anna.neri@mountainhut.test", "salt", "hash", true,
        "Anna Neri", "+39 333 444 5555", "Arrives late", "Luca Neri +39 333 000 0000",
    ));
    vi.mocked(saveBooking).mockImplementation((hiker) => saved(typeof hiker === "number" ? hiker : null));
});

afterEach(() => vi.useRealTimers());

describe("POST /reservations (staff) — createStaffReservation controller", () => {
    describe("common rules", () => {
        it("throws NotFoundError when the slot does not exist", () => {
            vi.mocked(getSlot).mockReturnValue(null);

            expect(() => createStaffReservation(REGISTERED)).toThrow(NotFoundError);
        });

        it("ignores the hiker 2-hour cutoff: books a slot starting in 30 minutes", () => {
            expect(createStaffReservation(EXISTING).id).toBe(BOOKING_ID);
        });

        it("still books exactly when the slot starts", () => {
            vi.setSystemTime(new Date(SLOT_START_UTC));

            expect(createStaffReservation(EXISTING).id).toBe(BOOKING_ID);
        });

        it.each([
            { label: "one millisecond after the start", now: "2030-06-15T10:00:00.001Z" },
            { label: "on a past day", now: "2030-06-16T08:00:00Z" },
        ])("rejects a slot that has already started ($label)", ({ now }) => {
            vi.setSystemTime(new Date(now));

            expect(() => createStaffReservation(REGISTERED)).toThrow(BadRequestError);
        });

        it("returns the saved dietary requirements mapped to DTOs", () => {
            vi.mocked(saveBooking).mockReturnValue(saved(HIKER_ID, [
                new DietaryRequirement(1, BOOKING_ID, true, "1 peanut allergy"),
                new DietaryRequirement(2, BOOKING_ID, false, "2 vegetarians"),
            ]));

            const response = createStaffReservation({
                ...EXISTING,
                requirements: [
                    { hasAllergies: true, details: "1 peanut allergy" },
                    { hasAllergies: false, details: "2 vegetarians" },
                ],
            });

            expect(response.requirements).toEqual([
                new RequirementDTO(true, "1 peanut allergy"),
                new RequirementDTO(false, "2 vegetarians"),
            ]);
            expect(response.requirements[0]).toBeInstanceOf(RequirementDTO);
        });
    });

    describe("existing hiker", () => {
        it("returns the booking for the hiker account without a password", () => {
            const response = createStaffReservation(EXISTING);

            expect(response).toEqual({
                id: BOOKING_ID,
                date: DAY,
                slot: START_TIME,
                partySize: 4,
                seatings: [{ table_number: 1, assigned_seats: 4 }],
                requirements: [],
                hikerId: HIKER_ID,
            });
            expect(response).not.toHaveProperty("initialPassword");
        });

        it.each([
            { label: "does not exist", found: null },
            { label: "is a temporary hiker without account", found: profile(null, 3) },
        ])("throws NotFoundError when the hiker $label", ({ found }) => {
            vi.mocked(getHikerById).mockReturnValue(found);

            expect(() => createStaffReservation(EXISTING)).toThrow(NotFoundError);
        });

        it("throws ConflictError when the hiker already has a booking in the slot", () => {
            vi.mocked(hasBookingInSlot).mockReturnValue(true);

            expect(() => createStaffReservation(EXISTING)).toThrow(ConflictError);
        });

        it("throws ConflictError when the capacity is no longer available", () => {
            vi.mocked(saveBooking).mockReturnValue(null);

            expect(() => createStaffReservation(EXISTING)).toThrow(ConflictError);
        });
    });

    describe("temporary hiker", () => {
        it("returns a null hikerId and no password", () => {
            const response = createStaffReservation(TEMPORARY);

            expect(response.hikerId).toBeNull();
            expect(response).not.toHaveProperty("initialPassword");
        });

        it("skips the duplicate-booking check: a temporary hiker has no account", () => {
            vi.mocked(hasBookingInSlot).mockReturnValue(true);
            vi.mocked(getHikerById).mockReturnValue(null);

            expect(createStaffReservation(TEMPORARY).id).toBe(BOOKING_ID);
        });

        it("throws ConflictError when the capacity is no longer available", () => {
            vi.mocked(saveBooking).mockReturnValue(null);

            expect(() => createStaffReservation(TEMPORARY)).toThrow(ConflictError);
        });
    });

    describe("registered hiker", () => {
        it("books for the newly created account", () => {
            const response = createStaffReservation(REGISTERED);

            expect(response.hikerId).toBe(NEW_ACCOUNT_ID);
        });

        it("generates an initial password that satisfies the password rules", () => {
            const { initialPassword } = createStaffReservation(REGISTERED);

            expect(initialPassword!.length).toBeGreaterThanOrEqual(PASSWORD_MIN_LENGTH);
            expect(initialPassword!.length).toBeLessThanOrEqual(PASSWORD_MAX_LENGTH);
        });

        it("generates a different password for every account", () => {
            const first = createStaffReservation(REGISTERED).initialPassword;
            const second = createStaffReservation(REGISTERED).initialPassword;

            expect(first).not.toBe(second);
        });

        it("throws ConflictError when the email is already registered", () => {
            vi.mocked(createHikerAccount).mockReturnValue(null);

            expect(() => createStaffReservation(REGISTERED)).toThrow(ConflictError);
        });

        it("throws ConflictError on missing capacity after the account was created", () => {
            vi.mocked(saveBooking).mockReturnValue(null);

            expect(() => createStaffReservation(REGISTERED)).toThrow(ConflictError);
        });
    });
});

describe("GET /accounts/hikers (staff) — searchStaffHikers controller", () => {
    it("maps registered and temporary hikers to the response DTO", () => {
        vi.mocked(searchHikersFilter).mockReturnValue([
            profile(HIKER_ID),
            { id: null, booking_id: 3, full_name: "Paolo Verdi", mobile_number: null, email: null },
        ]);

        expect(searchStaffHikers({ name: "o" })).toEqual([
            {
                id: HIKER_ID, bookingId: null, fullname: "Mario Rossi",
                mobile_number: "+39 300 123 4567", email: "mario@mountainhut.test", hasAccount: true,
            },
            {
                id: null, bookingId: 3, fullname: "Paolo Verdi",
                mobile_number: null, email: null, hasAccount: false,
            },
        ]);
    });
});
