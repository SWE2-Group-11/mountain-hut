import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listPopularHikes, registerHike } from "../../controllers/hike-controller";
import { getHikesByHiker, getPopularHikes, saveHike } from "../../dao/hike-dao";
import { inTransaction } from "../../database/database";
import { type RegisterHikeRequestDTO } from "../../models/dto/hike-dto";
import { Hike } from "../../models/entities/hike";
import { PopularHike } from "../../models/entities/popular_hike";
import { BadRequestError } from "../../models/errors/badrequest-error";

// Isolate persistence; keep real response mapping
vi.mock("../../dao/hike-dao", () => ({ saveHike: vi.fn(), getPopularHikes: vi.fn(), getHikesByHiker: vi.fn() }));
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
    vi.mocked(inTransaction).mockImplementation((callback) => callback());
    vi.mocked(getHikesByHiker).mockReturnValue([]);
});

afterEach(() => vi.useRealTimers());

describe("POST /hikes — registerHike controller", () => {
    it("returns the saved hike mapped to a DTO", () => {
        vi.mocked(saveHike).mockReturnValue(new Hike(1, HIKER_ID, REQUEST.destination, REQUEST.route,
            [...REQUEST.passagePoints], REQUEST.plannedDepartureAt, REQUEST.expectedReturnAt, null));

        expect(registerHike(HIKER_ID, REQUEST)).toStrictEqual({ id: 1, ...REQUEST, completedAt: null });
    });

    it.each([NOW, "2030-06-15T07:59:59Z"])(
        "rejects a departure at or before now (%s) with BadRequestError",
        (plannedDepartureAt) => {
            expect(() => registerHike(HIKER_ID, { ...REQUEST, plannedDepartureAt })).toThrow(BadRequestError);
        },
    );

    it("accepts a departure one second after now", () => {
        vi.mocked(saveHike).mockReturnValue(new Hike(1, HIKER_ID, "d", "r", [], "2030-06-15T08:00:01Z", "2030-06-15T09:00:00Z"));

        expect(() => registerHike(HIKER_ID, { ...REQUEST, plannedDepartureAt: "2030-06-15T08:00:01Z" })).not.toThrow();
    });
});

describe("GET /hikes/popular — listPopularHikes controller", () => {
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