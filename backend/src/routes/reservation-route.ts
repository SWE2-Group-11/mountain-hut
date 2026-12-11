import express, { NextFunction, Request, Response } from "express";
import {
    cancelReservation,
    cancelReservationByWarden,
    createReservation,
    createStaffReservation,
    getReservations,
    updateReservation,
} from "../controllers/reservation-controller";
import {
    CreateReservationRequestSchema,
    CreateStaffReservationRequestSchema,
    CreateStaffReservationResponseDTO,
    ReservationIdParamsDTO,
    ReservationIdParamsSchema,
    UpdateReservationRequestSchema,
    UpdateReservationResponseDTO,
    ReservationWithMenuResponseDTO,
} from "../models/dto/reservation-dto";
import { requireRole } from "../services/auth-service";
import { validateBody, validateParams } from "../services/middleware-service";

const router = express.Router();

const validateHikerReservation = validateBody(CreateReservationRequestSchema);
const validateStaffReservation = validateBody(CreateStaffReservationRequestSchema);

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

// Active reservations of the logged-in hiker
router.get("/", requireRole("hiker"), (req: Request, res: Response<ReservationWithMenuResponseDTO[]>) => {
    res.json(getReservations(req.user!.id));
});

// Change a reservation of the logged-in hiker
router.patch("/:reservationId",
    requireRole("hiker"),
    validateParams(ReservationIdParamsSchema),
    validateBody(UpdateReservationRequestSchema),
    (req: Request, res: Response<UpdateReservationResponseDTO>) => {
    const { reservationId } = req.parsedParams as ReservationIdParamsDTO;
    res.json(updateReservation(req.user!.id, reservationId, req.body));
});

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
