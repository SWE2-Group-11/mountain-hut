import {z} from "zod";
import type { HikeStatus } from "../../domain/hike-rules";

const UtcDateTimeSchema = z.iso.datetime({ precision: 0});

/**
 * A known member of the party, not the hiker who registers the hike.
 * The phone number is only checked to be non-blank, as for the hiker's own number.
 */
const PartyMemberSchema = z.object({
    fullName: z.string().trim().min(1),
    mobileNumber: z.string().trim().min(1).nullable().optional(),
});

export type PartyMemberRequestDTO = z.infer<typeof PartyMemberSchema>;

export const RegisterHikeRequestSchema = z.object({
    destination: z.string().trim().min(1),
    route: z.string().trim().min(1),
    passagePoints: z.array(z.string().trim().min(1)).default([]),
    plannedDepartureAt: UtcDateTimeSchema,
    expectedReturnAt: UtcDateTimeSchema,
    // Number of people including the hiker; omitted if unknown
    partySize: z.number().int().positive().optional(),
    // Known members only: details may be given for part of the party
    partyMembers: z.array(PartyMemberSchema).default([]),
}).refine(
    ({plannedDepartureAt, expectedReturnAt}) => expectedReturnAt > plannedDepartureAt,
    {path: ["expectedReturnAt"], message: "Expected return time must be after planned departure time"}
);

export type RegisterHikeRequestDTO = z.infer<typeof RegisterHikeRequestSchema>;

export const GetPopularHikesRequestSchema = z.object({
    limit: z.coerce.number().int().positive().optional(),
});

export type GetPopularHikesRequestDTO = z.infer<typeof GetPopularHikesRequestSchema>;

export const GetActiveHikesRequestSchema = z.object({
    missing: z.stringbool({ truthy: ["true"], falsy: ["false"] }).optional(),
});

export type GetActiveHikesRequestDTO = z.infer<typeof GetActiveHikesRequestSchema>;

export const GetHikeAlertsRequestSchema = z.object({
    // coerce is needed because query params are always a string
    afterId: z.coerce.number().int().nonnegative().optional(),
});

export type GetHikeAlertsRequestDTO = z.infer<typeof GetHikeAlertsRequestSchema>;

export type PopularHikeResponseDTO = {
    id: number,
    destination: string,
    route: string,
    passagePoints: string[],
};

export type RegisterHikeResponseDTO = PopularHikeResponseDTO & {
    plannedDepartureAt: string,
    expectedReturnAt: string,
    completedAt: string | null,
};

/** A known member of the party of a hike. */
export type PartyMemberResponseDTO = {
    id: number,
    fullName: string,
    mobileNumber: string | null,
};

/**
 * A hike with its party.
 * Used in POST /hikes and when a party member is updated
 */
export type RegisteredHikeResponseDTO = RegisterHikeResponseDTO & {
    partySize: number | null,   // null if the hiker did not declare it
    partyMembers: PartyMemberResponseDTO[],
};

/**
 * Contacts of the hiker of an active hike, so the staff can reach them
 * (or their emergency contact) if they do not come back in time.
 */
export type ActiveHikeHikerDTO = {
    id: number,
    fullname: string,
    mobileNumber: string,
    emergencyContact: string | null,
};

/**
 * A hike in progress (departed and not completed yet), as seen by the staff.
 * Used in GET /hikes/active
 */
export type ActiveHikeResponseDTO = {
    id: number,
    hiker: ActiveHikeHikerDTO,
    destination: string,
    route: string,
    passagePoints: string[],
    plannedDepartureAt: string,
    expectedReturnAt: string,
    overdue: boolean,   // true if the expected return time has already passed
};

/**
 * The hiker of a missing hike, with all the contacts and notes the warden may pass to rescue services.
 */
export type EmergencyHikerDTO = ActiveHikeHikerDTO & {
    email: string,
    notes: string | null,
};

/**
 * A missing hike (still in progress two hours after its expected return) with its route,
 * party and emergency information, as seen by the warden.
 */
export type EmergencyDetailsResponseDTO = Omit<ActiveHikeResponseDTO, "hiker"> & {
    hiker: EmergencyHikerDTO,
    overdueMinutes: number,                 // whole minutes since expectedReturnAt
    partySize: number | null,               // the hiker included; null if not declared
    partyMembers: PartyMemberResponseDTO[], // the other known members, in insertion order
};

/** An overdue or safe-return alert displayed to staff. */
export type HikeAlertResponseDTO = {
    id: number,
    hikeId: number,
    hikerName: string,
    destination: string,
    expectedReturnAt: string,
    kind: "overdue" | "returned",
    overdueHours: number | null,
    createdAt: string,
};

/**
 * Validation schema for the path parameters identifying a hike.
 * Used in POST /hikes/:hikeId/completion
 */
export const HikeIdParamsSchema = z.object({
    // coerce is needed because url params are always a string
    hikeId: z.coerce.number().int().positive(),
});

export type HikeIdParamsDTO = z.infer<typeof HikeIdParamsSchema>;

export const CompleteHikeRequestSchema = z.object({
    action: z.enum(["cancel", "confirm_return"]),
});

export type CompleteHikeRequestDTO = z.infer<typeof CompleteHikeRequestSchema>;

/**
 * Validation schema for the path parameters identifying a party member of a hike.
 * For the route updating a party member (e.g. PUT /hikes/:hikeId/party-members/:memberId)
 */
export const PartyMemberParamsSchema = z.object({
    // coerce is needed because url params are always a string
    hikeId: z.coerce.number().int().positive(),
    memberId: z.coerce.number().int().positive(),
});

export type PartyMemberParamsDTO = z.infer<typeof PartyMemberParamsSchema>;

// The new details of a party member, replacing the previous ones
export const UpdatePartyMemberRequestSchema = PartyMemberSchema;

export type UpdatePartyMemberRequestDTO = z.infer<typeof UpdatePartyMemberRequestSchema>;

// Same shape as a registered hike: completedAt tells whether it was completed or cancelled
export type CompleteHikeResponseDTO = RegisterHikeResponseDTO;

// A hike of the hiker with its party and its current state, derived from its times
export type HikeResponseDTO = RegisteredHikeResponseDTO & {
    status: HikeStatus,
};
