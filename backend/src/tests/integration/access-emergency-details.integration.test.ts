import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../../app";
import type { AccountRegistrationRequestDTO } from "../../models/dto/account-dto";
import type { HikeResponseDTO, RegisterHikeRequestDTO, RegisteredHikeResponseDTO } from "../../models/dto/hike-dto";
import { toTimestamp } from "../../services/date-service";
import { errorBody, loginAs, PASSWORD, resetTestDatabase } from "../helpers";
import { loginSeedRoles, SEED_OVERDUE_HIKE, type Agent } from "../hike-test-helpers";

const HIKES_URL = "/api/v1/hikes";
const EMERGENCY_DETAILS_URL = `${HIKES_URL}/emergency-details`;

const registerAccount = async (input: AccountRegistrationRequestDTO) => {
    const response = await request(app).post("/api/v1/accounts").send(input);
    expect(response.status).toBe(201);
    return { id: response.body.id as number, agent: await loginAs(input.email) };
};

const registerHike = async (hiker: Agent, input: RegisterHikeRequestDTO): Promise<RegisteredHikeResponseDTO> => {
    const response = await hiker.post(HIKES_URL).send(input);
    expect(response.status).toBe(201);
    return response.body;
};

describe("GET /api/v1/hikes/emergency-details (MH-25)", () => {
    let mario: Agent;
    let laura: Agent;
    let employee: Agent;
    let warden: Agent;

    beforeAll(async () => {
        ({ mario, laura, employee, warden } = await loginSeedRoles());
    });

    beforeEach(resetTestDatabase);
    afterEach(() => vi.useRealTimers());

    it("answers 401 to a visitor", async () => {
        const response = await request(app).get(EMERGENCY_DETAILS_URL);

        expect(response.status).toBe(401);
        expect(response.body).toEqual(errorBody(401));
    });

    it.each([
        ["a hiker", () => mario],
        ["an employee", () => employee],
    ] as const)("answers 403 to %s", async (_role, agent) => {
        const response = await agent().get(EMERGENCY_DETAILS_URL);

        expect(response.status).toBe(403);
        expect(response.body).toEqual(errorBody(403));
    });

    it("lists only missing hikes with their full emergency details, earliest expected return first", async () => {
        const leader = await registerAccount({
            email: "emergency.leader@mountainhut.test",
            password: PASSWORD,
            fullname: "Giulia Neri",
            mobile_number: "+39 333 1010101",
            emergency_contact: "Ada Neri, +39 333 2020202",
            notes: "Allergic to bee stings",
        });
        const solo = await registerAccount({
            email: "emergency.solo@mountainhut.test",
            password: PASSWORD,
            fullname: "Paolo Verdi",
            mobile_number: "+39 333 4040404",
        });

        // Register while both departures are in the future, then advance only JavaScript's clock.
        // The seed uses SQLite's real clock, so the final time stays close to the reset time.
        const now = new Date(toTimestamp(new Date()));
        const secondsAgo = (seconds: number) => toTimestamp(new Date(now.getTime() - seconds * 1000));
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(secondsAgo(8 * 60 * 60)));

        const later = await registerHike(solo.agent, {
            destination: "Monte Granero",
            route: "From the hut along the ridge",
            passagePoints: [],
            plannedDepartureAt: secondsAgo(4 * 60 * 60),
            expectedReturnAt: secondsAgo(2 * 60 * 60),
            partyMembers: [],
        });
        // Register the earlier hike last so that ordering by ID would fail.
        const earlier = await registerHike(leader.agent, {
            destination: "Viso Mozzo",
            route: "Via the Chiaretto lake",
            passagePoints: ["Pian del Re", "Chiaretto lake"],
            plannedDepartureAt: secondsAgo(6 * 60 * 60),
            expectedReturnAt: secondsAgo(3 * 60 * 60 + 30),
            partySize: 4,
            partyMembers: [{ fullName: "Luca Neri", mobileNumber: "+39 333 3030303" }, { fullName: "Anna Neri" }],
        });

        vi.setSystemTime(now);
        const response = await warden.get(EMERGENCY_DETAILS_URL);

        expect(response.status).toBe(200);
        expect(response.body).toEqual([
            {
                id: earlier.id,
                destination: "Viso Mozzo",
                route: "Via the Chiaretto lake",
                passagePoints: ["Pian del Re", "Chiaretto lake"],
                plannedDepartureAt: secondsAgo(6 * 60 * 60),
                expectedReturnAt: secondsAgo(3 * 60 * 60 + 30),
                overdue: true,
                overdueMinutes: 180,
                hiker: {
                    id: leader.id,
                    fullname: "Giulia Neri",
                    mobileNumber: "+39 333 1010101",
                    email: "emergency.leader@mountainhut.test",
                    emergencyContact: "Ada Neri, +39 333 2020202",
                    notes: "Allergic to bee stings",
                },
                partySize: 4,
                partyMembers: [
                    { id: earlier.partyMembers[0].id, fullName: "Luca Neri", mobileNumber: "+39 333 3030303" },
                    { id: earlier.partyMembers[1].id, fullName: "Anna Neri", mobileNumber: null },
                ],
            },
            {
                id: later.id,
                destination: "Monte Granero",
                route: "From the hut along the ridge",
                passagePoints: [],
                plannedDepartureAt: secondsAgo(4 * 60 * 60),
                expectedReturnAt: secondsAgo(2 * 60 * 60),
                overdue: true,
                overdueMinutes: 120,
                hiker: {
                    id: solo.id,
                    fullname: "Paolo Verdi",
                    mobileNumber: "+39 333 4040404",
                    email: "emergency.solo@mountainhut.test",
                    emergencyContact: null,
                    notes: null,
                },
                partySize: null,
                partyMembers: [],
            },
        ]);
    });

    it("lists a hike from exactly two hours overdue until the hiker confirms the return", async () => {
        const hikes = await laura.get(HIKES_URL);
        expect(hikes.status).toBe(200);
        const hike = (hikes.body as HikeResponseDTO[]).find(({ id }) => id === SEED_OVERDUE_HIKE.id)!;
        const cutoff = Date.parse(hike.expectedReturnAt) + 2 * 60 * 60 * 1000;

        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(cutoff - 1000));
        const beforeCutoff = await warden.get(EMERGENCY_DETAILS_URL);
        expect(beforeCutoff.status).toBe(200);
        expect(beforeCutoff.body).toEqual([]);

        vi.setSystemTime(new Date(cutoff));
        const atCutoff = await warden.get(EMERGENCY_DETAILS_URL);
        expect(atCutoff.status).toBe(200);
        expect(atCutoff.body).toMatchObject([{ id: hike.id, overdueMinutes: 120 }]);

        const completion = await laura.post(`${HIKES_URL}/${hike.id}/completion`).send({ action: "confirm_return" });
        expect(completion.status).toBe(200);
        const afterReturn = await warden.get(EMERGENCY_DETAILS_URL);
        expect(afterReturn.status).toBe(200);
        expect(afterReturn.body).toEqual([]);
    });
});
