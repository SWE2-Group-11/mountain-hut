import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request, { type Response } from "supertest";
import { app } from "../../app";
import type { RegisteredHikeResponseDTO } from "../../models/dto/hike-dto";
import { toTimestamp } from "../../services/date-service";
import {
    resetTestDatabase, loginAs, createHikerWithoutBookings, errorBody,
    LAURA, EMPLOYEE, WARDEN, NEW_HIKER,
} from "../helpers";
import { loginHikerWhoMustChangePassword, type Agent } from "../hike-test-helpers";

/*
 * Register party members (story MH-23) - integration tests.
 * Requirement: a hiker provides the number and the details of the people in the party, so the hut
 * knows who is taking part in the hike.
 * Clarifications: the party size may be omitted (MH-20); details may be given for only some of the
 * members; each known member has a name and surname and an optional phone number; the party can be
 * provided and updated until the hike starts.
 *
 * Endpoints: POST /hikes (party given at registration), POST /hikes/:hikeId/party-members (add),
 * PUT /hikes/:hikeId/party-members/:memberId (edit), DELETE /hikes/:hikeId/party-members/:memberId (remove).
 *
 * The clock is not faked, except to register a hike that has already departed: the API registers
 * only future hikes, so the JavaScript clock is moved before the departure for that request only.
 */

// The hiker who must change the password is created by a staff booking, which emails the password
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const HIKES_URL = "/api/v1/hikes";
const membersUrl = (hikeId: number | string) => `${HIKES_URL}/${hikeId}/party-members`;
const memberUrl = (hikeId: number | string, memberId: number | string) => `${membersUrl(hikeId)}/${memberId}`;

const HOUR_MS = 60 * 60 * 1000;
const MISSING_ID = 999;

/** A UTC timestamp in the API format, `hours` from now (negative for the past). */
const at = (hours: number): string => toTimestamp(new Date(Date.now() + hours * HOUR_MS));

const LUCA = { fullName: "Luca Neri", mobileNumber: "+39 333 3030303" };
const ANNA = { fullName: "Anna Neri" };
const PIETRO = { fullName: "Pietro Bianchi", mobileNumber: "+39 333 5050505" };

// A party of 4 (the hiker included) with two known members: there is room for one more
const PARTY = { partySize: 4, partyMembers: [LUCA, ANNA] };

type Party = { partySize?: number; partyMembers?: object[] };

/** A valid registration from `departure` to `back`, in hours from now, with the given party fields. */
const hikeRequest = (departure: number, back: number, party: Party = {}) => ({
    destination: "Monte Granero",
    route: "along the ridge from the hut",
    passagePoints: ["Pian del Re"],
    plannedDepartureAt: at(departure),
    expectedReturnAt: at(back),
    ...party,
});

/** Registers a hike through the API and returns it as created. */
const register = async (agent: Agent, body: object): Promise<RegisteredHikeResponseDTO> => {
    const res = await agent.post(HIKES_URL).send(body);
    expect(res.status).toBe(201);
    return res.body;
};

/** Registers a hike from `departure` to `back` hours from now with the given party (default PARTY). */
const registerPartyHike = (agent: Agent, departure = 24, back = 30, party: Party = PARTY) =>
    register(agent, hikeRequest(departure, back, party));

/**
 * Registers a hike with PARTY that departed `departure` hours from now (negative): the clock is moved
 * to one hour before the departure for the registration, then restored.
 */
const registerDepartedPartyHike = async (agent: Agent, departure: number, back: number) => {
    const body = hikeRequest(departure, back, PARTY);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + (departure - 1) * HOUR_MS);
    const hike = await register(agent, body);
    vi.useRealTimers();
    return hike;
};

/** The party of a hike, as GET /hikes shows it to its hiker. */
const partyOf = async (agent: Agent, hikeId: number) => {
    const hike = (await agent.get(HIKES_URL)).body.find((h: { id: number }) => h.id === hikeId);
    return { partySize: hike.partySize, partyMembers: hike.partyMembers };
};

/** The party fields of a hike returned by the API. */
const partyFields = ({ partySize, partyMembers }: RegisteredHikeResponseDTO) => ({ partySize, partyMembers });

/** The hikes whose party can no longer change, each with PARTY. */
const CLOSED_HIKES: [string, (agent: Agent) => Promise<RegisteredHikeResponseDTO>][] = [
    ["has started", (agent) => registerDepartedPartyHike(agent, -1, 5)],
    ["is overdue", (agent) => registerDepartedPartyHike(agent, -7, -1)],
    ["is completed", async (agent) => {
        const hike = await registerDepartedPartyHike(agent, -1, 5);
        expect((await agent.post(`${HIKES_URL}/${hike.id}/completion`).send({ action: "confirm_return" })).status).toBe(200);
        return hike;
    }],
    ["is cancelled", async (agent) => {
        const hike = await registerPartyHike(agent);
        expect((await agent.post(`${HIKES_URL}/${hike.id}/completion`).send({ action: "cancel" })).status).toBe(200);
        return hike;
    }],
];

describe("Register party members (MH-23)", () => {
    let hiker: Agent;
    let laura: Agent;
    let employee: Agent;
    let warden: Agent;

    // Each role logs in once: sessions live in memory and survive the reset before each test.
    // NEW_HIKER has no hikes in the seed, so it can register any hike.
    beforeAll(async () => {
        resetTestDatabase();
        createHikerWithoutBookings();
        hiker = await loginAs(NEW_HIKER);
        laura = await loginAs(LAURA);
        employee = await loginAs(EMPLOYEE);
        warden = await loginAs(WARDEN);
    });

    beforeEach(() => {
        resetTestDatabase();
        createHikerWithoutBookings();
    });

    afterEach(() => vi.useRealTimers());

    /**
     * The access tests of a party endpoint: only the hiker who registered the hike may change its party.
     * `send` makes the request for the hike, on its first known member when the endpoint needs one.
     */
    const describeAccess = (send: (agent: Agent, hikeId: number, memberId: number) => Promise<Response>) =>
        describe("access", () => {
            const sendOnHike = (agent: Agent, hike: RegisteredHikeResponseDTO) =>
                send(agent, hike.id, hike.partyMembers[0].id);

            it("answers 401 to a visitor and leaves the party unchanged", async () => {
                const hike = await registerPartyHike(hiker);

                const res = await sendOnHike(request(app), hike);

                expect(res.status).toBe(401);
                expect(res.body).toEqual(errorBody(401));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
            });

            it.each([["employee", () => employee], ["warden", () => warden]])(
                "answers 403 to the %s and leaves the party unchanged",
                async (_role, agent) => {
                    const hike = await registerPartyHike(hiker);

                    const res = await sendOnHike(agent(), hike);

                    expect(res.status).toBe(403);
                    expect(res.body).toEqual(errorBody(403));
                    expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
                },
            );

            it("answers 403 to a hiker who did not register the hike and leaves the party unchanged", async () => {
                const hike = await registerPartyHike(hiker);

                const res = await sendOnHike(laura, hike);

                expect(res.status).toBe(403);
                expect(res.body).toEqual(errorBody(403));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
            });

            it("answers 403 to a hiker who must change the password", async () => {
                // The account is created by a staff booking in "registered" mode, after the reset that deletes it
                const newHiker = await loginHikerWhoMustChangePassword(employee);

                // The hike does not exist: without the password-change guard the answer would be 404
                const res = await send(newHiker, MISSING_ID, MISSING_ID);

                expect(res.status).toBe(403);
                expect(res.body).toEqual(errorBody(403));
            });
        });

    describe("POST /api/v1/hikes with a party", () => {
        it("registers the party size and the known members, with their ids and an optional phone number", async () => {
            const res = await hiker.post(HIKES_URL).send(hikeRequest(24, 30, PARTY));

            expect(res.status).toBe(201);
            expect(partyFields(res.body)).toEqual({
                partySize: 4,
                partyMembers: [
                    { id: expect.any(Number), ...LUCA },
                    { id: expect.any(Number), ...ANNA, mobileNumber: null },
                ],
            });
            expect(res.body.partyMembers[0].id).not.toBe(res.body.partyMembers[1].id);
            expect(await partyOf(hiker, res.body.id)).toEqual(partyFields(res.body));
        });

        it.each([
            ["details of only some of the members", { partySize: 4, partyMembers: [LUCA] }],
            ["a party size and no details", { partySize: 3 }],
            ["all the other members of the party (party size - 1)", { partySize: 3, partyMembers: [LUCA, ANNA] }],
            ["a party of one, the hiker alone", { partySize: 1, partyMembers: [] }],
            ["members but no party size, which is unknown", { partyMembers: [LUCA, ANNA, PIETRO] }],
        ])("registers a hike with %s", async (_case, party) => {
            const res = await hiker.post(HIKES_URL).send(hikeRequest(24, 30, party));

            expect(res.status).toBe(201);
            const expected = {
                partySize: party.partySize ?? null,
                partyMembers: (party.partyMembers ?? []).map((m) => ({ id: expect.any(Number), mobileNumber: null, ...m })),
            };
            expect(partyFields(res.body)).toEqual(expected);
            expect(await partyOf(hiker, res.body.id)).toEqual(expected);
        });

        it.each([
            ["a party size of 0", { partySize: 0 }],
            ["a party size that is not an integer", { partySize: 2.5 }],
            ["a member without fullName", { partyMembers: [{ mobileNumber: LUCA.mobileNumber }] }],
            ["a member with a blank fullName", { partyMembers: [{ fullName: "   " }] }],
            ["a member with a blank mobileNumber", { partyMembers: [{ ...LUCA, mobileNumber: "   " }] }],
            ["more members than the party size allows (party size - 1)", { partySize: 2, partyMembers: [LUCA, ANNA] }],
            ["a new member in a party of one", { partySize: 1, partyMembers: [LUCA] }],
        ])("answers 400 to %s and saves nothing", async (_case, party) => {
            const res = await hiker.post(HIKES_URL).send(hikeRequest(24, 30, party));

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
            expect((await hiker.get(HIKES_URL)).body).toEqual([]);
        });
    });

    describe("POST /api/v1/hikes/:hikeId/party-members", () => {
        describeAccess((agent, hikeId) => agent.post(membersUrl(hikeId)).send(PIETRO));

        describe("adding a member", () => {
            it("adds the member after the others and returns the hike with its party", async () => {
                const hike = await registerPartyHike(hiker);

                const res = await hiker.post(membersUrl(hike.id)).send(PIETRO);

                expect(res.status).toBe(201);
                expect(res.body).toEqual({
                    ...hike,
                    partyMembers: [...hike.partyMembers, { id: expect.any(Number), ...PIETRO }],
                });
                expect(hike.partyMembers.map((m) => m.id)).not.toContain(res.body.partyMembers[2].id);
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(res.body));
            });

            it.each([
                ["omitted", { fullName: PIETRO.fullName }],
                ["null", { fullName: PIETRO.fullName, mobileNumber: null }],
            ])("adds a member without a phone number (%s)", async (_case, member) => {
                const hike = await registerPartyHike(hiker);

                const res = await hiker.post(membersUrl(hike.id)).send(member);

                expect(res.status).toBe(201);
                expect(res.body.partyMembers[2]).toEqual({ id: expect.any(Number), fullName: PIETRO.fullName, mobileNumber: null });
            });

            it("adds members without limit when the party size is not declared", async () => {
                const hike = await registerPartyHike(hiker, 24, 30, { partyMembers: [LUCA, ANNA] });

                const res = await hiker.post(membersUrl(hike.id)).send(PIETRO);

                expect(res.status).toBe(201);
                expect(res.body.partySize).toBeNull();
                expect(res.body.partyMembers).toHaveLength(3);
            });

            it("adds the first member to a hike registered without a party", async () => {
                const hike = await register(hiker, hikeRequest(24, 30));

                const res = await hiker.post(membersUrl(hike.id)).send(LUCA);

                expect(res.status).toBe(201);
                expect(partyFields(res.body)).toEqual({ partySize: null, partyMembers: [{ id: expect.any(Number), ...LUCA }] });
            });
        });

        describe("validation", () => {
            it.each([
                ["fullName missing", { mobileNumber: PIETRO.mobileNumber }],
                ["fullName blank", { ...PIETRO, fullName: "   " }],
                ["mobileNumber blank", { ...PIETRO, mobileNumber: "   " }],
            ])("answers 400 with %s and leaves the party unchanged", async (_case, body) => {
                const hike = await registerPartyHike(hiker);

                const res = await hiker.post(membersUrl(hike.id)).send(body);

                expect(res.status).toBe(400);
                expect(res.body).toEqual(errorBody(400));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
            });

            it.each([["0"], ["1.5"]])("answers 400 to the hikeId %s", async (hikeId) => {
                const res = await hiker.post(membersUrl(hikeId)).send(PIETRO);

                expect(res.status).toBe(400);
                expect(res.body).toEqual(errorBody(400));
            });
        });

        describe("refusals", () => {
            it("answers 404 when the hike does not exist", async () => {
                const res = await hiker.post(membersUrl(MISSING_ID)).send(PIETRO);

                expect(res.status).toBe(404);
                expect(res.body).toEqual(errorBody(404));
            });

            it.each([
                ["all the other members already have their details", { partySize: 3, partyMembers: [LUCA, ANNA] }],
                ["the hiker is alone (party of one)", { partySize: 1 }],
            ])("answers 409 when %s and leaves the party unchanged", async (_case, party) => {
                const hike = await registerPartyHike(hiker, 24, 30, party);

                const res = await hiker.post(membersUrl(hike.id)).send(PIETRO);

                expect(res.status).toBe(409);
                expect(res.body).toEqual(errorBody(409));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
            });

            it.each(CLOSED_HIKES)("answers 409 when the hike %s and leaves the party unchanged", async (_case, closedHike) => {
                const hike = await closedHike(hiker);

                const res = await hiker.post(membersUrl(hike.id)).send(PIETRO);

                expect(res.status).toBe(409);
                expect(res.body).toEqual(errorBody(409));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
            });
        });
    });

    describe("PUT /api/v1/hikes/:hikeId/party-members/:memberId", () => {
        describeAccess((agent, hikeId, memberId) => agent.put(memberUrl(hikeId, memberId)).send(PIETRO));

        describe("editing a member", () => {
            it("replaces the details of the member only and returns the hike with its party", async () => {
                const hike = await registerPartyHike(hiker);
                const [luca, anna] = hike.partyMembers;

                const res = await hiker.put(memberUrl(hike.id, luca.id)).send(PIETRO);

                expect(res.status).toBe(200);
                // Same id and position, the other member and the party size unchanged
                expect(res.body).toEqual({ ...hike, partyMembers: [{ id: luca.id, ...PIETRO }, anna] });
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(res.body));
            });

            it("adds a phone number to a member who had none", async () => {
                const hike = await registerPartyHike(hiker);
                const [luca, anna] = hike.partyMembers;
                const withPhone = { fullName: ANNA.fullName, mobileNumber: "+39 333 6060606" };

                const res = await hiker.put(memberUrl(hike.id, anna.id)).send(withPhone);

                expect(res.status).toBe(200);
                expect(res.body.partyMembers).toEqual([luca, { id: anna.id, ...withPhone }]);
            });

            it.each([
                ["omitted", { fullName: LUCA.fullName }],
                ["null", { fullName: LUCA.fullName, mobileNumber: null }],
            ])("removes the phone number when it is %s", async (_case, body) => {
                const hike = await registerPartyHike(hiker);
                const [luca, anna] = hike.partyMembers;

                const res = await hiker.put(memberUrl(hike.id, luca.id)).send(body);

                expect(res.status).toBe(200);
                expect(res.body.partyMembers).toEqual([{ id: luca.id, fullName: LUCA.fullName, mobileNumber: null }, anna]);
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(res.body));
            });

            it("edits a member of a full party", async () => {
                const hike = await registerPartyHike(hiker, 24, 30, { partySize: 3, partyMembers: [LUCA, ANNA] });

                const res = await hiker.put(memberUrl(hike.id, hike.partyMembers[1].id)).send(PIETRO);

                expect(res.status).toBe(200);
                expect(res.body.partyMembers).toEqual([hike.partyMembers[0], { id: hike.partyMembers[1].id, ...PIETRO }]);
            });
        });

        describe("validation", () => {
            it.each([
                ["fullName missing", { mobileNumber: PIETRO.mobileNumber }],
                ["fullName blank", { ...PIETRO, fullName: "   " }],
                ["mobileNumber blank", { ...PIETRO, mobileNumber: "   " }],
            ])("answers 400 with %s and leaves the member unchanged", async (_case, body) => {
                const hike = await registerPartyHike(hiker);

                const res = await hiker.put(memberUrl(hike.id, hike.partyMembers[0].id)).send(body);

                expect(res.status).toBe(400);
                expect(res.body).toEqual(errorBody(400));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
            });

            it("answers 400 to a malformed JSON body", async () => {
                const hike = await registerPartyHike(hiker);

                const res = await hiker.put(memberUrl(hike.id, hike.partyMembers[0].id))
                    .set("Content-Type", "application/json")
                    .send('{"fullName": ');

                expect(res.status).toBe(400);
                expect(res.body).toEqual(errorBody(400));
            });

            it.each([
                ["hikeId 0", "0", "1"],
                ["hikeId 1.5", "1.5", "1"],
                ["memberId 0", "1", "0"],
                ["memberId 1.5", "1", "1.5"],
            ])("answers 400 to the %s", async (_case, hikeId, memberId) => {
                const res = await hiker.put(memberUrl(hikeId, memberId)).send(PIETRO);

                expect(res.status).toBe(400);
                expect(res.body).toEqual(errorBody(400));
            });
        });

        describe("refusals", () => {
            it("answers 404 when the hike does not exist", async () => {
                const res = await hiker.put(memberUrl(MISSING_ID, 1)).send(PIETRO);

                expect(res.status).toBe(404);
                expect(res.body).toEqual(errorBody(404));
            });

            it("answers 404 when the member does not exist", async () => {
                const hike = await registerPartyHike(hiker);

                const res = await hiker.put(memberUrl(hike.id, MISSING_ID)).send(PIETRO);

                expect(res.status).toBe(404);
                expect(res.body).toEqual(errorBody(404));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
            });

            it("answers 404 when the member belongs to another hike of the hiker and leaves both unchanged", async () => {
                const hike = await registerPartyHike(hiker);
                const other = await registerPartyHike(hiker, 48, 54, { partyMembers: [ANNA] });

                const res = await hiker.put(memberUrl(hike.id, other.partyMembers[0].id)).send(PIETRO);

                expect(res.status).toBe(404);
                expect(res.body).toEqual(errorBody(404));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
                expect(await partyOf(hiker, other.id)).toEqual(partyFields(other));
            });

            it.each(CLOSED_HIKES)("answers 409 when the hike %s and leaves the member unchanged", async (_case, closedHike) => {
                const hike = await closedHike(hiker);

                const res = await hiker.put(memberUrl(hike.id, hike.partyMembers[0].id)).send(PIETRO);

                expect(res.status).toBe(409);
                expect(res.body).toEqual(errorBody(409));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
            });
        });
    });

    describe("DELETE /api/v1/hikes/:hikeId/party-members/:memberId", () => {
        describeAccess((agent, hikeId, memberId) => agent.delete(memberUrl(hikeId, memberId)));

        describe("removing a member", () => {
            it("removes the member, keeps the others and the declared party size, and returns the hike", async () => {
                const hike = await registerPartyHike(hiker);
                const [luca, anna] = hike.partyMembers;

                const res = await hiker.delete(memberUrl(hike.id, luca.id));

                expect(res.status).toBe(200);
                expect(res.body).toEqual({ ...hike, partySize: 4, partyMembers: [anna] });
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(res.body));
            });

            it("removes the last known member", async () => {
                const hike = await registerPartyHike(hiker, 24, 30, { partyMembers: [LUCA] });

                const res = await hiker.delete(memberUrl(hike.id, hike.partyMembers[0].id));

                expect(res.status).toBe(200);
                expect(partyFields(res.body)).toEqual({ partySize: null, partyMembers: [] });
            });

            it("frees a place in a full party for another member", async () => {
                const hike = await registerPartyHike(hiker, 24, 30, { partySize: 3, partyMembers: [LUCA, ANNA] });
                expect((await hiker.delete(memberUrl(hike.id, hike.partyMembers[0].id))).status).toBe(200);

                const res = await hiker.post(membersUrl(hike.id)).send(PIETRO);

                expect(res.status).toBe(201);
                expect(res.body.partyMembers).toEqual([hike.partyMembers[1], { id: expect.any(Number), ...PIETRO }]);
            });
        });

        describe("validation", () => {
            it.each([
                ["hikeId 0", "0", "1"],
                ["hikeId 1.5", "1.5", "1"],
                ["memberId 0", "1", "0"],
                ["memberId 1.5", "1", "1.5"],
            ])("answers 400 to the %s", async (_case, hikeId, memberId) => {
                const res = await hiker.delete(memberUrl(hikeId, memberId));

                expect(res.status).toBe(400);
                expect(res.body).toEqual(errorBody(400));
            });
        });

        describe("refusals", () => {
            it("answers 404 when the hike does not exist", async () => {
                const res = await hiker.delete(memberUrl(MISSING_ID, 1));

                expect(res.status).toBe(404);
                expect(res.body).toEqual(errorBody(404));
            });

            it("answers 404 when the member does not exist", async () => {
                const hike = await registerPartyHike(hiker);

                const res = await hiker.delete(memberUrl(hike.id, MISSING_ID));

                expect(res.status).toBe(404);
                expect(res.body).toEqual(errorBody(404));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
            });

            it("answers 404 when the member has already been removed", async () => {
                const hike = await registerPartyHike(hiker);
                const url = memberUrl(hike.id, hike.partyMembers[0].id);
                expect((await hiker.delete(url)).status).toBe(200);

                const res = await hiker.delete(url);

                expect(res.status).toBe(404);
                expect(res.body).toEqual(errorBody(404));
                expect((await partyOf(hiker, hike.id)).partyMembers).toEqual([hike.partyMembers[1]]);
            });

            it("answers 404 when the member belongs to another hike of the hiker and leaves both unchanged", async () => {
                const hike = await registerPartyHike(hiker);
                const other = await registerPartyHike(hiker, 48, 54, { partyMembers: [ANNA] });

                const res = await hiker.delete(memberUrl(hike.id, other.partyMembers[0].id));

                expect(res.status).toBe(404);
                expect(res.body).toEqual(errorBody(404));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
                expect(await partyOf(hiker, other.id)).toEqual(partyFields(other));
            });

            it.each(CLOSED_HIKES)("answers 409 when the hike %s and leaves the party unchanged", async (_case, closedHike) => {
                const hike = await closedHike(hiker);

                const res = await hiker.delete(memberUrl(hike.id, hike.partyMembers[0].id));

                expect(res.status).toBe(409);
                expect(res.body).toEqual(errorBody(409));
                expect(await partyOf(hiker, hike.id)).toEqual(partyFields(hike));
            });
        });
    });
});
