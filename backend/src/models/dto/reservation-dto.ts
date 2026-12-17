import { z } from "zod";
import { DateSchema, TimeSchema } from "./slot-dto";

/**
 * Data Transfer Object for the seats assigned at a table.
 * Used in POST /reservations
 */
export class SeatingDTO {
    public table_number: number;
    public assigned_seats: number;

    constructor(table_number: number, assigned_seats: number) {
        this.table_number = table_number;
        this.assigned_seats = assigned_seats;
    }
}

/**
 * Data Transfer Object for the dietary requirements of a subset of the party.
 * Used in POST /reservations
 */
export class RequirementDTO {
    public hasAllergies: boolean;
    public details: string;

    constructor(hasAllergies: boolean, details: string) {
        this.hasAllergies = hasAllergies;
        this.details = details;
    }
}

/**
 * Data Transfer Object for Reservation response payloads.
 * Used in POST /reservations
 */
export class CreateReservationResponseDTO {
    public id: number;
    public date: string;         // YYYY-MM-DD
    public slot: string;         // HH:MM
    public partySize: number;
    public seatings: SeatingDTO[];
    public requirements: RequirementDTO[];

    constructor(
        id: number,
        date: string,
        slot: string,
        partySize: number,
        seatings: SeatingDTO[],
        requirements: RequirementDTO[],
    ) {
        this.id = id;
        this.date = date;
        this.slot = slot;
        this.partySize = partySize;
        this.seatings = seatings;
        this.requirements = requirements;
    }
}

/**
 * Validation schema for the dietary requirements of a subset of the party.
 * Both fields are mandatory; the details must have at least one non-space character.
 */
const RequirementSchema = z.object({
    hasAllergies: z.boolean(),
    details: z.string().trim().min(1),
});

/**
 * Validation schema for Reservation request payloads.
 * Used in POST /reservations
 */
export const CreateReservationRequestSchema = z.object({
    date: DateSchema,
    slot: TimeSchema,
    partySize: z.number().int().positive(),
    requirements: z.array(RequirementSchema).optional(),
});

/**
 * Data Transfer Object for Reservation request payloads, inferred from the schema.
 */
export type CreateReservationRequestDTO = z.infer<typeof CreateReservationRequestSchema>;

/**
 * Partial update schema for Reservation request payloads.
 * Used in PATCH /reservations/:id
 */
export const UpdateReservationRequestSchema = CreateReservationRequestSchema.partial().refine(
    (request) => Object.values(request).some((value) => value !== undefined),
    {message: "At least one field must be provided for update."}
);

export type ReservationWithMenuResponseDTO = CreateReservationResponseDTO & {menu: string | null;};

export type UpdateReservationRequestDTO = z.infer<typeof UpdateReservationRequestSchema>;

export type UpdateReservationResponseDTO = ReservationWithMenuResponseDTO;

const StaffSeatingAssignmentSchema = z.object({
    table_number: z.number().int().positive(),
    assigned_seats: z.number().int().positive(),
});

export const UpdateStaffReservationRequestSchema = CreateReservationRequestSchema
    .partial()
    .extend({
        seatings: z.array(StaffSeatingAssignmentSchema).min(1).refine(
            (seatings) => new Set(seatings.map((seating) => seating.table_number)).size === seatings.length,
            { message: "Each table can appear only once." }
        ).optional(),
    })
    .refine(
        (request) => Object.values(request).some((value) => value !== undefined),
        { message: "At least one field must be provided for update." }
    );

export type UpdateStaffReservationRequestDTO = z.infer<typeof UpdateStaffReservationRequestSchema>;

/**
 * Validation schema for the path parameters identifying a reservation.
 * Used in PATCH and DELETE /reservations/:reservationId
 */
export const ReservationIdParamsSchema = z.object({
    // coerce is needed because url params are always a string
    reservationId: z.coerce.number().int().positive(),
});

export type ReservationIdParamsDTO = z.infer<typeof ReservationIdParamsSchema>;
const StaffReservationHikerSchema = z.discriminatedUnion("mode", [
    z.object({
        mode: z.literal("existing"),
        hikerId: z.number().int().positive(),
    }).strict(),

    z.object({
        mode: z.literal("temporary"),
        fullname: z.string().trim().min(1),
        mobile_number: z.string().trim().min(1).optional(),
    }).strict(),

    z.object({
        mode: z.literal("registered"),
        fullname: z.string().trim().min(1),
        mobile_number: z.string().trim().min(1),
        email: z.string().trim().toLowerCase().pipe(z.email()),
        notes: z.string().trim().max(200).optional(),
        emergency_contact: z.string().trim().max(200).optional(),
    }).strict(),
]);

export const CreateStaffReservationRequestSchema =
    CreateReservationRequestSchema.extend({
        hiker: StaffReservationHikerSchema,
    }).strict();

export type CreateStaffReservationRequestDTO =
    z.infer<typeof CreateStaffReservationRequestSchema>;

export type CreateStaffReservationResponseDTO = CreateReservationResponseDTO & {
    hikerId: number | null;
    // Only for a newly created regular account; deliver to authorized staff.
    initialPassword?: string;
};

/** At least one search criterion; multiple criteria are combined with AND. */
export const SearchStaffHikersRequestSchema = z.object({
    name: z.string().trim().min(1).optional(),
    phone: z.string().trim().min(1).optional(),
    email: z.string().trim().toLowerCase().pipe(z.email()).optional(),
}).strict().refine(
    (query) => Object.values(query).some((value) => value !== undefined),
    { message: "Provide at least one of name, phone or email" }
);

export type SearchStaffHikersRequestDTO =
    z.infer<typeof SearchStaffHikersRequestSchema>;

export type StaffHikerDTO = {
    id: number | null;
    bookingId: number | null;
    fullname: string;
    mobile_number: string | null;
    email: string | null;
    hasAccount: boolean;
};


/** Query of GET /reservations for employee/warden. */
export const StaffReservationsQuerySchema = z.object({
    hikerId: z.coerce.number().int().positive(),
}).strict();

export type StaffReservationsQueryDTO = z.infer<typeof StaffReservationsQuerySchema>;

export type StaffReservationResponseDTO = ReservationWithMenuResponseDTO & {
    hikerId: number | null; // null for temporary hikers
};

export type JoinWaitingListResponseDTO = ReservationWithMenuResponseDTO & {
    status: "waiting";
};

export type ActiveReservationResponseDTO = ReservationWithMenuResponseDTO & {
    status?: "waiting" | "offered";
    offerExpiresAt?: string;
};