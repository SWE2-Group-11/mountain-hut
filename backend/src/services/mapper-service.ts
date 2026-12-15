import { ErrorDTO } from '../models/dto/error-dto';
import { AccountResponseDTO } from '../models/dto/account-dto';
import { AvailableTableDTO, GetAvailabilityResponseDTO, SlotConfigurationDTO, SlotDTO, SlotTableDTO, SlotOccupancyDTO } from '../models/dto/slot-dto';
import { CreateReservationResponseDTO, RequirementDTO, SeatingDTO } from '../models/dto/reservation-dto';
import type { Hike } from '../models/entities/hike';
import type { PopularHike } from '../models/entities/popular_hike';
import { SlotAvailability, SlotConfiguration, SlotOccupancy } from '../dao/slot-dao';
import { Account } from '../models/entities/account';
import { Booking } from '../models/entities/booking';
import { DietaryRequirement } from '../models/entities/dietary_requirement';
import { SeatedAt } from '../models/entities/seated_at';
import { AppError } from '../models/errors/app-error';
import type { Assignment } from '../domain/booking-rules';
import type { Reservation } from '../dao/booking-dao';
import { minutesToTime, timeToMinutes } from './date-service';
import type { HikeAlertRow } from '../dao/hike-alert-dao';
import type { RequirementInput } from '../dao/dietary-requirement-dao';
import type {
    HikeAlertResponseDTO,
    HikeResponseDTO,
    ActiveHikeResponseDTO,
    EmergencyDetailsResponseDTO,
    PartyMemberRequestDTO,
    PartyMemberResponseDTO,
    PopularHikeResponseDTO,
    RegisteredHikeResponseDTO,
    RegisterHikeResponseDTO
} from '../models/dto/hike-dto';
import type { ActiveHike } from '../models/entities/active_hike';
import type { HikePartyMember } from '../models/entities/hike_party_member';
import type { UpdateHikePartyMemberInput } from '../dao/hike-dao';
import { getHikeStatus, minutesOverdue } from '../domain/hike-rules';

/**
 * Maps an operational AppError or a generic internal error into an ErrorDTO instance.
 */
export const appErrorToDTO = (error: unknown): ErrorDTO => {
    let errorDTO: ErrorDTO;

    if (error instanceof AppError) {
        errorDTO = new ErrorDTO(
            error.statusCode,
            error.name,
            error.message
        );
    } else {
        // Fallback for unhandled internal server errors (500)
        errorDTO = new ErrorDTO(
            500,
            "InternalServerError",
            "An unexpected error occurred"
        );
    }

    return errorDTO;
};

/**
 * Maps an Account entity into a client-ready AccountResponseDTO instance (no password data).
 */
export const accountEntityToResponseDTO = (account: Account): AccountResponseDTO => {
    return new AccountResponseDTO(account.id, account.email, account.role, account.must_change_password);
};

/**
 * Maps a slot with its availability into a client-ready SlotDTO instance.
 */
export const slotAvailabilityToSlotDTO = ({ slot, total_seats, available_seats }: SlotAvailability): SlotDTO => {
    return new SlotDTO(slot.date, slot.start_time, slot.duration, total_seats, available_seats, slot.menu);
};

/**
 * Maps a slot with its tables into a client-ready SlotConfigurationDTO instance.
 */
export const slotConfigurationToDTO = ({ slot, tables }: SlotConfiguration): SlotConfigurationDTO => {
    const tableDTOs = tables.map((t) => new SlotTableDTO(t.table_number, t.seats));
    const totalSeats = tables.reduce((sum, t) => sum + t.seats, 0);
    const endTime = minutesToTime(timeToMinutes(slot.start_time) + slot.duration);
    return new SlotConfigurationDTO(slot.date, slot.start_time, endTime, tableDTOs, totalSeats);
};

/**
 * Maps a newly created Booking, its seatings and its dietary requirements into a client-ready CreateReservationResponseDTO instance.
 */
export const bookingDataToCreateReservationResponseDTO = (
    booking: Booking,
    seatings: SeatedAt[],
    requirements: DietaryRequirement[],
    date: string,
    start_time: string
): CreateReservationResponseDTO => {
    const partySize = seatings.reduce((sum, s) => sum + s.assigned_seats, 0);
    const seatingDTOs = seatings.map((s) => new SeatingDTO(s.table_number, s.assigned_seats));
    const requirementDTOs = requirements.map((r) => new RequirementDTO(r.allergy_flag, r.description));
    return new CreateReservationResponseDTO(booking.id, date, start_time, partySize, seatingDTOs, requirementDTOs);
};

/**
 * Converts a proposed assignment into the public availability response.
 */
export const assignmentsToAvailabilityResponseDTO = (
    assignments: Assignment[] | null,
    menu: string | null
): GetAvailabilityResponseDTO => {
    const available = (assignments ?? []).map(
        (assignment) => new AvailableTableDTO(
            assignment.table_number,
            assignment.assigned_seats
        )
    );

    return new GetAvailabilityResponseDTO(available, menu);
};

/**
 * Maps a complete reservation returned by the DAO to its response DTO.
 * A waiting reservation has no seatings: its party size comes from the waiting list request.
 */
export const reservationToResponseDTO = (
    reservation: Reservation
): CreateReservationResponseDTO =>
    new CreateReservationResponseDTO(
        reservation.booking.id,
        reservation.date,
        reservation.start_time,
        reservation.party_size,
        (reservation.status === "waiting" ? [] : reservation.seatings)
            .map((s) => new SeatingDTO(s.table_number, s.assigned_seats)),
        reservation.dietary_requirements.map((r) => new RequirementDTO(r.allergy_flag, r.description)),
    );

/**
 * Maps the dietary requirements of a request to the shape the DAO persists.
 * @param requirements The requirements of the request.
 * @returns The requirements to save, in the same order.
 */
export const requirementDTOsToInputs = (requirements: RequirementDTO[] = []): RequirementInput[] =>
    requirements.map((r) => ({ allergy_flag: r.hasAllergies, description: r.details }));

/**
 * Maps a Hike entity to a RegisterHikeResponseDTO.
 * @param hike The Hike entity to map.
 * @returns The corresponding RegisterHikeResponseDTO.
 */
export const hikeToResponseDTO = (hike: Hike): RegisterHikeResponseDTO => ({
    id: hike.id,
    destination: hike.destination,
    route: hike.route,
    passagePoints: hike.passage_points,
    plannedDepartureAt: hike.planned_departure_at,
    expectedReturnAt: hike.expected_return_at,
    completedAt: hike.completed_at,
});

/**
 * Maps a HikePartyMember entity to a PartyMemberResponseDTO.
 * @param member The HikePartyMember entity to map.
 * @returns The corresponding PartyMemberResponseDTO.
 */
export const partyMemberToResponseDTO = (member: HikePartyMember): PartyMemberResponseDTO => ({
    id: member.id,
    fullName: member.full_name,
    mobileNumber: member.mobile_number,
});

/**
 * Maps a Hike entity to a RegisteredHikeResponseDTO, with its party.
 * @param hike The Hike entity to map.
 * @returns The corresponding RegisteredHikeResponseDTO, with the party members in insertion order.
 */
export const hikeWithPartyToResponseDTO = (hike: Hike): RegisteredHikeResponseDTO => ({
    ...hikeToResponseDTO(hike),
    partySize: hike.party_size,
    partyMembers: hike.party_members.map(partyMemberToResponseDTO),
});

/**
 * Maps the details of a party member in a request to the shape the DAO persists.
 * @param member The party member of the request.
 * @returns The member to save, with a null phone number if omitted.
 */
export const partyMemberDTOToInput = (member: PartyMemberRequestDTO): UpdateHikePartyMemberInput => ({
    full_name: member.fullName,
    mobile_number: member.mobileNumber ?? null,
});

/**
 * Maps the party members of a request to the shape the DAO persists.
 * @param members The party members of the request.
 * @returns The members to save, in the same order.
 */
export const partyMemberDTOsToInputs = (members: PartyMemberRequestDTO[]): UpdateHikePartyMemberInput[] =>
    members.map(partyMemberDTOToInput);

/**
 * Maps a PopularHike entity to a PopularHikeResponseDTO.
 * @param hike The PopularHike entity to map.
 * @returns The corresponding PopularHikeResponseDTO.
 */
export const popularHikeToResponseDTO = (hike: PopularHike): PopularHikeResponseDTO => ({
    id: hike.id,
    destination: hike.destination,
    route: hike.route,
    passagePoints: hike.passage_points,
});
/**
 * Maps a slot's occupancy data to a client-ready SlotOccupancyDTO instance.
 * @param occupancy The occupancy of a slot with its total, available and booked seats.
 * @returns The mapped SlotOccupancyDTO instance.
 */
export const slotOccupancyToDTO = (occupancy: SlotOccupancy): SlotOccupancyDTO => ({
    ...slotAvailabilityToSlotDTO(occupancy),
    bookedSeats: occupancy.booked_seats
});

/**
 * Maps an ActiveHike entity to an ActiveHikeResponseDTO.
 * @param hike The ActiveHike entity to map.
 * @returns The corresponding ActiveHikeResponseDTO, with the hiker's contacts grouped in `hiker`.
 */
export const activeHikeToResponseDTO = (hike: ActiveHike): ActiveHikeResponseDTO => ({
    id: hike.id,
    hiker: {
        id: hike.hiker_id,
        fullname: hike.hiker_name,
        mobileNumber: hike.hiker_mobile_number,
        emergencyContact: hike.hiker_emergency_contact,
    },
    destination: hike.destination,
    route: hike.route,
    passagePoints: hike.passage_points,
    plannedDepartureAt: hike.planned_departure_at,
    expectedReturnAt: hike.expected_return_at,
    overdue: hike.overdue,
});

/**
 * Maps a missing ActiveHike entity to an EmergencyDetailsResponseDTO.
 * @param hike The ActiveHike entity to map.
 * @param now The current time, to compute how late the hike is.
 * @returns The corresponding EmergencyDetailsResponseDTO: the fields of ActiveHikeResponseDTO,
 * the hiker's email and notes, how late the hike is, and its party.
 */
export const activeHikeToEmergencyDTO = (hike: ActiveHike, now: Date): EmergencyDetailsResponseDTO => {
    const base = activeHikeToResponseDTO(hike);
    return {
        ...base,
        hiker: { ...base.hiker, email: hike.hiker_email, notes: hike.hiker_notes },
        overdueMinutes: minutesOverdue(hike.expected_return_at, now),
        partySize: hike.party_size,
        partyMembers: hike.party_members.map(partyMemberToResponseDTO),
    };
};

/** Maps a saved alert to the payload displayed by the staff application. */
export const hikeAlertToResponseDTO = (alert: HikeAlertRow): HikeAlertResponseDTO => ({
    id: alert.id,
    hikeId: alert.hike_id,
    hikerName: alert.hiker_name,
    destination: alert.destination,
    expectedReturnAt: alert.expected_return_at,
    kind: alert.kind,
    overdueHours: alert.overdue_hours,
    createdAt: alert.created_at,
});

/**
 * Maps a Hike entity to a HikeResponseDTO, with its party and its state at the given time.
 * @param hike The Hike entity to map.
 * @param now The time the state is computed at.
 * @returns The corresponding HikeResponseDTO.
 */
export const hikeWithStatusToResponseDTO = (hike: Hike, now: Date): HikeResponseDTO => ({
    ...hikeWithPartyToResponseDTO(hike),
    status: getHikeStatus(hike, now),
});