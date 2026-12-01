import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmHikeCompletion, listPopularHikes, registerHike } from "../../controllers/hike-controller";
import { completeHike, getHikeById, getPopularHikes, saveHike } from "../../dao/hike-dao";
import { inTransaction } from "../../database/database";
import { type RegisterHikeRequestDTO } from "../../models/dto/hike-dto";
import { Hike } from "../../models/entities/hike";
import { PopularHike } from "../../models/entities/popular_hike";
import { BadRequestError } from "../../models/errors/badrequest-error";
import { ConflictError } from "../../models/errors/conflict-error";
import { ForbiddenError } from "../../models/errors/forbidden-error";
import { NotFoundError } from "../../models/errors/notfound-error";

// Isolate persistence; keep real response mapping
vi.mock("../../dao/hike-dao", () => ({ saveHike: vi.fn(), getPopularHikes: vi.fn(), getHikeById: vi.fn(), completeHike: vi.fn() }));
vi.mock("../../database/database", () => ({ inTransaction: vi.fn() }));

const NOW = "2030-06-15T08:00:00Z";
const HIKER_ID = 7;
const REQUEST: RegisterHikeRequestDTO = {
    destination: "Viso Mozzo",
    route: "via the Chiaretto lake",
    passagePoints: ["Pian del Re", "Chiaretto lake"],
    plannedDepartureAt: "2030-06-15T09:00:00Z",
    expectedReturnAt: "2030-06-15T15:00:00Z",
};

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
});

afterEach(() => vi.useRealTimers());

describe("POST /hikes — registerHike controller", () => {
    it("saves the hike with DAO field names and returns the mapped DTO", () => {
        vi.mocked(saveHike).mockReturnValue(new Hike(1, HIKER_ID, REQUEST.destination, REQUEST.route,
            [...REQUEST.passagePoints], REQUEST.plannedDepartureAt, REQUEST.expectedReturnAt, null));

        expect(registerHike(HIKER_ID, REQUEST)).toStrictEqual({ id: 1, ...REQUEST, completedAt: null });
        expect(saveHike).toHaveBeenCalledExactlyOnceWith(HIKER_ID, {
            destination: REQUEST.destination,
            route: REQUEST.route,
            passage_points: REQUEST.passagePoints,
            planned_departure_at: REQUEST.plannedDepartureAt,
            expected_return_at: REQUEST.expectedReturnAt,
        });
    });

    it.each([NOW, "2030-06-15T07:59:59Z"])(
        "rejects a departure at or before now (%s) with BadRequestError and does not save",
        (plannedDepartureAt) => {
            expect(() => registerHike(HIKER_ID, { ...REQUEST, plannedDepartureAt })).toThrow(BadRequestError);
            expect(saveHike).not.toHaveBeenCalled();
        },
    );

    it("accepts a departure one second after now", () => {
        vi.mocked(saveHike).mockReturnValue(new Hike(1, HIKER_ID, "d", "r", [], "2030-06-15T08:00:01Z", "2030-06-15T09:00:00Z"));

        expect(() => registerHike(HIKER_ID, { ...REQUEST, plannedDepartureAt: "2030-06-15T08:00:01Z" })).not.toThrow();
    });

    it("propagates DAO failures for the global 500 handler", () => {
        const failure = new Error("simulated insert failure");
        vi.mocked(saveHike).mockImplementation(() => { throw failure; });

        expect(() => registerHike(HIKER_ID, REQUEST)).toThrow(failure);
    });
});

describe("GET /hikes/popular — listPopularHikes controller", () => {
    it.each([3, undefined])("passes limit %s to the DAO", (limit) => {
        vi.mocked(getPopularHikes).mockReturnValue([]);

        expect(listPopularHikes({ limit })).toEqual([]);
        expect(getPopularHikes).toHaveBeenCalledExactlyOnceWith(limit);
    });

    it("maps each popular hike to a DTO, keeping DAO order", () => {
        vi.mocked(getPopularHikes).mockReturnValue([
            new PopularHike(2, "Colle delle Traversette", "via the Po springs", ["Pian del Re", "Fiorenza lake"]),
            new PopularHike(1, "Viso Mozzo", "via the Chiaretto lake", []),
        ]);

        expect(listPopularHikes({})).toStrictEqual([
            { id: 2, destination: "Colle delle Traversette", route: "via the Po springs", passagePoints: ["Pian del Re", "Fiorenza lake"] },
            { id: 1, destination: "Viso Mozzo", route: "via the Chiaretto lake", passagePoints: [] },
        ]);
    });
});

describe("POST /hikes/:hikeId/completion — confirmHikeCompletion controller", () => {
    const HIKE_ID = 12;
    const OTHER_HIKER_ID = 8;
    const DEPARTURE = "2030-06-15T09:00:00Z";
    const RETURN = "2030-06-15T15:00:00Z";

    // A new object per test: the controller writes completed_at on the hike it reads
    const makeHike = (hikerId: number = HIKER_ID, completedAt: string | null = null) =>
        new Hike(HIKE_ID, hikerId, "Viso Mozzo", "via the Chiaretto lake", ["Pian del Re", "Chiaretto lake"],
            DEPARTURE, RETURN, completedAt);

    beforeEach(() => {
        vi.mocked(inTransaction).mockImplementation(((callback: () => unknown) => callback()) as any);
        // The hike is active: after its departure, before its expected return
        vi.setSystemTime(new Date("2030-06-15T10:30:45.678Z"));
    });

    it("throws NotFoundError when the hike does not exist", () => {
        vi.mocked(getHikeById).mockReturnValue(undefined);

        expect(() => confirmHikeCompletion(HIKER_ID, HIKE_ID)).toThrow(NotFoundError);
    });

    it("throws ForbiddenError when the hike belongs to another hiker", () => {
        vi.mocked(getHikeById).mockReturnValue(makeHike(OTHER_HIKER_ID));

        expect(() => confirmHikeCompletion(HIKER_ID, HIKE_ID)).toThrow(ForbiddenError);
    });

    it.each([
        ["completed", "2030-06-15T10:00:00Z"],
        ["cancelled", "2030-06-15T08:30:00Z"],
    ])("throws ConflictError when the hike is already %s (completed at %s)", (_state, completedAt) => {
        vi.mocked(getHikeById).mockReturnValue(makeHike(HIKER_ID, completedAt));

        expect(() => confirmHikeCompletion(HIKER_ID, HIKE_ID)).toThrow(ConflictError);
    });

    it("completes the hiker's own open hike at the current time, without milliseconds", () => {
        vi.mocked(getHikeById).mockReturnValue(makeHike());
        vi.mocked(completeHike).mockReturnValue(true);

        expect(confirmHikeCompletion(HIKER_ID, HIKE_ID)).toStrictEqual({
            id: HIKE_ID,
            destination: "Viso Mozzo",
            route: "via the Chiaretto lake",
            passagePoints: ["Pian del Re", "Chiaretto lake"],
            plannedDepartureAt: DEPARTURE,
            expectedReturnAt: RETURN,
            completedAt: "2030-06-15T10:30:45Z",
        });
    });

    it("throws ConflictError when the hike can no longer be completed", () => {
        vi.mocked(getHikeById).mockReturnValue(makeHike());
        vi.mocked(completeHike).mockReturnValue(false);

        expect(() => confirmHikeCompletion(HIKER_ID, HIKE_ID)).toThrow(ConflictError);
    });
});