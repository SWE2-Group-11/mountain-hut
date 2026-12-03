import { type CreateSlotRequestDTO } from "../../models/dto/slot-dto";
import { BadRequestError } from "../../models/errors/badrequest-error";
import { SlotTable } from "../../models/entities/slot_table";
import { ConflictError } from "../../models/errors/conflict-error";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSlot, getConfigurations, getAvailability, getSlotOccupancy, getSlots } from "../../controllers/slot-controller";
import { getAvailableSlotsByDate, getSavedConfigurations, getSlot, getSlotOccupancyByDate, getSlotTables, saveSlot, type SlotAvailability, type SlotConfiguration, type SlotOccupancy } from "../../dao/slot-dao";
import { getBookingAvailability } from "../../dao/booking-dao";
import { type Assignment } from "../../domain/booking-rules";
import { GetAvailabilityResponseDTO, type GetAvailabilityRequestDTO } from "../../models/dto/slot-dto";
import { Slot } from "../../models/entities/slot";
import { NotFoundError } from "../../models/errors/notfound-error";

// Isolate persistence; keep real booking rules and response mapping
vi.mock("../../dao/slot-dao", () => ({
    getAvailableSlotsByDate: vi.fn(), getSavedConfigurations: vi.fn(),
    getSlot: vi.fn(), getSlotTables: vi.fn(), saveSlot: vi.fn(),
    getSlotOccupancyByDate: vi.fn(),
}));
vi.mock("../../dao/booking-dao", () => ({ getBookingAvailability: vi.fn() }));

const MENU = "**Lunch**\n- Soup";
const DAY = "2030-06-15";
const START_TIME = "12:00";

function makeAvailability(
    startTime: string,
    totalSeats = 10,
    availableSeats = 6,
    menu: string | null = null,
): SlotAvailability {
    return {
        slot: new Slot(DAY, startTime, 60, menu),
        total_seats: totalSeats,
        available_seats: availableSeats,
    };
}

function makeOccupancy(
    startTime: string,
    totalSeats = 10,
    bookedSeats = 4,
    menu: string | null = null,
): SlotOccupancy {
    return {
        ...makeAvailability(startTime, totalSeats, totalSeats - bookedSeats, menu),
        booked_seats: bookedSeats,
    };
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-06-15T07:00:00Z"));
    vi.mocked(getAvailableSlotsByDate).mockReturnValue([]);
});

afterEach(() => vi.useRealTimers());

describe("GET /slots — getSlots controller", () => {
        it("returns [] when the DAO finds no available slots", () => {
        expect(getSlots({ date: DAY })).toEqual([]);
    });

    it("returns [] when every returned slot is past its booking cutoff", () => {
        vi.mocked(getAvailableSlotsByDate).mockReturnValue([
            makeAvailability("09:00"),
            makeAvailability("10:00"),
        ]);

        expect(getSlots({ date: DAY })).toEqual([]);
    });

    it("filters closed windows and maps the remaining slots to DTOs", () => {
        vi.mocked(getAvailableSlotsByDate).mockReturnValue([
            makeAvailability("10:00", 10, 5),
            makeAvailability("12:00", 12, 4, MENU),
            makeAvailability("14:00", 20, 7),
        ]);

        expect(getSlots({ date: DAY })).toEqual([
            {
                date: DAY, start_time: "12:00", duration: 60,
                total_seats: 12, available_seats: 4, menu: MENU,
            },
            {
                date: DAY, start_time: "14:00", duration: 60,
                total_seats: 20, available_seats: 7, menu: null,
            },
        ]);
    });

    it("includes the exact cutoff, then excludes the slot after one millisecond", () => {
        vi.mocked(getAvailableSlotsByDate).mockReturnValue([
            makeAvailability(START_TIME),
        ]);

        vi.setSystemTime(new Date("2030-06-15T08:00:00Z"));
        expect(getSlots({ date: DAY })).toHaveLength(1);

        vi.setSystemTime(new Date("2030-06-15T08:00:00.001Z"));
        expect(getSlots({ date: DAY })).toEqual([]);
    });
});

describe("GET /slots/occupancy — getSlotOccupancy controller", () => {
    it("returns booked and remaining seats of every slot, in the DAO order", () => {
        vi.mocked(getSlotOccupancyByDate).mockReturnValue([
            makeOccupancy("12:00", 12, 8, MENU),
            makeOccupancy("19:00", 20, 5),
        ]);

        expect(getSlotOccupancy({ date: DAY })).toEqual([
            {
                date: DAY, start_time: "12:00", duration: 60,
                total_seats: 12, available_seats: 4, bookedSeats: 8, menu: MENU,
            },
            {
                date: DAY, start_time: "19:00", duration: 60,
                total_seats: 20, available_seats: 15, bookedSeats: 5, menu: null,
            },
        ]);
    });

    it("keeps slots past their booking cutoff, unlike getSlots", () => {
        // 07:00Z: 09:00 and 10:00 are closed for hikers but must stay visible to the staff
        vi.mocked(getSlotOccupancyByDate).mockReturnValue([
            makeOccupancy("09:00"),
            makeOccupancy("10:00"),
        ]);

        expect(getSlotOccupancy({ date: DAY }).map((s) => s.start_time)).toEqual(["09:00", "10:00"]);
    });
});

describe("GET /slots/availability — getAvailability controller", () => {
    const REQUEST: GetAvailabilityRequestDTO = {
        date: DAY, slot: START_TIME, partySize: 4,
    };

    function makeAssignment(tableNumber: number, assignedSeats: number): Assignment {
        return { table_number: tableNumber, assigned_seats: assignedSeats };
    }

    beforeEach(() => {
        // By default the slot exists and is open (12:00 Rome = 10:00Z, cutoff 08:00Z)
        vi.mocked(getSlot).mockReturnValue(new Slot(DAY, START_TIME, 60, MENU));
        vi.mocked(getBookingAvailability).mockReturnValue(null);
    });

    it.each([
        { label: "one table", assignment: [[1, 4]] },
        { label: "multiple tables", assignment: [[3, 2], [1, 2]] },
    ])("returns the proposed split with $label", ({ assignment }) => {
        // Why: the user must see which tables and how many seats each, in the DAO's order
        vi.mocked(getBookingAvailability).mockReturnValue(
            assignment.map(([table, seats]) => makeAssignment(table, seats)),
        );

        const response = getAvailability({ ...REQUEST });

        expect(response).toEqual({
            available: assignment.map(([tableNumber, assignedSeats]) => ({
                tableNumber, assignedSeats,
            })),
            menu: MENU,
        });
    });

    it("rejects an unknown date/time with NotFoundError", () => {
        // Why: "slot does not exist" (404) must not be confused with "not enough seats"
        vi.mocked(getSlot).mockReturnValue(null);

        expect(() => getAvailability(REQUEST)).toThrow(NotFoundError);
        expect(() => getAvailability(REQUEST)).toThrow("Slot not found");
    });

    it("returns an empty arrangement, not an error, when the party cannot be seated", () => {
        // Why: a full slot is a normal answer (200 with available: []), not a failure
        vi.mocked(getBookingAvailability).mockReturnValue(null);

        const response = getAvailability(REQUEST);

        expect(response).toEqual({ available: [], menu: MENU });
    });

    it("returns an empty arrangement after the booking cutoff, even with free seats", () => {
        // Why: a slot that can no longer be booked must not look available
        vi.setSystemTime(new Date("2030-06-15T08:00:00.001Z"));
        vi.mocked(getBookingAvailability).mockReturnValue([makeAssignment(1, 4)]);

        const response = getAvailability(REQUEST);

        expect(response).toEqual({ available: [], menu: MENU });
    });

    it("still proposes seats exactly at the booking cutoff", () => {
        // Why: the cutoff is inclusive, same as getSlots and createReservation
        vi.setSystemTime(new Date("2030-06-15T08:00:00Z"));
        vi.mocked(getBookingAvailability).mockReturnValue([makeAssignment(1, 4)]);

        const response = getAvailability(REQUEST);

        expect(response.available).toHaveLength(1);
    });

    it("returns an empty arrangement for a slot that has already started", () => {
        // Why: past slots are closed too, even with free seats
        vi.setSystemTime(new Date("2030-06-15T13:00:00Z"));
        vi.mocked(getBookingAvailability).mockReturnValue([makeAssignment(1, 4)]);

        const response = getAvailability(REQUEST);

        expect(response).toEqual({ available: [], menu: MENU });
    });

    it("returns a DTO without database field names", () => {
        // Why: the API returns DTOs, never DAO data (architecture rule)
        vi.mocked(getBookingAvailability).mockReturnValue([makeAssignment(1, 4)]);

        const response = getAvailability(REQUEST);

        expect(response).toBeInstanceOf(GetAvailabilityResponseDTO);
        expect(response.available[0]).not.toHaveProperty("table_number");
        expect(response.available[0]).not.toHaveProperty("assigned_seats");
    });

    it("propagates a slot lookup failure instead of treating it as no capacity", () => {
        // Why: a DB error must reach the global 500 handler, not become "not available"
        const failure = new Error("simulated slot lookup failure");
        vi.mocked(getSlot).mockImplementation(() => { throw failure; });

        expect(() => getAvailability(REQUEST)).toThrow(failure);
    });

    it("propagates an availability query failure for the global 500 handler", () => {
        // Why: same as above, for the seat query
        const failure = new Error("simulated availability query failure");
        vi.mocked(getBookingAvailability).mockImplementation(() => { throw failure; });

        expect(() => getAvailability(REQUEST)).toThrow(failure);
    });
});

const slotWithTables = (date: string, start: string, duration: number, tables: [number, number][]) => ({
    slot: new Slot(date, start, duration),
    tables: tables.map(([n, s]) => new SlotTable(date, start, n, s)),
});

describe("GET /slots/configurations — getConfigurations controller", () => {
    it("maps each configuration to date, startTime, endTime, tables and totalSeats, keeping DAO order", () => {
        vi.mocked(getSavedConfigurations).mockReturnValue([
            slotWithTables("2026-12-02", "19:00", 150, [[1, 4], [2, 2]]),
            slotWithTables("2026-12-01", "12:00", 60, [[3, 6]]),
        ]);
        const result = getConfigurations({ limit: 20 });
        expect(JSON.parse(JSON.stringify(result))).toEqual([
            {
                date: "2026-12-02",
                startTime: "19:00",
                endTime: "21:30",
                tables: [{ tableNumber: 1, seats: 4 }, { tableNumber: 2, seats: 2 }],
                totalSeats: 6,
            },
            {
                date: "2026-12-01",
                startTime: "12:00",
                endTime: "13:00",
                tables: [{ tableNumber: 3, seats: 6 }],
                totalSeats: 6,
            },
        ]);
    });
});

describe("POST /slots — createSlot controller", () => {
    const base = { date: "2026-12-01", startTime: "12:00", endTime: "14:00" };

    it("returns the created slot with its tables, end time and total seats", () => {
        vi.mocked(saveSlot).mockReturnValue(slotWithTables("2026-12-01", "12:00", 120, [[1, 4], [2, 2]]));

        const result = createSlot({ ...base, tables: [{ tableNumber: 1, seats: 4 }, { tableNumber: 2, seats: 2 }] });

        expect(JSON.parse(JSON.stringify(result))).toEqual({
            date: "2026-12-01",
            startTime: "12:00",
            endTime: "14:00",
            tables: [{ tableNumber: 1, seats: 4 }, { tableNumber: 2, seats: 2 }],
            totalSeats: 6,
        });
    });

    it("copies the tables of the slot referenced by copyFrom", () => {
        vi.mocked(getSlot).mockReturnValue(new Slot("2026-11-30", "19:00", 90));
        vi.mocked(getSlotTables).mockReturnValue([
            new SlotTable("2026-11-30", "19:00", 5, 8),
            new SlotTable("2026-11-30", "19:00", 6, 3),
        ]);
        vi.mocked(saveSlot).mockReturnValue(slotWithTables("2026-12-01", "12:00", 120, [[5, 8], [6, 3]]));

        const result = createSlot({ ...base, copyFrom: { date: "2026-11-30", startTime: "19:00" } });

        expect(result.totalSeats).toBe(11);
    });

    it("throws NotFoundError (404) when the copyFrom slot does not exist", () => {
        vi.mocked(getSlot).mockReturnValue(null);

        expect(() => createSlot({ ...base, copyFrom: { date: "2026-11-30", startTime: "19:00" } }))
            .toThrow(NotFoundError);
    });

    it("throws ConflictError (409) when the slot overlaps an existing one", () => {
        vi.mocked(saveSlot).mockReturnValue(null);

        expect(() => createSlot({ ...base, tables: [{ tableNumber: 1, seats: 4 }] }))
            .toThrow(ConflictError);
    });
});

const CAPACITY_DAY = "2030-06-15";
const CAPACITY_SOURCE = { date: "2030-06-14", startTime: "19:00" };
const CAPACITY_TABLES = [{ tableNumber: 3, seats: 4 }, { tableNumber: 7, seats: 6 }];
const CAPACITY_REQUEST = {
    date: CAPACITY_DAY, startTime: "12:15", endTime: "14:00", tables: CAPACITY_TABLES,
} satisfies CreateSlotRequestDTO;

function capacityConfiguration(
    date = CAPACITY_DAY,
    startTime = "12:15",
    duration = 105,
    tables: [number, number][] = [[3, 4], [7, 6]],
): SlotConfiguration {
    return {
        slot: new Slot(date, startTime, duration),
        tables: tables.map(([number, seats]) => new SlotTable(date, startTime, number, seats)),
    };
}

describe("POST /slots — createSlot controller, boundary and error cases", () => {
    const copiedRequest = { date: CAPACITY_DAY, startTime: "12:15", endTime: "14:00", copyFrom: CAPACITY_SOURCE };

    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(getSlot).mockReturnValue(new Slot(CAPACITY_SOURCE.date, CAPACITY_SOURCE.startTime, 90));
        vi.mocked(getSlotTables).mockReturnValue(capacityConfiguration(CAPACITY_SOURCE.date, CAPACITY_SOURCE.startTime).tables);
        vi.mocked(saveSlot).mockReturnValue(capacityConfiguration());
    });

    it("does not mutate explicit tables", () => {
        const request = structuredClone(CAPACITY_REQUEST);
        createSlot(request);
        expect(request).toEqual(CAPACITY_REQUEST);
    });

    it("does not mutate the source tables when copying a configuration", () => {
        const source = capacityConfiguration(CAPACITY_SOURCE.date, CAPACITY_SOURCE.startTime, 90, [[9, 8], [2, 3]]);
        const snapshot = structuredClone(source);
        vi.mocked(getSlotTables).mockReturnValue(source.tables);
        createSlot(copiedRequest);
        expect(source).toEqual(snapshot);
    });

    it("rejects a copy source without tables with BadRequestError", () => {
        vi.mocked(getSlotTables).mockReturnValue([]);
        expect(() => createSlot(copiedRequest)).toThrow(BadRequestError);
    });

    it("also raises ConflictError for an overlapping slot created from copied tables", () => {
        vi.mocked(saveSlot).mockReturnValue(null);
        expect(() => createSlot(copiedRequest)).toThrow(ConflictError);
    });
});
