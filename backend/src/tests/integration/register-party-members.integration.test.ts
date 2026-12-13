import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../../app";
import type { PartyMemberResponseDTO, RegisteredHikeResponseDTO } from "../../models/dto/hike-dto";
import { toTimestamp } from "../../services/date-service";
import { createHikerWithoutBookings, errorBody, loginAs, resetTestDatabase, NEW_HIKER } from "../helpers";
import { loginHikerWhoMustChangePassword, loginSeedRoles, type Agent } from "../hike-test-helpers";

/*
 * Register party members (story MH-23) - integration tests of PUT /hikes/:hikeId/party-members/:memberId.
 * Requirement: a hiker provides the number and details of the people in the party. Clarifications:
 * the details of only some members can be given; each member has a name and an optional phone number;
 * the details can be updated until the hike starts.
 *
 * The hikes with a party are registered through POST /hikes by NEW_HIKER, who has no other hikes.
 * New hikes are placed at least one day away from now, so the tests do not depend on how long they take.
 */
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const HIKES_URL = "/api/v1/hikes";
const memberUrl = (hikeId: number | string, memberId: number | string): string =>
    `${HIKES_URL}/${hikeId}/party-members/${memberId}`;

// No hike or party member has id 999
const MISSING_ID = 999;

/** A UTC timestamp in the API format, `hours` from now. */
const at = (hours: number): string => toTimestamp(new Date(Date.now() + hours * 60 * 60 * 1000));

const GIULIA = { fullName: "Giulia Bianchi", mobileNumber: "+39 333 1234567" };
const MARCO = { fullName: "Marco Verdi" };
const NEW_DETAILS = { fullName: "Giulia Rossi", mobileNumber: "+39 333 7654321" };

describe("PUT /api/v1/hikes/:hikeId/party-members/:memberId", () => {
    let mario: Agent;
    let hiker: Agent;
    let employee: Agent;
    let warden: Agent;

    // Each role logs in once: sessions live in memory and survive the reset before each test.
    beforeAll(async () => {
        ({ mario, employee, warden } = await loginSeedRoles());
        createHikerWithoutBookings();
        hiker = await loginAs(NEW_HIKER);
    });

    beforeEach(() => {
        resetTestDatabase();
        createHikerWithoutBookings();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    /**
     * Registers a hike of NEW_HIKER departing in `departure` hours, for a party of 4 with two known members
     * (Giulia with a phone number, Marco without).
     */
    const registerWithParty = async (departure = 24): Promise<RegisteredHikeResponseDTO> => {
        const res = await hiker.post(HIKES_URL).send({
            destination: "Monte Granero",
            route: "along the ridge from the hut",
            plannedDepartureAt: at(departure),
            expectedReturnAt: at(departure + 6),
            partySize: 4,
            partyMembers: [GIULIA, MARCO],
        });
        expect(res.status).toBe(201);
        return res.body;
    };

    /**
     * Follow-up of a refused request: the owner updates Marco, and the response still shows Giulia
     * with her registered details, so she was not changed.
     */
    const expectGiuliaUnchanged = async (hike: RegisteredHikeResponseDTO): Promise<void> => {
        const [giulia, marco] = hike.partyMembers;
        const res = await hiker.put(memberUrl(hike.id, marco.id)).send(MARCO);
        expect(res.status).toBe(200);
        expect(res.body.partyMembers).toContainEqual({ id: giulia.id, ...GIULIA });
    };

    describe("access", () => {
        it("answers 401 to a visitor and leaves the member unchanged", async () => {
            const hike = await registerWithParty();

            const res = await request(app).put(memberUrl(hike.id, hike.partyMembers[0].id)).send(NEW_DETAILS);

            expect(res.status).toBe(401);
            expect(res.body).toEqual(errorBody(401));
            await expectGiuliaUnchanged(hike);
        });

        it.each([["employee", () => employee], ["warden", () => warden]])(
            "answers 403 to the %s and leaves the member unchanged",
            async (_role, agent) => {
                const hike = await registerWithParty();

                const res = await agent().put(memberUrl(hike.id, hike.partyMembers[0].id)).send(NEW_DETAILS);

                expect(res.status).toBe(403);
                expect(res.body).toEqual(errorBody(403));
                await expectGiuliaUnchanged(hike);
            },
        );

        it("answers 403 to a hiker who must change the password, before looking up the hike", async () => {
            const newHiker = await loginHikerWhoMustChangePassword(employee);

            // The hike does not exist: without the password-change guard the answer would be 404, not 403
            const res = await newHiker.put(memberUrl(MISSING_ID, MISSING_ID)).send(NEW_DETAILS);

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
        });

        // The hiker, the only allowed role, is covered by the behaviour tests below with their own hikes.
    });

    describe("validation of the path parameters", () => {
        it.each([
            { reason: "hikeId is not positive", hikeId: "0", memberId: "1" },
            { reason: "hikeId is not an integer", hikeId: "1.5", memberId: "1" },
            { reason: "memberId is not positive", hikeId: "1", memberId: "0" },
            { reason: "memberId is not an integer", hikeId: "1", memberId: "1.5" },
        ])("answers 400 when $reason", async ({ hikeId, memberId }) => {
            const res = await hiker.put(memberUrl(hikeId, memberId)).send(NEW_DETAILS);

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
        });
    });

    describe("validation of the body", () => {
        it.each([
            { reason: "fullName is missing", body: { mobileNumber: NEW_DETAILS.mobileNumber } },
            { reason: "fullName is blank", body: { ...NEW_DETAILS, fullName: "   " } },
            { reason: "mobileNumber is blank", body: { ...NEW_DETAILS, mobileNumber: "   " } },
        ])("answers 400 when $reason and leaves the member unchanged", async ({ body }) => {
            const hike = await registerWithParty();

            const res = await hiker.put(memberUrl(hike.id, hike.partyMembers[0].id)).send(body);

            expect(res.status).toBe(400);
            expect(res.body).toEqual(errorBody(400));
            await expectGiuliaUnchanged(hike);
        });
    });

    describe("behaviour", () => {
        it("replaces the details of a member and returns the hike with its whole party", async () => {
            const hike = await registerWithParty();
            const [giulia, marco] = hike.partyMembers;

            const res = await hiker.put(memberUrl(hike.id, giulia.id)).send(NEW_DETAILS);

            expect(res.status).toBe(200);
            expect(res.body).toEqual({
                ...hike,
                partyMembers: [{ id: giulia.id, ...NEW_DETAILS }, marco],
            });
        });

        it("adds a phone number to a member registered without one", async () => {
            const hike = await registerWithParty();
            const marco = hike.partyMembers[1];
            const details = { fullName: MARCO.fullName, mobileNumber: "+39 340 1112233" };

            const res = await hiker.put(memberUrl(hike.id, marco.id)).send(details);

            expect(res.status).toBe(200);
            expect(res.body.partyMembers).toContainEqual({ id: marco.id, ...details });
        });

        it.each([
            { reason: "omitted", body: { fullName: GIULIA.fullName } },
            { reason: "null", body: { fullName: GIULIA.fullName, mobileNumber: null } },
        ])("removes the phone number of a member when it is $reason", async ({ body }) => {
            const hike = await registerWithParty();
            const giulia = hike.partyMembers[0];

            const res = await hiker.put(memberUrl(hike.id, giulia.id)).send(body);

            expect(res.status).toBe(200);
            expect(res.body.partyMembers).toContainEqual<PartyMemberResponseDTO>({
                id: giulia.id,
                fullName: GIULIA.fullName,
                mobileNumber: null,
            });
        });

        it("accepts the update one second before the departure", async () => {
            const hike = await registerWithParty();
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(Date.parse(hike.plannedDepartureAt) - 1_000);

            const res = await hiker.put(memberUrl(hike.id, hike.partyMembers[0].id)).send(NEW_DETAILS);

            expect(res.status).toBe(200);
            expect(res.body.partyMembers[0]).toEqual({ id: hike.partyMembers[0].id, ...NEW_DETAILS });
        });

        it("answers 409 at the departure, once the hike has started, and leaves the member unchanged", async () => {
            const hike = await registerWithParty();
            vi.useFakeTimers({ toFake: ["Date"] });
            vi.setSystemTime(Date.parse(hike.plannedDepartureAt));

            const res = await hiker.put(memberUrl(hike.id, hike.partyMembers[0].id)).send(NEW_DETAILS);

            expect(res.status).toBe(409);
            expect(res.body).toEqual(errorBody(409));

            vi.useRealTimers();
            await expectGiuliaUnchanged(hike);
        });

        it("answers 409 for a cancelled hike", async () => {
            const hike = await registerWithParty();
            const cancel = await hiker.post(`${HIKES_URL}/${hike.id}/completion`).send({ action: "cancel" });
            expect(cancel.status).toBe(200);

            const res = await hiker.put(memberUrl(hike.id, hike.partyMembers[0].id)).send(NEW_DETAILS);

            expect(res.status).toBe(409);
            expect(res.body).toEqual(errorBody(409));
        });

        it("answers 404 for a hike that does not exist", async () => {
            const res = await hiker.put(memberUrl(MISSING_ID, 1)).send(NEW_DETAILS);

            expect(res.status).toBe(404);
            expect(res.body).toEqual(errorBody(404));
        });

        it("answers 404 for a member that does not exist", async () => {
            const hike = await registerWithParty();

            const res = await hiker.put(memberUrl(hike.id, MISSING_ID)).send(NEW_DETAILS);

            expect(res.status).toBe(404);
            expect(res.body).toEqual(errorBody(404));
        });

        it("answers 404 for a member of another hike of the hiker and leaves it unchanged", async () => {
            const hike = await registerWithParty(24);
            const other = await registerWithParty(72);

            const res = await hiker.put(memberUrl(other.id, hike.partyMembers[0].id)).send(NEW_DETAILS);

            expect(res.status).toBe(404);
            expect(res.body).toEqual(errorBody(404));
            await expectGiuliaUnchanged(hike);
        });

        it("answers 403 for another hiker's hike and leaves the member unchanged", async () => {
            const hike = await registerWithParty();

            const res = await mario.put(memberUrl(hike.id, hike.partyMembers[0].id)).send(NEW_DETAILS);

            expect(res.status).toBe(403);
            expect(res.body).toEqual(errorBody(403));
            await expectGiuliaUnchanged(hike);
        });
    });
});
