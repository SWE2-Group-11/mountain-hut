import { getSlot } from "../dao/slot-dao";
import {
    deleteSeatings,
    getActiveBookingsByHiker,
    getBooking,
    getBookingAvailability,
    insertSeatings,
    saveBooking,
    hasBookingInSlot, 
    deleteBooking,
    getTablesAvailability,
} from "../dao/booking-dao";
import { replaceRequirements } from "../dao/dietary-requirement-dao";
import { inTransaction } from "../database/database";
import { NotFoundError } from "../models/errors/notfound-error";
import { BadRequestError } from "../models/errors/badrequest-error";
import { ConflictError } from "../models/errors/conflict-error";
import { ForbiddenError } from "../models/errors/forbidden-error";
import {
    bookingDataToCreateReservationResponseDTO,
    requirementDTOsToInputs,
    reservationToResponseDTO,
} from "../services/mapper-service";
import { isBookingOpen, isChangeOpen, assignSeats, type Assignment } from "../domain/booking-rules";
import { BOOKING_CUTOFF_HOURS, HUT_TIMEZONE, CHANGE_BOOKING_CUTOFF_HOURS } from "../config/config";
import { notifyBookingCreated } from "../notifications/booking-confirmation";
import { notifyInitialPassword } from "../notifications/initial-password";
import { generateInitialPassword } from "../services/password-service";
import { DateTime } from "luxon";
import type {
    CreateReservationRequestDTO,
    ReservationWithMenuResponseDTO,
    UpdateReservationRequestDTO,
    UpdateReservationResponseDTO,
    CreateStaffReservationRequestDTO,
    CreateStaffReservationResponseDTO,
    SearchStaffHikersRequestDTO,
    StaffHikerDTO,
    StaffReservationResponseDTO,
    UpdateStaffReservationRequestDTO,
    ActiveReservationResponseDTO,
    JoinWaitingListResponseDTO
} from "../models/dto/reservation-dto";
import {
    searchHikersFilter,
    getHikerById,
} from "../dao/hiker-dao";
import { createHikerAccount } from "../dao/account-dao";
import type { TemporaryHikerInput } from "../dao/booking-dao";
import { notifyBookingChanged } from "../notifications/booking-change";
import {
    getBookingCancellation,
    notifyBookingCancelled,
} from "../notifications/booking-cancellation";
import { saveWaitingRequest } from "../dao/waiting-list-dao";
import { getWaitingListOfferDeadline } from "../domain/waiting-list-rules";
import { slotStart, toTimestamp } from "../services/date-service";
import { offerWaitingListSeats } from "../services/waiting-list-service";
import { notifyWaitingListOffers } from "../notifications/waiting-list-offer";

/**
 * Creates a reservation for the authenticated hiker, seating the party
 * on as few tables as possible.
 * @param hiker_id The ID of the authenticated hiker.
 * @param request The request payload containing date, slot, party size and the
 *        optional dietary requirements of the party.
 * @returns The created booking with the tables assigned and the declared requirements.
 * Sends the booking confirmation email in the background once the booking is saved.
 * @throws BadRequestError if the slot does not exist or starts in less than
 *         BOOKING_CUTOFF_HOURS hours.
 * @throws ConflictError if the requested capacity is no longer available.
 */
export const createReservation = (
    hiker_id: number,
    request: CreateReservationRequestDTO
): ReservationWithMenuResponseDTO => {
    const slot = getSlot(request.date, request.slot);
    if (!slot) {
        throw new BadRequestError("The selected date and time are not available");
    }
    if (!isBookingOpen(slot)) {
        throw new BadRequestError(
            `Reservations are allowed up to ${BOOKING_CUTOFF_HOURS} hours before the slot starts`
        );
    }
    if (hasBookingInSlot(hiker_id, slot.date, slot.start_time)) {
    throw new ConflictError(
        "You already have a booking for this date and time"
        ); 
    }
  
    const requirements = requirementDTOsToInputs(request.requirements);

    const result = saveBooking(hiker_id, slot.date, slot.start_time, request.partySize, requirements);
    if (!result) {
        throw new ConflictError("The requested capacity is no longer available");
    }

    void notifyBookingCreated(result.booking.id);

    const reservation = bookingDataToCreateReservationResponseDTO(
        result.booking,
        result.seatings,
        result.dietary_requirements,
        slot.date,
        slot.start_time,
    );
    return {...reservation, menu: slot.menu};
};

/**
 * Retrieves the authenticated hiker's active reservations.
 * @returns A list of the hiker's active reservations.
 */
export const getReservations = (
    hiker_id: number
): ActiveReservationResponseDTO[] => {
    const now = DateTime.now().setZone(HUT_TIMEZONE).toFormat("yyyy-MM-dd HH:mm");

    return getActiveBookingsByHiker(hiker_id, now).map((reservation) => {
        const response = {
            ...reservationToResponseDTO(reservation),
            menu: getSlot(reservation.date, reservation.start_time)?.menu ?? null,
        };

        if (reservation.status === "offered") {
            const deadline = getWaitingListOfferDeadline(
                reservation.date,
                reservation.start_time,
                reservation.offered_at,
            );

            return {
                ...response,
                status: reservation.status,
                offerExpiresAt: toTimestamp(new Date(deadline)),
            };
        }

        if (reservation.status === "waiting") {
            return { ...response, status: reservation.status };
        }

        return response;
    });
};

/**
 * Retrieves the active reservations of a registered hiker, for the staff.
 * @throws NotFoundError if the hiker does not exist.
 */
export const getStaffReservations = (
    hiker_id: number
): ActiveReservationResponseDTO[] => {
    if (!getHikerById(hiker_id)) {
        throw new NotFoundError("Hiker not found");
    }
    return getReservations(hiker_id);
};

/**
 * Retrieves any reservation, also of a temporary hiker, for the staff.
 * @throws NotFoundError if the reservation does not exist.
 */
export const getStaffReservation = (reservation_id: number): StaffReservationResponseDTO => {
    const reservation = getBooking(reservation_id);
    if (!reservation) {
        throw new NotFoundError("Reservation not found");
    }
    return {
        ...reservationToResponseDTO(reservation),
        menu: getSlot(reservation.date, reservation.start_time)?.menu ?? null,
        hikerId: reservation.booking.hiker_id,
    };
};
/** The route validates the query and authorizes employee/warden first.
 * @returns The matching hikers; a temporary hiker is returned with its booking ID while the booking is active.
 */
export const searchStaffHikers = (
    request: SearchStaffHikersRequestDTO
): StaffHikerDTO[] => {
    const now = DateTime.now().setZone(HUT_TIMEZONE).toFormat("yyyy-MM-dd HH:mm");

    return searchHikersFilter(request, now).map((hiker) => ({
        id: hiker.id,
        bookingId: hiker.booking_id,
        fullname: hiker.full_name,
        mobile_number: hiker.mobile_number,
        email: hiker.email,
        hasAccount: hiker.id !== null,
    }));
};

/**
 * Creates a reservation for an existing, temporary or newly registered hiker.
 * Account creation and booking use the same database transaction.
 * @returns The created booking with the tables assigned and the declared requirements.
 * If a new account is created, the initial password is returned to be delivered to the hiker.
 * @throws NotFoundError if the requested slot does not exist or the hiker ID does not exist.
 * @throws BadRequestError if the change is attempted after the slot has started.
 * @throws ConflictError if the hiker already has a booking in the requested slot, if the requested capacity is no longer available, or if an account with the provided email already exists.
 */
export const createStaffReservation = (
    request: CreateStaffReservationRequestDTO
): CreateStaffReservationResponseDTO => {
    const response = inTransaction(() => {
        const slot = getSlot(request.date, request.slot);
        if (!slot) {
            throw new NotFoundError("The requested slot does not exist");
        }

        // Staff can book until the slot starts, without the hiker's cutoff.
        if (Date.now() > slotStart(slot.date, slot.start_time).toMillis()) {
            throw new BadRequestError("Staff reservations cannot be made after the slot has started");
        }

        const customer = request.hiker;
        let hiker: number | TemporaryHikerInput;
        let initialPassword: string | undefined;

        switch (customer.mode) {
            case "existing": {
                const profile = getHikerById(customer.hikerId);
                if (!profile || profile.id === null) {
                    throw new NotFoundError("Hiker not found");
                }

                hiker = profile.id;
                break;
            }

            case "temporary": {
                hiker = {
                    full_name: customer.fullname,
                    mobile_number: customer.mobile_number ?? null,
                };
                break;
            }

            case "registered": {
                initialPassword = generateInitialPassword();

                const account = createHikerAccount({
                    full_name: customer.fullname,
                    mobile_number: customer.mobile_number,
                    email: customer.email,
                    password: initialPassword,
                    notes: customer.notes ?? null,
                    emergency_contact: customer.emergency_contact ?? null,
                    must_change_password: true,
                });

                if (!account) {
                    throw new ConflictError("An account with this email already exists");
                }

                hiker = account.id;
                break;
            }
        }

        // Temporary hikers have no account id.
        if (typeof hiker === "number" && hasBookingInSlot(hiker, slot.date, slot.start_time)) {
            throw new ConflictError("The hiker already has a booking for this slot");
        }

        const requirements = requirementDTOsToInputs(request.requirements);

        const result = saveBooking(
            hiker,
            slot.date,
            slot.start_time,
            request.partySize,
            requirements
        );

        if (!result) {
            // Throwing also rolls back a newly created account.
            throw new ConflictError( "The requested capacity is no longer available");
        }

        return {
            ...bookingDataToCreateReservationResponseDTO(
                result.booking,
                result.seatings,
                result.dietary_requirements,
                slot.date,
                slot.start_time
            ),
            hikerId: result.booking.hiker_id,
            ...(initialPassword === undefined ? {} : { initialPassword }),
        };
    });

    // Only after commit: a rolled-back account must never receive credentials
    if (response.initialPassword !== undefined && request.hiker.mode === "registered") {
        void notifyInitialPassword({ email: request.hiker.email, full_name: request.hiker.fullname }, response.initialPassword);
    }

    return response;
};

/**
 * Updates a reservation belonging to the authenticated hiker.
 * The route must validate the request and reservation identifier.
 * @param hiker_id The ID of the authenticated hiker.
 * @param reservation_id The ID of the reservation to update.
 * @param request The request payload containing the new date, slot, party size and/or dietary requirements.
 * @returns The updated booking with the tables assigned and the declared requirements.
 * @throws NotFoundError if the reservation does not exist or the requested slot does not exist.
 * @throws ForbiddenError if the reservation belongs to another hiker.
 * @throws BadRequestError if the change is attempted after the change deadline or if the requested slot starts in less than BOOKING_CUTOFF_HOURS hours.
 * @throws ConflictError if the reservation is not confirmed (waiting list request or pending offer),
 * if the hiker already has a booking in the requested slot or if the requested capacity is no longer available.
 */
export const updateReservation = (
    hiker_id: number,
    reservation_id: number,
    request: UpdateReservationRequestDTO
): UpdateReservationResponseDTO => {
    const { response, offers } = inTransaction(() => {
        const reservation = getBooking(reservation_id);
        if (!reservation) {
            throw new NotFoundError("Reservation not found");
        }
        if (reservation.booking.hiker_id !== hiker_id) {
            throw new ForbiddenError("The reservation belongs to another user");
        }
        // Waiting requests have no seats and offers hold seats for the waiting list: only confirmed bookings can be changed
        if (reservation.status !== "confirmed") {
            throw new ConflictError("Only confirmed reservations can be changed");
        }
        if (!isChangeOpen(reservation.date, reservation.start_time)) {
            throw new BadRequestError(
                `Reservations can only be changed up to ${CHANGE_BOOKING_CUTOFF_HOURS} hours before the original slot starts`
            );
        }

        const date = request.date ?? reservation.date;
        const start_time = request.slot ?? reservation.start_time;
        const party_size = request.partySize ?? reservation.party_size;

        const slot = getSlot(date, start_time);
        if (!slot) {
            throw new NotFoundError("The requested slot does not exist");
        }
        if (!isBookingOpen(slot)) {
            throw new BadRequestError(
                `The requested slot must start at least ${BOOKING_CUTOFF_HOURS} hours from now`
            );
        }

        const slotChanged = date !== reservation.date || start_time !== reservation.start_time;

        // All the seatings of a booking are in one slot, so in a different slot
        // any booking found belongs to another reservation.
        if (slotChanged && hasBookingInSlot(hiker_id, date, start_time)) {
            throw new ConflictError("You already have a reservation in the requested slot");
        }

        // MH-06 clarification: a new slot or party size is treated as a new booking.
        // The seats are released first, or they would count as taken; if the tables cannot
        // be assigned again, the throw rolls back the release and the booking stays as it was.
        let seatings = reservation.seatings;
        if (slotChanged || party_size !== reservation.party_size) {
            deleteSeatings(reservation_id);
            const assignment = getBookingAvailability(date, start_time, party_size);
            if (!assignment || assignment.length === 0) {
                throw new ConflictError("The requested capacity is no longer available");
            }
            seatings = insertSeatings(reservation_id, date, start_time, assignment);
        }

        const dietary_requirements = request.requirements === undefined
            ? reservation.dietary_requirements
            : replaceRequirements(reservation_id, requirementDTOsToInputs(request.requirements));

        const updatedReservation = reservationToResponseDTO({
            ...reservation,
            date,
            start_time,
            party_size,
            seatings,
            dietary_requirements,
        });
        
        const offers = slotChanged || party_size < reservation.party_size? offerWaitingListSeats(reservation.date, reservation.start_time) : [];

        return { response: { ...updatedReservation, menu: slot.menu }, offers };
    });

    void notifyBookingChanged(reservation_id);
    void notifyWaitingListOffers(offers);
    return response;
};

/** Resolves the new assignment after releasing the seats held by the reservation.
 * @param date The date of the requested slot.
 * @param start_time The start time of the requested slot.
 * @param party_size The new party size.
 * @param requested The requested assignment, if any.
 * @returns The assignment to be used for the reservation.
 * @throws BadRequestError if the requested assignment does not match the party size, contains tables not in the slot or uses more tables than necessary.
 * @throws ConflictError if the requested assignment cannot be satisfied with the available seats.
 */
const resolveStaffAssignment = (
    date: string,
    start_time: string,
    party_size: number,
    requested?: Assignment[]
): Assignment[] => {
    const tables = getTablesAvailability(date, start_time);
    const automatic = assignSeats(tables, party_size);

    if (!automatic) {
        throw new ConflictError("The requested capacity is no longer available");
    }
    if (!requested) return automatic;

    const total = requested.reduce((sum, seating) => sum + seating.assigned_seats, 0);
    if (total !== party_size) {
        throw new BadRequestError("The assigned seats must match the party size");
    }

    const freeSeatsByTable = new Map(
        tables.map((table) => [table.table_number, table.free_seats])
    );

    for (const seating of requested) {
        const freeSeats = freeSeatsByTable.get(seating.table_number);

        if (freeSeats === undefined) {
            throw new BadRequestError("An assigned table does not belong to the requested slot");
        }
        if (seating.assigned_seats > freeSeats) {
            throw new ConflictError("An assigned table does not have enough free seats");
        }
    }

    if (requested.length > automatic.length) {
        throw new BadRequestError("The party must use as few tables as possible");
    }

    return requested;
};

/**
 * Updates a reservation on behalf of staff before the original slot starts.
 * The route must check staff permissions and validate the request.
 * @param reservation_id The ID of the reservation to update.
 * @param request The request payload containing the new date, slot, party size, dietary requirements and/or seatings.
 * @returns The updated booking with the tables assigned and the declared requirements.
 * @throws NotFoundError if the reservation does not exist or the requested slot does not exist.
 * @throws BadRequestError if either slot has already started or the requested seating assignment is invalid.
 * @throws ConflictError if the reservation is not confirmed (waiting list request or pending offer),
 * if the hiker already has a booking in the requested slot or if the requested capacity is no longer available.
 */
export const updateStaffReservation = (
    reservation_id: number,
    request: UpdateStaffReservationRequestDTO
): UpdateReservationResponseDTO => {
    const { response, hikerId, offers } = inTransaction(() => {
        const reservation = getBooking(reservation_id);

        if (!reservation) {
            throw new NotFoundError("Reservation not found");
        }
        // Waiting requests have no seats and offers hold seats for the waiting list: only confirmed bookings can be changed
        if (reservation.status !== "confirmed") {
            throw new ConflictError("Only confirmed reservations can be changed");
        }

        const now = Date.now();

        if (now >= slotStart(reservation.date, reservation.start_time).toMillis()) {
            throw new BadRequestError("The original slot has already started");
        }

        const date = request.date ?? reservation.date;
        const start_time = request.slot ?? reservation.start_time;
        const party_size = request.partySize ?? reservation.party_size;
        const slotChanged = date !== reservation.date || start_time !== reservation.start_time;
        const hikerId = reservation.booking.hiker_id;

        const slot = getSlot(date, start_time);
        
        if (!slot) {
            throw new NotFoundError("The requested slot does not exist");
        }
        if (now >= slotStart(date, start_time).toMillis()) {
            throw new BadRequestError("The requested slot has already started");
        }
        if (slotChanged && hikerId !== null && hasBookingInSlot(hikerId, date, start_time)) {
            throw new ConflictError("The hiker already has a reservation in the requested slot");
        }

        let seatings = reservation.seatings;
        if (request.seatings !== undefined || slotChanged || party_size !== reservation.party_size) {
            deleteSeatings(reservation_id);
            const assignment = resolveStaffAssignment(
                date, start_time, party_size, request.seatings
            );
            seatings = insertSeatings(reservation_id, date, start_time, assignment);
        }

        const dietary_requirements = request.requirements === undefined
            ? reservation.dietary_requirements
            : replaceRequirements(reservation_id, requirementDTOsToInputs(request.requirements));

        const updated = reservationToResponseDTO({
            ...reservation,
            date,
            start_time,
            party_size,
            seatings,
            dietary_requirements,
        });

        const offers = slotChanged || party_size < reservation.party_size? offerWaitingListSeats(reservation.date, reservation.start_time) : [];

        return { response: { ...updated, menu: slot.menu }, hikerId, offers };
    });

    if (hikerId !== null) {
        void notifyBookingChanged(reservation_id);
    }
    void notifyWaitingListOffers(offers);

    return response;
};

/**
 * Cancels a reservation for the authenticated hiker.
 * @param hiker_id The ID of the authenticated hiker.
 * @param reservation_id The ID of the reservation to cancel.
 * @throws NotFoundError if the reservation does not exist.
 * @throws ForbiddenError if the reservation does not belong to the authenticated hiker.
 * @throws ConflictError if the reservation could not be cancelled.
 */
export const cancelReservation = (hiker_id: number, reservation_id: number): void => {
    const offers = inTransaction(() => {
        const reservation = getBooking(reservation_id);
        if (!reservation) {
            throw new NotFoundError("The reservation does not exist");
        }
        if (reservation.booking.hiker_id !== hiker_id) {
            throw new ForbiddenError(
                "This reservation does not belong to the authenticated hiker"
            );
        }
        if (!deleteBooking(reservation_id)) {
            throw new ConflictError("The reservation could not be cancelled");
        }

        return reservation.status === "waiting" ? [] : offerWaitingListSeats(reservation.date, reservation.start_time);
    });

    void notifyWaitingListOffers(offers);
};

/**
 * Cancels a reservation by ID. The route must authorize the warden.
 * @param reservation_id The ID of the reservation to cancel.
 * @throws NotFoundError if the reservation does not exist.
 */
export const cancelReservationByWarden = (reservation_id: number): void => {
    const { cancellation, offers } = inTransaction(() => {
        const reservation = getBooking(reservation_id);
        const email = reservation?.status === "confirmed"
            ? getBookingCancellation(reservation_id)
            : null;

        if (!deleteBooking(reservation_id)) {
            throw new NotFoundError("The reservation does not exist");
        }

        const offers = reservation && reservation.status !== "waiting" ? offerWaitingListSeats(reservation.date, reservation.start_time) : [];

        return { cancellation: email, offers };
    });

    if (cancellation) {
        void notifyBookingCancelled(cancellation);
    }
    void notifyWaitingListOffers(offers);
};

/**
 * Joins the waiting list when the selected slot has insufficient free seats for the party.
 * @param hiker_id The ID of the authenticated hiker.
 * @param request The request payload containing date, slot, party size and the optional dietary requirements of the party.
 * @throws BadRequestError if the slot does not exist, has already started, or cannot hold the party.
 * @throws ConflictError if the hiker already has a booking in that slot or if the requested capacity is available.
 * @returns The created waiting list request with the declared requirements and the status "waiting".
 */
export const joinWaitingList = (
    hiker_id: number,
    request: CreateReservationRequestDTO
): JoinWaitingListResponseDTO => inTransaction(() => {
    const slot = getSlot(request.date, request.slot);
    if (!slot) {
        throw new BadRequestError("The selected date and time are not available");
    }
    if (Date.now() >= slotStart(slot.date, slot.start_time).toMillis()) {
        throw new BadRequestError("The selected slot has already started");
    }
    if (hasBookingInSlot(hiker_id, slot.date, slot.start_time)) {
        throw new ConflictError("You already have a booking for this date and time");
    }
    const tables = getTablesAvailability(slot.date, slot.start_time);
    const capacity = tables.reduce((sum, table) => sum + table.seats, 0);

    if (request.partySize > capacity) {
        throw new BadRequestError("The party is larger than the capacity of the selected slot");
    }

    if (assignSeats(tables, request.partySize)) {
        throw new ConflictError("The selected slot still has enough seats for your party");
    }

    const reservation = saveWaitingRequest(hiker_id, slot.date, slot.start_time, request.partySize, requirementDTOsToInputs(request.requirements));
    return {
        ...reservationToResponseDTO(reservation),
        menu: slot.menu,
        status: reservation.status,
    };
});