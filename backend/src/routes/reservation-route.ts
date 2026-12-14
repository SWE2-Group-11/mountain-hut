import express, { NextFunction, Request, Response } from "express";
import {
    cancelReservation,
    cancelReservationByWarden,
    createReservation,
    createStaffReservation,
    getReservations,
    getStaffReservation,
    getStaffReservations,
    updateReservation,
    updateStaffReservation,
} from "../controllers/reservation-controller";
import {
    CreateReservationRequestSchema,
    CreateStaffReservationRequestSchema,
    CreateStaffReservationResponseDTO,
    ReservationIdParamsDTO,
    ReservationIdParamsSchema,
    UpdateReservationRequestSchema,
    UpdateReservationResponseDTO,
    UpdateStaffReservationRequestSchema,
    ReservationWithMenuResponseDTO,
    StaffReservationsQuerySchema,
    StaffReservationResponseDTO,
    StaffReservationsQueryDTO,
} from "../models/dto/reservation-dto";
import { requireRole } from "../services/auth-service";
import { validateBody, validateParams, validateQuery } from "../services/middleware-service";
import { sendAppError } from "../services/error-service";

const router = express.Router();

const validateHikerReservation = validateBody(CreateReservationRequestSchema);
const validateStaffReservation = validateBody(CreateStaffReservationRequestSchema);
const validateHikerUpdate = validateBody(UpdateReservationRequestSchema);
const validateStaffUpdate = validateBody(UpdateStaffReservationRequestSchema);

// Create a reservation, with the dietary requirements of the party.
// A hiker books for themself; employee book on behalf of the hiker given in the body.
router.post("/",
    requireRole("hiker", "employee", "warden"),
    (req: Request, res: Response, next: NextFunction) =>
        (req.user!.role === "hiker" ? validateHikerReservation : validateStaffReservation)(req, res, next),
    (req: Request, res: Response<ReservationWithMenuResponseDTO | CreateStaffReservationResponseDTO>) => {
    res.status(201).json(req.user!.role === "hiker"
        ? createReservation(req.user!.id, req.body)
        : createStaffReservation(req.body));
});

const validateStaffQuery = validateQuery(StaffReservationsQuerySchema);

// Active reservations: of the logged-in hiker, or of the hiker given in the query for the staff
router.get("/",
    requireRole("hiker", "employee", "warden"),
    (req: Request, res: Response, next: NextFunction) =>
        req.user!.role === "hiker" ? next() : validateStaffQuery(req, res, next),
    (req: Request, res: Response<ReservationWithMenuResponseDTO[]>) => {
    res.json(req.user!.role === "hiker"
        ? getReservations(req.user!.id)
        : getStaffReservations((req.parsedQuery as StaffReservationsQueryDTO).hikerId));
});

// A single reservation for the staff, also of a temporary hiker (bookingId from GET /accounts)
router.get("/:reservationId",
    requireRole("employee", "warden"),
    validateParams(ReservationIdParamsSchema),
    (req: Request, res: Response<StaffReservationResponseDTO>) => {
    const { reservationId } = req.parsedParams as ReservationIdParamsDTO;
    res.json(getStaffReservation(reservationId));
});

// Change a reservation: a hiker changes their own; the staff change any reservation before its slot starts,
// and can also choose the tables (the hiker is notified by email)
router.patch("/:reservationId",
    requireRole("hiker", "employee", "warden"),
    validateParams(ReservationIdParamsSchema),
    (req: Request, res: Response, next: NextFunction) =>
        (req.user!.role === "hiker" ? validateHikerUpdate : validateStaffUpdate)(req, res, next),
    (req: Request, res: Response<UpdateReservationResponseDTO>) => {
        const { reservationId } = req.parsedParams as ReservationIdParamsDTO;
        res.json(req.user!.role === "hiker"
            ? updateReservation(req.user!.id, reservationId, req.body)
            : updateStaffReservation(reservationId, req.body));
    }
);

// Cancel a reservation: a hiker cancels their own, the warden
// cancels any reservation and the hiker is notified by email
router.delete("/:reservationId",
    requireRole("hiker", "warden"),
    validateParams(ReservationIdParamsSchema),
    (req: Request, res: Response) => {
    const { reservationId } = req.parsedParams as ReservationIdParamsDTO;
    if (req.user!.role === "warden") {
        cancelReservationByWarden(reservationId);
    } else {
        cancelReservation(req.user!.id, reservationId);
    }
    res.status(204).end();
});

export default router;
