import {
    addHikePartyMember,
    completeHike,
    getActiveHikes,
    getHikeById,
    getHikesByHiker,
    getPopularHikes,
    saveHike,
    updateHikePartyMember,
    removeHikePartyMember
} from '../dao/hike-dao';
import { getHikeAlerts } from '../dao/hike-alert-dao';
import { inTransaction } from '../database/database';
import {
    canChangeParty,
    getHikeStatus,
    intervalsOverlap,
    isInProgress,
    occupiedInterval,
    partyFitsSize
} from '../domain/hike-rules';
import type {
    ActiveHikeResponseDTO,
    CompleteHikeRequestDTO,
    CompleteHikeResponseDTO,
    EmergencyDetailsResponseDTO,
    GetPopularHikesRequestDTO,
    HikeAlertResponseDTO,
    HikeResponseDTO,
    PopularHikeResponseDTO,
    RegisteredHikeResponseDTO,
    RegisterHikeRequestDTO,
    UpdatePartyMemberRequestDTO
} from '../models/dto/hike-dto';
import { BadRequestError } from '../models/errors/badrequest-error';
import { ConflictError } from '../models/errors/conflict-error';
import { ForbiddenError } from '../models/errors/forbidden-error';
import { NotFoundError } from '../models/errors/notfound-error';
import { toTimestamp } from '../services/date-service';
import {
    activeHikeToEmergencyDTO,
    activeHikeToResponseDTO,
    hikeAlertToResponseDTO,
    hikeToResponseDTO,
    hikeWithPartyToResponseDTO,
    hikeWithStatusToResponseDTO,
    partyMemberDTOToInput,
    partyMemberDTOsToInputs,
    popularHikeToResponseDTO
} from '../services/mapper-service';
import { MISSING_HIKE_DELAY_MS } from "../config/config";

/**
 * Registers a planned hike for the authenticated hiker, optionally with its party.
 * @param hikerId The account ID of the authenticated hiker.
 * @param request The validated itinerary, planned times in UTC, and the optional party size
 * (the hiker included) and known party members (possibly only some of them).
 * @returns The saved hike with its generated ID, a null completion time and its party.
 * @throws BadRequestError if the planned departure is at or before the current time,
 * or if there are more party members than the declared party size allows (party size - 1).
 * @throws ConflictError if the hiker has a hike in progress (departed and not confirmed yet),
 * or if the hike overlaps another hike of the hiker planned for the future (cancelled hikes are ignored).
 */
export const registerHike = (
    hikerId: number,
    request: RegisterHikeRequestDTO
): RegisteredHikeResponseDTO => {
    const now = new Date();
    if (Date.parse(request.plannedDepartureAt) <= now.getTime())
        throw new BadRequestError("Planned departure must be in the future")

    const partySize = request.partySize ?? null;
    if (!partyFitsSize(partySize, request.partyMembers.length))
        throw new BadRequestError("The party has more members than the declared party size");

    const newHike = {
        destination: request.destination,
        route: request.route,
        passage_points: request.passagePoints,
        planned_departure_at: request.plannedDepartureAt,
        expected_return_at: request.expectedReturnAt,
        party_size: partySize,
        party_members: partyMemberDTOsToInputs(request.partyMembers),
    };

    return inTransaction(() => {
        const hikes = getHikesByHiker(hikerId);

        // The real end of a hike in progress is unknown: the hiker must confirm it first
        if (hikes.some((h) => isInProgress(h, now)))
            throw new ConflictError("Confirm the end of the current hike before registering a new one");

        const requested = { start: newHike.planned_departure_at, end: newHike.expected_return_at };
        const overlaps = hikes.some((h) => {
            const interval = occupiedInterval(h);
            return interval !== null && intervalsOverlap(interval, requested);
        });
        if (overlaps)
            throw new ConflictError("The hike overlaps another registered hike");

        return hikeWithPartyToResponseDTO(saveHike(hikerId, newHike));
    });
}

/**
 * Helpers to retrieve a hike of the authenticated hiker that can be modified.
 * @param hikerId The account ID of the authenticated hiker.
 * @param hikeId The hike ID.
 * @throws NotFoundError if the hike does not exist.
 * @throws ForbiddenError if the hike belongs to another hiker.
 * @throws ConflictError if the hike has already started, or is completed or cancelled.
 * @returns The hike of the authenticated hiker that can be modified.
 */
const getEditablePartyHike = (hikerId: number, hikeId: number) => {
    const hike = getHikeById(hikeId);
    if (!hike)
        throw new NotFoundError("The hike does not exist");
    if (hike.hiker_id !== hikerId)
        throw new ForbiddenError("This hike does not belong to the authenticated hiker");
    if (!canChangeParty(hike, new Date()))
        throw new ConflictError("The party can be changed only before the hike starts");

    return hike;
};

/** Removes a known member and returns the hike with its remaining party.
 * @param hikerId The account ID of the authenticated hiker.
 * @param hikeId The hike ID.
 * @param memberId The party member ID.
 * @returns The hike with its updated party.
 * @throws NotFoundError if the hike does not exist, or the member does not belong to it.
 * @throws ForbiddenError if the hike belongs to another hiker.
 * @throws ConflictError if the hike has already started, or is completed or cancelled.
*/
export const removePartyMember = (
    hikerId: number,
    hikeId: number,
    memberId: number,
): RegisteredHikeResponseDTO =>
    inTransaction(() => {
        getEditablePartyHike(hikerId, hikeId);

        if (!removeHikePartyMember(hikeId, memberId))
            throw new NotFoundError("The party member does not exist");

        return hikeWithPartyToResponseDTO(getHikeById(hikeId)!);
    });

/**
 * Replaces the details of a known party member of a hike of the authenticated hiker,
 * allowed only before the hike starts.
 * @param hikerId The account ID of the authenticated hiker.
 * @param hikeId The hike ID.
 * @param memberId The party member ID.
 * @param request The validated new details of the member.
 * @returns The hike with its updated party.
 * @throws NotFoundError if the hike does not exist, or the member does not belong to it.
 * @throws ForbiddenError if the hike belongs to another hiker.
 * @throws ConflictError if the hike has already started, or is completed or cancelled.
 */
export const updatePartyMember = (
    hikerId: number,
    hikeId: number,
    memberId: number,
    request: UpdatePartyMemberRequestDTO,
): RegisteredHikeResponseDTO =>
    inTransaction(() => {
        void getEditablePartyHike(hikerId, hikeId);

        if (!updateHikePartyMember(hikeId, memberId, partyMemberDTOToInput(request)))
            throw new NotFoundError("The party member does not exist");

        return hikeWithPartyToResponseDTO(getHikeById(hikeId)!);
    });

/**
 * Adds the details of another known party member to a hike of the authenticated hiker,
 * allowed only before the hike starts and within the declared party size.
 * @param hikerId The account ID of the authenticated hiker.
 * @param hikeId The hike ID.
 * @param request The validated details of the new member.
 * @returns The hike with its updated party.
 * @throws NotFoundError if the hike does not exist.
 * @throws ForbiddenError if the hike belongs to another hiker.
 * @throws ConflictError if the hike has already started, or is completed or cancelled,
 * or if all the declared party members (party size - 1) already have their details.
 */
export const addPartyMember = (
    hikerId: number,
    hikeId: number,
    request: UpdatePartyMemberRequestDTO,
): RegisteredHikeResponseDTO =>
    inTransaction(() => {
        const hike = getEditablePartyHike(hikerId, hikeId);
        
        if (!partyFitsSize(hike.party_size, hike.party_members.length + 1))
            throw new ConflictError("All the declared party members already have their details");

        addHikePartyMember(hikeId, partyMemberDTOToInput(request));

        return hikeWithPartyToResponseDTO(getHikeById(hikeId)!);
    });

/**
 * Retrieves predefined hikes that can be used to fill in the registration form.
 * @param query The validated query with an optional limit. Omit it to return all hikes.
 * @returns The predefined hikes ordered by destination, with their passage points in route order.
 */
export const listPopularHikes = ({ limit }: GetPopularHikesRequestDTO): PopularHikeResponseDTO[] => getPopularHikes(limit).map(popularHikeToResponseDTO)

/**
 * Retrieves the hikes in progress of all hikers, so the staff can monitor their expected return times.
 * A hike is in progress if it has departed and is not completed yet; overdue hikes are included.
 * @returns The active hikes with their hiker's contacts and passage points in route order,
 * earliest expected return first, so overdue hikes come first (empty if none).
 */
export const listActiveHikes = (): ActiveHikeResponseDTO[] =>
    getActiveHikes(new Date()).map(activeHikeToResponseDTO);

/**
 * Lists overdue and safe-return alerts in alert ID order.
 * @param afterId The last alert ID received by the client. At zero, returns the latest alert per hike.
 */
export const listHikeAlerts = (afterId = 0): HikeAlertResponseDTO[] =>
    getHikeAlerts(afterId).map(hikeAlertToResponseDTO);

/**
 * Retrieves hikes still in progress at least two hours after their expected return.
 * @returns The missing hikes ordered by expected return time (empty if none).
 */
export const listMissingHikes = (): ActiveHikeResponseDTO[] => {
    const now = new Date();
    const expectedReturnCutoff = new Date(now.getTime() - MISSING_HIKE_DELAY_MS);

    return getActiveHikes(now, expectedReturnCutoff).map(activeHikeToResponseDTO);
}

/**
 * Retrieves the route, party and emergency information of the hikes still in progress
 * at least two hours after their expected return, so the warden can pass it to rescue services.
 * Completed and cancelled hikes are never included.
 * @returns The missing hikes with their hiker's contacts and notes, how late they are,
 * their party size and known party members, earliest expected return first (empty if none).
 */
export const listEmergencyDetails = (): EmergencyDetailsResponseDTO[] => {
    const now = new Date();
    const expectedReturnCutoff = new Date(now.getTime() - MISSING_HIKE_DELAY_MS);

    return getActiveHikes(now, expectedReturnCutoff).map((h) => activeHikeToEmergencyDTO(h, now));
};

/**
 * Cancels a planned hike or confirms a safe return for a hike in progress.
 * @param hikerId The account ID of the authenticated hiker.
 * @param hikeId The hike ID.
 * @param action The action chosen by the hiker.
 * @returns The updated hike, with its completion time.
 * @throws NotFoundError if the hike does not exist.
 * @throws ForbiddenError if the hike belongs to another hiker.
 * @throws ConflictError if the action is incompatible with the hike's current state.
 */
export const confirmHikeCompletion = (
    hikerId: number,
    hikeId: number,
    action: CompleteHikeRequestDTO["action"],
): CompleteHikeResponseDTO =>
    inTransaction(() => {
        const hike = getHikeById(hikeId);
        if (!hike)
            throw new NotFoundError("The hike does not exist");
        if (hike.hiker_id !== hikerId)
            throw new ForbiddenError("This hike does not belong to the authenticated hiker");
        if (hike.completed_at !== null)
            throw new ConflictError("The hike is already completed or cancelled");

        const now = new Date();
        const status = getHikeStatus(hike, now);
        const allowed = action === "cancel"
            ? status === "registered"
            : status === "active" || status === "overdue";
        if (!allowed)
            throw new ConflictError("The requested action is no longer valid for this hike");

        if (!completeHike(hikeId, now))
            throw new ConflictError("The hike could not be completed");

        hike.completed_at = toTimestamp(now);
        return hikeToResponseDTO(hike);
    });

/**
 * Retrieves all the hikes registered by the authenticated hiker, with their current state.
 * @param hikerId The account ID of the authenticated hiker.
 * @returns The hikes with their passage points in route order and their state,
 * most recent departure first (empty if none).
 */
export const listOwnHikes = (hikerId: number): HikeResponseDTO[] => {
    const now = new Date();
    return getHikesByHiker(hikerId).map((h) => hikeWithStatusToResponseDTO(h, now));
};
