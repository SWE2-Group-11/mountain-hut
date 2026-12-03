import express, { type Request, type Response } from "express";
import {
    confirmHikeCompletion,
    listActiveHikes,
    listOwnHikes,
    listPopularHikes,
    registerHike
} from "../controllers/hike-controller";
import {
    GetPopularHikesRequestSchema,
    HikeIdParamsSchema,
    RegisterHikeRequestSchema,
    type ActiveHikeResponseDTO,
    type CompleteHikeResponseDTO,
    type HikeIdParamsDTO,
    type HikeResponseDTO,
    type PopularHikeResponseDTO,
    type RegisterHikeResponseDTO
} from "../models/dto/hike-dto";
import { requireRole } from "../services/auth-service";
import { validateBody, validateParams, validateQuery } from "../services/middleware-service";

const router = express.Router();

// List the hikes of the authenticated hiker, in any state, with their current state
router.get(
    "/",
    requireRole("hiker"),
    (req: Request, res: Response<HikeResponseDTO[]>) => {
        res.json(listOwnHikes(req.user!.id));
    }
);

// Register a planned hike for the authenticated user
router.post(
    "/",
    requireRole("hiker"),
    validateBody(RegisterHikeRequestSchema),
    (req: Request, res: Response<RegisterHikeResponseDTO>) => {
        const hike = registerHike(req.user!.id, req.body);
        res.status(201).json(hike);
    }
);

// List predefined hikes for the registration form
router.get(
    "/popular",
    requireRole("hiker"),
    validateQuery(GetPopularHikesRequestSchema),
    (req: Request, res: Response<PopularHikeResponseDTO[]>) => {
        res.json(listPopularHikes(req.parsedQuery));
    }
);

// List the hikes in progress of all hikers, so the staff can monitor their expected return times
router.get(
    "/active",
    requireRole("employee", "warden"),
    (_req: Request, res: Response<ActiveHikeResponseDTO[]>) => {
        res.json(listActiveHikes());
    }
);

// Confirm the end of a hike of the authenticated hiker (cancelled if confirmed before departure)
router.post(
    "/:hikeId/completion",
    requireRole("hiker"),
    validateParams(HikeIdParamsSchema),
    (req: Request, res: Response<CompleteHikeResponseDTO>) => {
        const { hikeId } = req.parsedParams as HikeIdParamsDTO;
        res.json(confirmHikeCompletion(req.user!.id, hikeId));
    }
);

export default router;