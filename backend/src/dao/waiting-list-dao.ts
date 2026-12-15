import { db } from "../database/database";
import { Booking, type BookingStatus } from "../models/entities/booking";
import { SeatedAt } from "../models/entities/seated_at";
import { replaceRequirements, type RequirementInput } from "./dietary-requirement-dao";
import { insertSeatings, type WaitingReservation } from "./booking-dao";
import type { Assignment } from "../domain/booking-rules";
import { toTimestamp } from "../services/date-service";

/** A waiting request in the queue of a slot. */
export type WaitingRequest = { booking_id: number; party_size: number };

/** A waiting request or a pending offer, with its slot. */
export type UnconfirmedBooking = {
    booking_id: number;
    status: Extract<BookingStatus, "waiting" | "offered">;
    slot_date: string;
    slot_start_time: string;
    offered_at: string | null;
};

/**
 * Puts a hiker on the waiting list of a slot, with the party size and the dietary requirements, atomically.
 * @param hiker_id The account of the hiker.
 * @param date The day of the slot (YYYY-MM-DD).
 * @param start_time The start time of the slot (HH:MM).
 * @param party_size The number of people to seat.
 * @param requirements The dietary requirements of the party, validated by the caller (none if omitted).
 * @returns The waiting reservation.
 */
export const saveWaitingRequest = (
    hiker_id: number,
    date: string,
    start_time: string,
    party_size: number,
    requirements: RequirementInput[] = []
): WaitingReservation => db.transaction((): WaitingReservation => {
    const booking_id = Number(db.prepare("INSERT INTO booking (hiker_id, status) VALUES (?, 'waiting')")
        .run(hiker_id).lastInsertRowid);
    db.prepare("INSERT INTO is_waiting_for (booking_id, slot_date, slot_start_time, party_size) VALUES (?, ?, ?, ?)")
        .run(booking_id, date, start_time, party_size);
    const dietary_requirements = requirements.length > 0 ? replaceRequirements(booking_id, requirements) : [];
    return {
        status: "waiting",
        booking: new Booking(booking_id, hiker_id),
        date,
        start_time,
        party_size,
        dietary_requirements,
    };
})();

/**
 * Retrieves the waiting requests of a slot in the order they are offered:
 * largest party first, then the earliest request.
 * @param date The day of the slot (YYYY-MM-DD).
 * @param start_time The start time of the slot (HH:MM).
 * @returns The queue of the slot (empty if none).
 */
export const getWaitingRequests = (date: string, start_time: string): WaitingRequest[] =>
    db.prepare<[string, string], WaitingRequest>(`
        SELECT booking_id, party_size
        FROM is_waiting_for
        WHERE slot_date = ? AND slot_start_time = ?
        ORDER BY party_size DESC, booking_id`).all(date, start_time);

/**
 * Offers the seats to a waiting request: holds the seats in its slot and marks the booking as offered, atomically.
 * @param booking_id The id of the waiting booking.
 * @param assignment The seats to hold per table, in the slot of the request.
 * @param offered_at The time of the offer.
 * @returns The seats held, or null if the booking is no longer waiting (withdrawn in the meantime).
 */
export const makeOffer = (
    booking_id: number,
    assignment: Assignment[],
    offered_at: Date
): SeatedAt[] | null => db.transaction((): SeatedAt[] | null => {
    const request = db.prepare<[number], { slot_date: string; slot_start_time: string }>(
        "SELECT slot_date, slot_start_time FROM is_waiting_for WHERE booking_id = ?"
    ).get(booking_id);
    if (!request) return null;

    db.prepare("UPDATE booking SET status = 'offered', offered_at = ? WHERE id = ?")
        .run(toTimestamp(offered_at), booking_id);
    db.prepare("DELETE FROM is_waiting_for WHERE booking_id = ?").run(booking_id);
    return insertSeatings(booking_id, request.slot_date, request.slot_start_time, assignment);
})();

/**
 * Confirms a pending offer: the held seats become a normal booking.
 * @param booking_id The id of the offered booking.
 * @returns true if the booking had a pending offer, false otherwise.
 */
export const confirmOffer = (booking_id: number): boolean =>
    db.prepare("UPDATE booking SET status = 'confirmed', offered_at = NULL WHERE id = ? AND status = 'offered'")
        .run(booking_id).changes > 0;

/**
 * Retrieves every waiting request and pending offer with its slot,
 * so the caller can remove the expired offers and those of started slots.
 * @returns The unconfirmed bookings ordered by slot (empty if none).
 */
export const getUnconfirmedBookings = (): UnconfirmedBooking[] =>
    db.prepare<[], UnconfirmedBooking>(`
        SELECT b.id AS booking_id, b.status, w.slot_date, w.slot_start_time, b.offered_at
        FROM booking b JOIN is_waiting_for w ON w.booking_id = b.id
        WHERE b.status = 'waiting'
        UNION
        SELECT b.id, b.status, sa.slot_date, sa.slot_start_time, b.offered_at
        FROM booking b JOIN seated_at sa ON sa.booking_id = b.id
        WHERE b.status = 'offered'
        ORDER BY slot_date, slot_start_time`).all();
