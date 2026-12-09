import {
    completeHike,
    getActiveHikes,
    getHikeById,
    getHikesByHiker,
    getPopularHikes,
    saveHike
} from '../dao/hike-dao';
import { getHikeAlerts } from '../dao/hike-alert-dao';
import { inTransaction } from '../database/database';
import { getHikeStatus, intervalsOverlap, isInProgress, occupiedInterval } from '../domain/hike-rules';
import type {
    ActiveHikeResponseDTO,
    CompleteHikeRequestDTO,
    CompleteHikeResponseDTO,
    GetPopularHikesRequestDTO,
    HikeAlertResponseDTO,
    HikeResponseDTO,
    PopularHikeResponseDTO,
    RegisterHikeRequestDTO,
    RegisterHikeResponseDTO
} from '../models/dto/hike-dto';
import { BadRequestError } from '../models/errors/badrequest-error';
import { ConflictError } from '../models/errors/conflict-error';
import { ForbiddenError } from '../models/errors/forbidden-error';
import { NotFoundError } from '../models/errors/notfound-error';
import { toTimestamp } from '../services/date-service';
import {
    activeHikeToResponseDTO,
    hikeAlertToResponseDTO,
    hikeToResponseDTO,
    hikeWithStatusToResponseDTO,
    popularHikeToResponseDTO
} from '../services/mapper-service';
import { MISSING_HIKE_DELAY_MS } from "../config/config";

/**
 * Registers a planned hike for the authenticated hiker.
 * @param hikerId The account ID of the authenticated hiker.
 * @param request The validated itinerary and planned times in UTC.
 * @returns The saved hike with its generated ID and a null completion time.
 * @throws BadRequestError if the planned departure is at or before the current time.
 * @throws ConflictError if the hiker has a hike in progress (departed and not confirmed yet),
 * or if the hike overlaps another hike of the hiker planned for the future (cancelled hikes are ignored).
 */
export const registerHike = (
    hikerId: number,
    request: RegisterHikeRequestDTO
): RegisterHikeResponseDTO => {
    const now = new Date();
    if (Date.parse(request.plannedDepartureAt) <= now.getTime())
        throw new BadRequestError("Planned departure must be in the future")

    const newHike = {
        destination: request.destination,
        route: request.route,
        passage_points: request.passagePoints,
        planned_departure_at: request.plannedDepartureAt,
        expected_return_at: request.expectedReturnAt,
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

        return hikeToResponseDTO(saveHike(hikerId, newHike));
    });
}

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
 * Lists saved alerts for hikes still open, in alert ID order.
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
