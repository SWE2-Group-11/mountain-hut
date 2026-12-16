import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addPartyMember, confirmHikeCompletion, listEmergencyDetails, listPopularHikes, registerHike, removePartyMember, updatePartyMember } from "../../controllers/hike-controller";
import { addHikePartyMember, completeHike, getActiveHikes, getHikeById, getHikesByHiker, getPopularHikes, removeHikePartyMember, saveHike, updateHikePartyMember } from "../../dao/hike-dao";
import { inTransaction } from "../../database/database";
import { type PartyMemberRequestDTO, type RegisterHikeRequestDTO } from "../../models/dto/hike-dto";
import { ActiveHike } from "../../models/entities/active_hike";
import { Hike } from "../../models/entities/hike";
import { HikePartyMember } from "../../models/entities/hike_party_member";
import { PopularHike } from "../../models/entities/popular_hike";
import { BadRequestError } from "../../models/errors/badrequest-error";
import { ConflictError } from "../../models/errors/conflict-error";
import { ForbiddenError } from "../../models/errors/forbidden-error";
import { NotFoundError } from "../../models/errors/notfound-error";


vi.mock("../../dao/hike-dao", () => ({
    saveHike: vi.fn(), getPopularHikes: vi.fn(), getHikesByHiker: vi.fn(), getHikeById: vi.fn(), completeHike: vi.fn(),
    updateHikePartyMember: vi.fn(), addHikePartyMember: vi.fn(), getActiveHikes: vi.fn(), removeHikePartyMember: vi.fn(),
}));



// Isolate persistence; keep real response mapping
vi.mock("../../dao/hike-dao", () => ({
    saveHike: vi.fn(), getPopularHikes: vi.fn(), getHikesByHiker: vi.fn(), getHikeById: vi.fn(), completeHike: vi.fn(),
    updateHikePartyMember: vi.fn(), addHikePartyMember: vi.fn(), getActiveHikes: vi.fn(), removeHikePartyMember: vi.fn(),
}));
vi.mock("../../database/database", () => ({ inTransaction: vi.fn() }));

const NOW = "2030-06-15T08:00:00Z";
const HIKER_ID = 7;
const REQUEST: RegisterHikeRequestDTO = {
    destination: "Viso Mozzo",
    route: "via the Chiaretto lake",
    passagePoints: ["Pian del Re", "Chiaretto lake"],
    plannedDepartureAt: "2030-06-15T09:00:00Z",
    expectedReturnAt: "2030-06-15T15:00:00Z",
    partyMembers: [],
};
const SAVED = { id: 1, ...REQUEST, completedAt: null, partySize: null };

const IN_PROGRESS = "Confirm the end of the current hike before registering a new one";
const OVERLAP = "The hike overlaps another registered hike";

const NOT_BEFORE_START = "The party can be changed only before the hike starts";
const PARTY_FULL = "All the declared party members already have their details";
const MEMBER: PartyMemberRequestDTO = { fullName: "Anna Rossi", mobileNumber: null };

/** Another hike of the same hiker, as returned by the DAO. */
const otherHike = (plannedDepartureAt: string, expectedReturnAt: string, completedAt: string | null = null): Hike =>
    new Hike(2, HIKER_ID, "Colle delle Traversette", "via the Po springs", [], plannedDepartureAt, expectedReturnAt, completedAt);

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(NOW));
    vi.mocked(inTransaction).mockImplementation((callback) => callback());
    vi.mocked(getHikesByHiker).mockReturnValue([]);
    vi.mocked(saveHike).mockReturnValue(new Hike(1, HIKER_ID, REQUEST.destination, REQUEST.route,
        [...REQUEST.passagePoints], REQUEST.plannedDepartureAt, REQUEST.expectedReturnAt, null));
});

afterEach(() => vi.useRealTimers());

describe("POST /hikes — registerHike controller", () => {
    it("returns the saved hike mapped to a DTO", () => {
        expect(registerHike(HIKER_ID, REQUEST)).toStrictEqual(SAVED);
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

    // Both hikes end before the new departure: only the in-progress rule can reject them
    it.each([
        ["active", otherHike("2030-06-15T07:00:00Z", "2030-06-15T08:30:00Z")],
        ["overdue", otherHike("2030-06-15T05:00:00Z", "2030-06-15T07:00:00Z")],
    ])("rejects a new hike while another one is %s with ConflictError", (_, current) => {
        vi.mocked(getHikesByHiker).mockReturnValue([current]);

        expect(() => registerHike(HIKER_ID, REQUEST)).toThrow(ConflictError);
        expect(() => registerHike(HIKER_ID, REQUEST)).toThrow(IN_PROGRESS);
    });

    // The new hike goes from 09:00 to 15:00
    it.each([
        ["ends inside it", "2030-06-15T08:30:00Z", "2030-06-15T10:00:00Z"],
        ["starts inside it", "2030-06-15T14:00:00Z", "2030-06-15T18:00:00Z"],
        ["contains it", "2030-06-15T08:30:00Z", "2030-06-15T16:00:00Z"],
        ["is inside it", "2030-06-15T10:00:00Z", "2030-06-15T12:00:00Z"],
        ["has the same times", REQUEST.plannedDepartureAt, REQUEST.expectedReturnAt],
    ])("rejects a hike when a registered hike %s with ConflictError", (_, plannedDepartureAt, expectedReturnAt) => {
        vi.mocked(getHikesByHiker).mockReturnValue([otherHike(plannedDepartureAt, expectedReturnAt)]);

        expect(() => registerHike(HIKER_ID, REQUEST)).toThrow(ConflictError);
        expect(() => registerHike(HIKER_ID, REQUEST)).toThrow(OVERLAP);
    });

    it.each([
        ["ends when it departs", "2030-06-15T08:30:00Z", REQUEST.plannedDepartureAt],
        ["departs when it returns", REQUEST.expectedReturnAt, "2030-06-15T18:00:00Z"],
    ])("accepts a hike when a registered hike only touches it: %s", (_, plannedDepartureAt, expectedReturnAt) => {
        vi.mocked(getHikesByHiker).mockReturnValue([otherHike(plannedDepartureAt, expectedReturnAt)]);

        expect(registerHike(HIKER_ID, REQUEST)).toStrictEqual(SAVED);
    });

    it("ignores a cancelled hike with the same times", () => {
        vi.mocked(getHikesByHiker).mockReturnValue(
            [otherHike(REQUEST.plannedDepartureAt, REQUEST.expectedReturnAt, "2030-06-15T07:00:00Z")]);

        expect(registerHike(HIKER_ID, REQUEST)).toStrictEqual(SAVED);
    });

    it("accepts a hike overlapping only the expected return of a hike completed earlier", () => {
        vi.mocked(getHikesByHiker).mockReturnValue(
            [otherHike("2030-06-15T05:00:00Z", "2030-06-15T12:00:00Z", "2030-06-15T07:30:00Z")]);

        expect(registerHike(HIKER_ID, REQUEST)).toStrictEqual(SAVED);
    });

    it("rejects a hike overlapping one of several registered hikes", () => {
        vi.mocked(getHikesByHiker).mockReturnValue([
            otherHike("2030-06-14T09:00:00Z", "2030-06-14T15:00:00Z", "2030-06-14T14:00:00Z"),
            otherHike("2030-06-16T09:00:00Z", "2030-06-16T15:00:00Z"),
            otherHike("2030-06-15T14:59:59Z", "2030-06-15T18:00:00Z"),
        ]);

        expect(() => registerHike(HIKER_ID, REQUEST)).toThrow(OVERLAP);
    });


    // The party size counts the hiker: at most size - 1 other members
    it("accepts party members up to the declared party size minus the hiker", () => {
        expect(() => registerHike(HIKER_ID, { ...REQUEST, partySize: 3, partyMembers: [MEMBER, MEMBER] })).not.toThrow();
    });

    
    it.each([
        { case: "only the party size", partySize: 4, partyMembers: [] },
        { case: "the details of part of the party", partySize: 4, partyMembers: [{ fullName: "Anna Rossi", mobileNumber: "+39 333 1234567" }, { fullName: "Luca Verdi" }] },
        { case: "no party info", partySize: undefined, partyMembers: [] },
    ])("returns the hike with its party when given $case", ({ partySize, partyMembers }) => {
        // Stateful fake: the DAO stores what the controller passes, assigning the member ids
        vi.mocked(saveHike).mockImplementation((hikerId, input) =>
            new Hike(1, hikerId, input.destination, input.route, [...input.passage_points], input.planned_departure_at,
                input.expected_return_at, null, input.party_size ?? null,
                (input.party_members ?? []).map((m, i) => new HikePartyMember(1, i + 1, m.full_name, m.mobile_number))));

        const result = registerHike(HIKER_ID, { ...REQUEST, partySize, partyMembers });

        expect(result.partySize).toBe(partySize ?? null);
        // An omitted phone number is returned as null
        expect(result.partyMembers).toEqual(partyMembers.map((m) =>
            ({ id: expect.any(Number), fullName: m.fullName, mobileNumber: m.mobileNumber ?? null })));
    });

    it("rejects more party members than the declared party size minus the hiker with BadRequestError", () => {
        expect(() => registerHike(HIKER_ID, { ...REQUEST, partySize: 3, partyMembers: [MEMBER, MEMBER, MEMBER] }))
            .toThrow(BadRequestError);
    });

    it("accepts any number of party members when the party size is not declared", () => {
        expect(() => registerHike(HIKER_ID, { ...REQUEST, partyMembers: [MEMBER, MEMBER, MEMBER] })).not.toThrow();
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
        // The hike is active: after its departure, before its expected return
        vi.setSystemTime(new Date("2030-06-15T10:30:45.678Z"));
    });

    it("throws NotFoundError when the hike does not exist", () => {
        vi.mocked(getHikeById).mockReturnValue(undefined);

        expect(() => confirmHikeCompletion(HIKER_ID, HIKE_ID, "confirm_return")).toThrow(NotFoundError);
    });

    it("throws ForbiddenError when the hike belongs to another hiker", () => {
        vi.mocked(getHikeById).mockReturnValue(makeHike(OTHER_HIKER_ID));

        expect(() => confirmHikeCompletion(HIKER_ID, HIKE_ID, "confirm_return")).toThrow(ForbiddenError);
    });

    it.each([
        ["completed", "2030-06-15T10:00:00Z"],
        ["cancelled", "2030-06-15T08:30:00Z"],
    ])("throws ConflictError when the hike is already %s (completed at %s)", (_state, completedAt) => {
        vi.mocked(getHikeById).mockReturnValue(makeHike(HIKER_ID, completedAt));

        expect(() => confirmHikeCompletion(HIKER_ID, HIKE_ID, "confirm_return")).toThrow(ConflictError);
    });

    it("completes the hiker's own open hike at the current time, without milliseconds", () => {
        vi.mocked(getHikeById).mockReturnValue(makeHike());
        vi.mocked(completeHike).mockReturnValue(true);

        expect(confirmHikeCompletion(HIKER_ID, HIKE_ID, "confirm_return")).toStrictEqual({
            id: HIKE_ID,
            destination: "Viso Mozzo",
            route: "via the Chiaretto lake",
            passagePoints: ["Pian del Re", "Chiaretto lake"],
            plannedDepartureAt: DEPARTURE,
            expectedReturnAt: RETURN,
            completedAt: "2030-06-15T10:30:45Z",
        });
    });

    it("cancels a hike that has not started yet: completedAt is the current time, before the departure", () => {
        vi.setSystemTime(new Date("2030-06-15T08:15:30.250Z"));
        vi.mocked(getHikeById).mockReturnValue(makeHike());
        vi.mocked(completeHike).mockReturnValue(true);

        const result = confirmHikeCompletion(HIKER_ID, HIKE_ID, "cancel");

        expect(result).toStrictEqual({
            id: HIKE_ID,
            destination: "Viso Mozzo",
            route: "via the Chiaretto lake",
            passagePoints: ["Pian del Re", "Chiaretto lake"],
            plannedDepartureAt: DEPARTURE,
            expectedReturnAt: RETURN,
            completedAt: "2030-06-15T08:15:30Z",
        });
        // Cancelled, as database.md defines it: completed_at < planned_departure_at
        expect(Date.parse(result.completedAt!)).toBeLessThan(Date.parse(result.plannedDepartureAt));
    });

    it("rejects cancellation at the departure time", () => {
        vi.setSystemTime(new Date(DEPARTURE));
        vi.mocked(getHikeById).mockReturnValue(makeHike());
        vi.mocked(completeHike).mockReturnValue(true);

        expect(() => confirmHikeCompletion(HIKER_ID, HIKE_ID, "cancel")).toThrow(ConflictError);
    });

    it("rejects return confirmation before departure", () => {
        vi.setSystemTime(new Date(NOW));
        vi.mocked(getHikeById).mockReturnValue(makeHike());
        vi.mocked(completeHike).mockReturnValue(true);

        expect(() => confirmHikeCompletion(HIKER_ID, HIKE_ID, "confirm_return")).toThrow(ConflictError);
    });

    it("throws ConflictError when the hike can no longer be completed", () => {
        vi.mocked(getHikeById).mockReturnValue(makeHike());
        vi.mocked(completeHike).mockReturnValue(false);

        expect(() => confirmHikeCompletion(HIKER_ID, HIKE_ID, "confirm_return")).toThrow(ConflictError);
    });
});


describe("party changes — updatePartyMember, addPartyMember and removePartyMember controllers", () => {
    const HIKE_ID = 12;
    const MEMBER_ID = 5;
    const OTHER_HIKER_ID = 8;
    const DEPARTURE = "2030-06-15T09:00:00Z";
    const RETURN = "2030-06-15T15:00:00Z";
    const NEW_DETAILS: PartyMemberRequestDTO = { fullName: "Anna Bianchi", mobileNumber: "+39 333 1234567" };

    const member = (id: number, fullName: string, mobileNumber: string | null = null) =>
        new HikePartyMember(HIKE_ID, id, fullName, mobileNumber);

    // Registered by default (NOW is before DEPARTURE), with no declared size and one known member
    const makeHike = ({ hikerId = HIKER_ID, completedAt = null, partySize = null, members = [member(MEMBER_ID, "Anna Rossi")] }: {
        hikerId?: number, completedAt?: string | null, partySize?: number | null, members?: HikePartyMember[],
    } = {}) =>
        new Hike(HIKE_ID, hikerId, "Viso Mozzo", "via the Chiaretto lake", [], DEPARTURE, RETURN,
            completedAt, partySize, members);

    describe.each([
        ["updatePartyMember", () => updatePartyMember(HIKER_ID, HIKE_ID, MEMBER_ID, NEW_DETAILS)],
        ["addPartyMember", () => addPartyMember(HIKER_ID, HIKE_ID, NEW_DETAILS)],
        ["removePartyMember", () => removePartyMember(HIKER_ID, HIKE_ID, MEMBER_ID)],
    ])("%s", (_name, change) => {
        beforeEach(() => {
            vi.mocked(updateHikePartyMember).mockReturnValue(true);
            vi.mocked(removeHikePartyMember).mockReturnValue(true);
        });

        it("throws NotFoundError when the hike does not exist", () => {
            vi.mocked(getHikeById).mockReturnValue(undefined);

            expect(change).toThrow(NotFoundError);
        });

        it("throws ForbiddenError when the hike belongs to another hiker", () => {
            vi.mocked(getHikeById).mockReturnValue(makeHike({ hikerId: OTHER_HIKER_ID }));

            expect(change).toThrow(ForbiddenError);
        });

        // Every state is covered by canChangeParty in hike-rules.unit.test.ts
        it.each([
            { state: "at its departure", now: DEPARTURE, completedAt: null },
            { state: "cancelled", now: NOW, completedAt: "2030-06-15T07:30:00Z" },
        ])("throws ConflictError when the hike is $state", ({ now, completedAt }) => {
            vi.setSystemTime(new Date(now));
            vi.mocked(getHikeById).mockReturnValue(makeHike({ completedAt }));

            expect(change).toThrow(ConflictError);
            expect(change).toThrow(NOT_BEFORE_START);
        });
    });

    describe.each([
        ["updatePartyMember", () => updatePartyMember(HIKER_ID, HIKE_ID, MEMBER_ID, NEW_DETAILS)],
        ["addPartyMember", () => addPartyMember(HIKER_ID, HIKE_ID, NEW_DETAILS)],
    ])("%s", (_name, change) => {
        it("returns the hike with the party as stored after the change", () => {
            // Stateful fake: the DAO returns whatever is stored, however many times the controller reads it
            let party = [member(MEMBER_ID, "Anna Rossi")];
            vi.mocked(getHikeById).mockImplementation(() => makeHike({ members: [...party] }));
            vi.mocked(updateHikePartyMember).mockImplementation((_hikeId, memberId, input) => {
                party = party.map((m) => m.id === memberId ? member(memberId, input.full_name, input.mobile_number) : m);
                return true;
            });
            vi.mocked(addHikePartyMember).mockImplementation((_hikeId, input) => {
                party = [...party, member(MEMBER_ID + 1, input.full_name, input.mobile_number)];
            });

            expect(change().partyMembers).toContainEqual(
                { id: expect.any(Number), fullName: "Anna Bianchi", mobileNumber: "+39 333 1234567" });
        });
    });

    describe("updatePartyMember", () => {
        it("throws NotFoundError when the member does not belong to the hike", () => {
            vi.mocked(getHikeById).mockReturnValue(makeHike());
            vi.mocked(updateHikePartyMember).mockReturnValue(false);

            expect(() => updatePartyMember(HIKER_ID, HIKE_ID, 99, NEW_DETAILS)).toThrow(NotFoundError);
        });
    });

    describe("removePartyMember", () => {
        // Stateful fake: the DAO returns whatever is stored, however many times the controller reads it
        const storeParty = (partySize: number | null, initial: HikePartyMember[]) => {
            let party = initial;
            vi.mocked(getHikeById).mockImplementation(() => makeHike({ partySize, members: [...party] }));
            vi.mocked(removeHikePartyMember).mockImplementation((_hikeId, memberId) => {
                const before = party.length;
                party = party.filter((m) => m.id !== memberId);
                return party.length < before;
            });
        };

        it("throws NotFoundError when the member does not belong to the hike", () => {
            storeParty(null, [member(MEMBER_ID, "Anna Rossi")]);

            expect(() => removePartyMember(HIKER_ID, HIKE_ID, 99)).toThrow(NotFoundError);
        });

        it("returns the hike with the remaining members and the same declared party size", () => {
            storeParty(4, [member(5, "Anna Rossi"), member(6, "Luca Verdi", "+39 333 1234567")]);

            const result = removePartyMember(HIKER_ID, HIKE_ID, 5);

            expect(result.partySize).toBe(4);
            expect(result.partyMembers).toEqual([{ id: 6, fullName: "Luca Verdi", mobileNumber: "+39 333 1234567" }]);
        });

        it("returns an empty party after removing the last known member", () => {
            storeParty(2, [member(MEMBER_ID, "Anna Rossi")]);

            expect(removePartyMember(HIKER_ID, HIKE_ID, MEMBER_ID).partyMembers).toEqual([]);
        });

        // Unlike addPartyMember, a full party does not block the change
        it("removes a member when all the declared party members already have their details", () => {
            storeParty(3, [member(5, "Anna Rossi"), member(6, "Luca Verdi")]);

            expect(() => removePartyMember(HIKER_ID, HIKE_ID, 5)).not.toThrow();
        });
    });

    describe("addPartyMember", () => {
        it("throws ConflictError when all the declared party members already have their details", () => {
            vi.mocked(getHikeById).mockReturnValue(
                makeHike({ partySize: 3, members: [member(5, "Anna Rossi"), member(6, "Luca Verdi")] }));

            expect(() => addPartyMember(HIKER_ID, HIKE_ID, NEW_DETAILS)).toThrow(ConflictError);
            expect(() => addPartyMember(HIKER_ID, HIKE_ID, NEW_DETAILS)).toThrow(PARTY_FULL);
        });

        it("accepts the details of the last declared party member", () => {
            vi.mocked(getHikeById).mockReturnValue(makeHike({ partySize: 3 }));

            expect(() => addPartyMember(HIKER_ID, HIKE_ID, NEW_DETAILS)).not.toThrow();
        });

        it("accepts any number of members when the party size is not declared", () => {
            vi.mocked(getHikeById).mockReturnValue(
                makeHike({ members: [member(5, "Anna Rossi"), member(6, "Luca Verdi"), member(7, "Sara Neri")] }));

            expect(() => addPartyMember(HIKER_ID, HIKE_ID, NEW_DETAILS)).not.toThrow();
        });
    });
});

describe("emergency details — listEmergencyDetails controller", () => {
    // NOW is 08:00: a hike is missing when it was expected back at or before 06:00
    const missingHike = (id: number, expectedReturnAt: string, overrides: Partial<ActiveHike> = {}): ActiveHike =>
        Object.assign(new ActiveHike(id, 3, "Mario Rossi", "+39 333 123 4567", "Giulia Rossi, +39 333 765 4321",
            "Viso Mozzo", "via the Chiaretto lake", ["Pian del Re", "Chiaretto lake"],
            "2030-06-14T23:00:00Z", expectedReturnAt, true, "mario.rossi@mountainhut.test", "Allergic to bees",
            3, [new HikePartyMember(id, 10, "Anna Rossi", "+39 333 000 0000"), new HikePartyMember(id, 11, "Luca Rossi", null)]),
        overrides);

    // Fake DAO honouring its contract: with `returnedBefore`, only the hikes expected back by then
    const daoHolds = (...hikes: ActiveHike[]) =>
        vi.mocked(getActiveHikes).mockImplementation((_now, returnedBefore) =>
            hikes.filter((h) => !returnedBefore || Date.parse(h.expected_return_at) <= returnedBefore.getTime()));

    it("returns an empty list when no hike is in progress", () => {
        daoHolds();

        expect(listEmergencyDetails()).toStrictEqual([]);
    });

    it("returns the route, party and emergency information of a missing hike", () => {
        daoHolds(missingHike(1, "2030-06-15T05:29:30Z"));

        expect(listEmergencyDetails()).toStrictEqual([{
            id: 1,
            hiker: {
                id: 3,
                fullname: "Mario Rossi",
                mobileNumber: "+39 333 123 4567",
                emergencyContact: "Giulia Rossi, +39 333 765 4321",
                email: "mario.rossi@mountainhut.test",
                notes: "Allergic to bees",
            },
            destination: "Viso Mozzo",
            route: "via the Chiaretto lake",
            passagePoints: ["Pian del Re", "Chiaretto lake"],
            plannedDepartureAt: "2030-06-14T23:00:00Z",
            expectedReturnAt: "2030-06-15T05:29:30Z",
            overdue: true,
            overdueMinutes: 150,
            partySize: 3,
            partyMembers: [
                { id: 10, fullName: "Anna Rossi", mobileNumber: "+39 333 000 0000" },
                { id: 11, fullName: "Luca Rossi", mobileNumber: null },
            ],
        }]);
    });

    it("returns null contacts, null party size and no members when the hiker gave none", () => {
        daoHolds(missingHike(1, "2030-06-15T05:00:00Z",
            { hiker_emergency_contact: null, hiker_notes: null, party_size: null, party_members: [] }));

        expect(listEmergencyDetails()).toMatchObject([{
            hiker: { emergencyContact: null, notes: null },
            partySize: null,
            partyMembers: [],
        }]);
    });

    it("includes a hike expected back exactly two hours ago", () => {
        daoHolds(missingHike(1, "2030-06-15T06:00:00Z"));

        expect(listEmergencyDetails()).toMatchObject([{ id: 1, overdueMinutes: 120 }]);
    });

    it("leaves out overdue hikes expected back less than two hours ago", () => {
        daoHolds(
            missingHike(1, "2030-06-15T06:00:01Z"),
            missingHike(2, "2030-06-15T07:59:59Z"),
            missingHike(3, "2030-06-15T09:00:00Z", { overdue: false }),
        );

        expect(listEmergencyDetails()).toStrictEqual([]);
    });

    it("returns only the missing hikes when some hikes in progress are not missing yet", () => {
        daoHolds(
            missingHike(1, "2030-06-15T03:00:00Z"),
            missingHike(2, "2030-06-15T05:59:59Z"),
            missingHike(3, "2030-06-15T07:00:00Z"),
        );

        expect(listEmergencyDetails().map(({ id, overdueMinutes }) => ({ id, overdueMinutes })))
            .toStrictEqual([{ id: 1, overdueMinutes: 300 }, { id: 2, overdueMinutes: 120 }]);
    });
});