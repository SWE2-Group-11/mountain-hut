import {z} from "zod";
import type { HikeStatus } from "../../domain/hike-rules";

const UtcDateTimeSchema = z.iso.datetime({ precision: 0});

export const RegisterHikeRequestSchema = z.object({
    destination: z.string().trim().min(1),
    route: z.string().trim().min(1),
    passagePoints: z.array(z.string().trim().min(1)).default([]),
    plannedDepartureAt: UtcDateTimeSchema,
    expectedReturnAt: UtcDateTimeSchema,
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

// Same shape as a registered hike: completedAt tells whether it was completed or cancelled
export type CompleteHikeResponseDTO = RegisterHikeResponseDTO;

// A hike of the hiker with its current state, derived from its times
export type HikeResponseDTO = RegisterHikeResponseDTO & {
    status: HikeStatus,
};
