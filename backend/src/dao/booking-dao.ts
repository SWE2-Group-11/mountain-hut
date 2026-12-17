import { db } from "../database/database";
import { Booking, type BookingStatus } from "../models/entities/booking";
import { replaceRequirements, type RequirementInput } from "./dietary-requirement-dao";
import { SeatedAt } from "../models/entities/seated_at";
import { TableSeating } from "../models/entities/table_seating";
import { DietaryRequirement } from "../models/entities/dietary_requirement";
import { getDietaryRequirementsByBooking } from "./dietary-requirement-dao";
import { assignSeats, type TableAvailability, type Assignment } from "../domain/booking-rules";

type ReservationBase = {
    booking: Booking;                 // id and hiker
    date: string;                     // YYYY-MM-DD
    start_time: string;               // HH:MM
    party_size: number;
    dietary_requirements: DietaryRequirement[];
};

export type ConfirmedReservation = ReservationBase & { status: Extract<BookingStatus, "confirmed">; seatings: SeatedAt[] };
export type OfferedReservation = ReservationBase & { status: Extract<BookingStatus, "offered">; seatings: SeatedAt[]; offered_at: string };
export type WaitingReservation = ReservationBase & { status: Extract<BookingStatus, "waiting"> };

export type Reservation = ConfirmedReservation | OfferedReservation | WaitingReservation;

/**
 * Retrieves every table of a slot with the number of seats still free.
 * @param date The day of the slot (YYYY-MM-DD).
 * @param start_time The start time of the slot (HH:MM).
 * @returns The tables of the slot ordered by table number.
 */
export const getTablesAvailability = (date: string, start_time: string): TableAvailability[] => {
    const sql = `
        SELECT st.table_number, st.seats,
               st.seats - COALESCE((
                   SELECT SUM(sa.assigned_seats)
                   FROM seated_at sa
                   WHERE sa.slot_date = st.slot_date
                     AND sa.slot_start_time = st.slot_start_time
                     AND sa.table_number = st.table_number
               ), 0) AS free_seats
        FROM slot_table st
        WHERE st.slot_date = ? AND st.slot_start_time = ?
        ORDER BY st.table_number`;
    return db.prepare<[string, string], TableAvailability>(sql).all(date, start_time);
};


export type TemporaryHikerInput = {
    full_name: string;
    mobile_number: string | null;
};

/**
 * Persists a new booking with the seats assigned to it and its dietary requirements, atomically.
 * @param hiker The account id of an hiker making the reservation, or the data of a temporary hiker trough witch is made a reservation.
 * @param date The day of the slot (YYYY-MM-DD).
 * @param start_time The start time of the slot (HH:MM).
 * @param party_size The number of people to seat.
 * @param requirements The dietary requirements of the party, validated by the caller (none if omitted).
 * @returns The new booking with its seatings and dietary requirements,
 * or null if the capacity is no longer available.
 */
export const saveBooking = (
    hiker: number | TemporaryHikerInput,   // account id, or the data of a temporary hiker
    date: string,
    start_time: string,
    party_size: number,
    requirements: RequirementInput[] = []
): { booking: Booking; seatings: SeatedAt[]; dietary_requirements: DietaryRequirement[] } | null =>
    db.transaction(() => {
        const assignment = getBookingAvailability(date, start_time, party_size);
        if (!assignment || (Array.isArray(assignment) && assignment.length === 0)) return null;

        const hiker_id = typeof hiker === "number" ? hiker : null;
        const result = db.prepare("INSERT INTO booking (hiker_id, status) VALUES (?, 'confirmed')").run(hiker_id);
        const booking = new Booking(Number(result.lastInsertRowid), hiker_id);

        if (typeof hiker !== "number") {
            db.prepare("INSERT INTO temporary_hiker (booking_id, full_name, mobile_number) VALUES (?, ?, ?)")
                .run(booking.id, hiker.full_name, hiker.mobile_number);
        }

        const sql = `INSERT INTO seated_at
                     (booking_id, slot_date, slot_start_time, table_number, assigned_seats)
                     VALUES (?, ?, ?, ?, ?)`;
        const insert = db.prepare(sql);
        const seatings: SeatedAt[] = [];
        for (const a of assignment) {
            insert.run(booking.id, date, start_time, a.table_number, a.assigned_seats);
            seatings.push(new SeatedAt(booking.id, date, start_time, a.table_number, a.assigned_seats));
        }

        const dietary_requirements = requirements.length > 0
            ? replaceRequirements(booking.id, requirements)
            : [];
        return { booking, seatings, dietary_requirements };
    })();

/** 
 * Checks whether a party can be accommodated in the selected slot.
 * Returns a possible table arrangement without reserving any seats.
 * @param date The slot date (YYYY-MM-DD).
 * @param start_time The slot start time (HH:mm).
 * @param party_size A positive integer, validated by the caller.
 * @returns The proposed assignments, or null if the slot does not exist, has no tables,
 * has not enough free seats, or the party size is not a positive integer.
 * Callers must check that the slot exists (getSlot) to answer 404.
 */
export const getBookingAvailability = (
    date: string,
    start_time: string,
    party_size: number
): Assignment[] | null => {
    const tables = getTablesAvailability(date, start_time);
    return assignSeats(tables, party_size);
}

/**
 * Removes all the seats assigned to a booking, releasing them for other reservations.
 * @param booking_id The id of the booking whose seats are released.
 */
export const deleteSeatings = (booking_id: number): void => {
    db.prepare("DELETE FROM seated_at WHERE booking_id = ?").run(booking_id);
};

/**
 * Persists the given seat assignment for a booking.
 * @param booking_id The id of the booking the seats are assigned to.
 * @param date The day of the slot (YYYY-MM-DD).
 * @param start_time The start time of the slot (HH:MM).
 * @param assignment The seats to assign per table.
 * @returns The created seatings, in the same order as the assignment.
 */
export const insertSeatings = (
    booking_id: number,
    date: string,
    start_time: string,
    assignment: Assignment[]
): SeatedAt[] => {
    const sql = `INSERT INTO seated_at
                 (booking_id, slot_date, slot_start_time, table_number, assigned_seats)
                 VALUES (?, ?, ?, ?, ?)`;
    const insert = db.prepare(sql);

    return assignment.map((a) => {
        insert.run(booking_id, date, start_time, a.table_number, a.assigned_seats);
        return new SeatedAt(booking_id, date, start_time, a.table_number, a.assigned_seats);
    });
};

/**
 * Retrieves the seats assigned to a booking.
 * All the seatings of a booking belong to the same slot.
 * @param booking_id The id of the booking.
 * @returns The seatings ordered by table number (empty if none).
 */
export const getSeatingsByBooking = (booking_id: number): SeatedAt[] => {
    const sql = `SELECT booking_id, slot_date, slot_start_time, table_number, assigned_seats
                 FROM seated_at
                 WHERE booking_id = ?
                 ORDER BY table_number`;
    return db.prepare<[number], SeatedAt>(sql).all(booking_id);
};

/**
 * Retrieves a booking with its slot, party size, seatings and dietary requirements.
 * @param booking_id The id of the booking.
 * @returns The reservation, or null if it does not exist or its data is incomplete.
 */
export const getBooking = (booking_id: number): Reservation | null => {
    const row = db.prepare<[number], { id: number; hiker_id: number | null; status: BookingStatus; offered_at: string | null }>(
        "SELECT id, hiker_id, status, offered_at FROM booking WHERE id = ?"
    ).get(booking_id);
    if (!row) return null;

    const booking = new Booking(row.id, row.hiker_id);
    const dietary_requirements = getDietaryRequirementsByBooking(booking_id);

    // A waiting booking has no seats: its slot and party size are in is_waiting_for
    if (row.status === "waiting") {
        const request = db.prepare<[number], { slot_date: string; slot_start_time: string; party_size: number }>(
            "SELECT slot_date, slot_start_time, party_size FROM is_waiting_for WHERE booking_id = ?"
        ).get(booking_id);
        if (!request) return null;
        return {
            status: "waiting",
            booking,
            date: request.slot_date,
            start_time: request.slot_start_time,
            party_size: request.party_size,
            dietary_requirements,
        };
    }

    const seatings = getSeatingsByBooking(booking_id);
    if (seatings.length === 0) return null;

    const seated = {
        booking,
        date: seatings[0].slot_date,
        start_time: seatings[0].slot_start_time,
        party_size: seatings.reduce((sum, s) => sum + s.assigned_seats, 0),
        seatings,
        dietary_requirements,
    };
    // offered_at is set for every offered booking (CHECK in init.sql)
    return row.status === "offered"
        ? { ...seated, status: "offered", offered_at: row.offered_at! }
        : { ...seated, status: "confirmed" };
};

/**
 * Retrieves the bookings of a hiker whose slot has not started yet.
 * @param hiker_id The id of the hiker.
 * @param now The current local date-time in the hut timezone (YYYY-MM-DD HH:MM).
 * @returns The active reservations ordered by slot date and time (empty if none).
 */
export const getActiveBookingsByHiker = (hiker_id: number, now: string): Reservation[] => {
    const sql = `
        SELECT id FROM (
            SELECT b.id, sa.slot_date || ' ' || sa.slot_start_time AS slot_at
            FROM booking b JOIN seated_at sa ON sa.booking_id = b.id
            WHERE b.hiker_id = @hiker_id
            UNION
            SELECT b.id, w.slot_date || ' ' || w.slot_start_time
            FROM booking b JOIN is_waiting_for w ON w.booking_id = b.id
            WHERE b.hiker_id = @hiker_id
        )
        WHERE slot_at > @now
        ORDER BY slot_at, id`;
    const rows = db.prepare<{ hiker_id: number; now: string }, { id: number }>(sql).all({ hiker_id, now });
    const reservations: Reservation[] = [];
    for (const row of rows) {
        const reservation = getBooking(row.id);
        if (reservation !== null) {
            reservations.push(reservation);
        }
    }
    return reservations;
};

/**
 * Checks whether a hiker already has a booking in a slot (only one booking per slot is allowed).
 * @param hiker_id The account of the hiker.
 * @param date The day of the slot (YYYY-MM-DD).
 * @param start_time The start time of the slot (HH:MM).
 * @returns true if the hiker already has a booking in the slot, whatever its status, false otherwise.
 */
export const hasBookingInSlot = (hiker_id: number, date: string, start_time: string): boolean => {
    const sql = `
        SELECT 1 FROM booking b JOIN seated_at sa ON sa.booking_id = b.id
        WHERE b.hiker_id = @hiker_id AND sa.slot_date = @date AND sa.slot_start_time = @start_time
        UNION ALL
        SELECT 1 FROM booking b JOIN is_waiting_for w ON w.booking_id = b.id
        WHERE b.hiker_id = @hiker_id AND w.slot_date = @date AND w.slot_start_time = @start_time
        LIMIT 1`;
    return db.prepare<{ hiker_id: number; date: string; start_time: string }, { 1: number }>(sql)
        .get({ hiker_id, date, start_time }) !== undefined;
};

/**
 * Removes a booking in any status: a cancellation, a withdrawal from the waiting list, or a declined or expired offer.
 * Its seatings, waiting list request, dietary requirements and temporary hiker data
 * are removed with it through ON DELETE CASCADE, releasing the seats.
 * @param booking_id The id of the booking to remove.
 * @returns true if the booking existed and was removed, false otherwise.
 */
export const deleteBooking = (booking_id: number): boolean =>
    db.prepare("DELETE FROM booking WHERE id = ?").run(booking_id).changes > 0;

/**
 * Retrieves who sits at each table of a slot: one row per booking and table,
 * with the name of the hiker or of the temporary hiker.
 * @param date The day of the slot (YYYY-MM-DD).
 * @param start_time The start time of the slot (HH:MM).
 * @returns The seatings ordered by table number and booking id; [] if the slot has no bookings
 * or does not exist (callers must check that the slot exists with getSlot to answer 404).
 */
export const getSlotSeatings = (date: string, start_time: string): TableSeating[] => {
    const sql = `
        SELECT sa.table_number, sa.booking_id, sa.assigned_seats, b.hiker_id,
               COALESCE(h.full_name, t.full_name) AS full_name
        FROM seated_at sa
        JOIN booking b              ON b.id = sa.booking_id
        LEFT JOIN hiker h           ON h.account_id = b.hiker_id
        LEFT JOIN temporary_hiker t ON t.booking_id = b.id
        WHERE sa.slot_date = @date AND sa.slot_start_time = @start_time
        ORDER BY sa.table_number, sa.booking_id`;
    return db
        .prepare<{ date: string; start_time: string }, {
            table_number: number; booking_id: number; assigned_seats: number;
            hiker_id: number | null; full_name: string;
        }>(sql)
        .all({ date, start_time })
        .map((r) => new TableSeating(r.table_number, r.booking_id, r.assigned_seats, r.hiker_id, r.full_name));
};