import express, { type Request, type Response } from "express";
import {
    confirmHikeCompletion,
    listActiveHikes,
    listMissingHikes,
    listOwnHikes,
    listPopularHikes,
    registerHike
} from "../controllers/hike-controller";
import {
    CompleteHikeRequestSchema,
    GetPopularHikesRequestSchema,
    GetActiveHikesRequestSchema,
    HikeIdParamsSchema,
    RegisterHikeRequestSchema,
    type ActiveHikeResponseDTO,
    type CompleteHikeRequestDTO,
    type GetActiveHikesRequestDTO,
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

// List the hikes in progress of all hikers, so the staff can monitor their expected return times;
// with missing=true, only the hikes at least two hours past their expected return
router.get(
    "/active",
    requireRole("employee", "warden"),
    validateQuery(GetActiveHikesRequestSchema),
    (req: Request, res: Response<ActiveHikeResponseDTO[]>) => {
        const { missing } = req.parsedQuery as GetActiveHikesRequestDTO;
        res.json(missing ? listMissingHikes() : listActiveHikes());
    }
);

// Cancel a planned hike or confirm a safe return for a hike in progress
router.post(
    "/:hikeId/completion",
    requireRole("hiker"),
    validateParams(HikeIdParamsSchema),
    validateBody(CompleteHikeRequestSchema),
    (req: Request, res: Response<CompleteHikeResponseDTO>) => {
        const { hikeId } = req.parsedParams as HikeIdParamsDTO;
        const { action } = req.body as CompleteHikeRequestDTO;
        res.json(confirmHikeCompletion(req.user!.id, hikeId, action));
    }
);

export default router;
