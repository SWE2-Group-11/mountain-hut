import express, { type Request, type Response } from "express";
import {
    confirmHikeCompletion,
    listActiveHikes,
    listEmergencyDetails,
    listHikeAlerts,
    listMissingHikes,
    listOwnHikes,
    listPopularHikes,
    registerHike,
    removePartyMember,
    updatePartyMember,
    addPartyMember
} from "../controllers/hike-controller";
import {
    CompleteHikeRequestSchema,
    GetActiveHikesRequestSchema,
    GetHikeAlertsRequestSchema,
    PartyMemberParamsSchema,
    GetPopularHikesRequestSchema,
    HikeIdParamsSchema,
    PartyMemberParamsSchema,
    RegisterHikeRequestSchema,
    UpdatePartyMemberRequestSchema,
    type ActiveHikeResponseDTO,
    type CompleteHikeRequestDTO,
    type CompleteHikeResponseDTO,
    type EmergencyDetailsResponseDTO,
    type GetActiveHikesRequestDTO,
    type GetHikeAlertsRequestDTO,
    type HikeAlertResponseDTO,
    type HikeIdParamsDTO,
    type HikeResponseDTO,
    type PartyMemberParamsDTO,
    type PopularHikeResponseDTO,
    type RegisteredHikeResponseDTO,
    type PartyMemberParamsDTO,
    type UpdatePartyMemberRequestDTO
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

// Register a planned hike for the authenticated user, optionally with its party
router.post(
    "/",
    requireRole("hiker"),
    validateBody(RegisterHikeRequestSchema),
    (req: Request, res: Response<RegisteredHikeResponseDTO>) => {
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

// List the overdue and safe-return alerts for the staff pop-up; the client polls with the last alert id
// it received, and gets the latest alert of each hike when it passes none
router.get(
    "/alerts",
    requireRole("employee", "warden"),
    validateQuery(GetHikeAlertsRequestSchema),
    (req: Request, res: Response<HikeAlertResponseDTO[]>) => {
        const { afterId } = req.parsedQuery as GetHikeAlertsRequestDTO;
        res.json(listHikeAlerts(afterId));
    }
);

// List the route, party and emergency information of the missing hikes (still in progress at least
// two hours after their expected return), so the warden can pass it to rescue services
router.get(
    "/emergency-details",
    requireRole("warden"),
    (_req: Request, res: Response<EmergencyDetailsResponseDTO[]>) => {
        res.json(listEmergencyDetails());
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

// Replace the details of a known party member of a hike of the authenticated hiker, before the hike starts
router.put(
    "/:hikeId/party-members/:memberId",
    requireRole("hiker"),
    validateParams(PartyMemberParamsSchema),
    validateBody(UpdatePartyMemberRequestSchema),
    (req: Request, res: Response<RegisteredHikeResponseDTO>) => {
        const { hikeId, memberId } = req.parsedParams as PartyMemberParamsDTO;
        res.json(updatePartyMember(req.user!.id, hikeId, memberId, req.body as UpdatePartyMemberRequestDTO));
    }
);

// Add the details of another known party member to a hike of the authenticated hiker, before the hike starts
router.post(
    "/:hikeId/party-members",
    requireRole("hiker"),
    validateParams(HikeIdParamsSchema),
    validateBody(UpdatePartyMemberRequestSchema),
    (req: Request, res: Response<RegisteredHikeResponseDTO>) => {
        const { hikeId } = req.parsedParams as HikeIdParamsDTO;
        res.status(201).json(addPartyMember(req.user!.id, hikeId, req.body as UpdatePartyMemberRequestDTO));
    }
);

// Remove a known member of a planned hike
router.delete(
    "/:hikeId/party-members/:memberId",
    requireRole("hiker"),
    validateParams(PartyMemberParamsSchema),
    (req: Request, res: Response<RegisteredHikeResponseDTO>) => {
        const { hikeId, memberId } = req.parsedParams as PartyMemberParamsDTO;
        res.json(removePartyMember(req.user!.id, hikeId, memberId));
      }
);

export default router;
