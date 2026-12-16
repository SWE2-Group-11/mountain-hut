import { describe, expect, it } from "vitest";
import { canChangeParty, minutesOverdue, partyFitsSize } from "../../domain/hike-rules";
 
const DEPARTURE = "2030-06-15T09:00:00Z";
const RETURN = "2030-06-15T15:00:00Z";
 
const hike = (completedAt: string | null = null) =>
    ({ planned_departure_at: DEPARTURE, expected_return_at: RETURN, completed_at: completedAt });
 
describe("partyFitsSize", () => {
    it.each([0, 1, 50])("accepts %i members when the party size is not declared", (memberCount) => {
        expect(partyFitsSize(null, memberCount)).toBe(true);
    });
 
    // The party size counts the hiker: at most size - 1 other members
    it.each([
        { partySize: 4, memberCount: 0, fits: true },
        { partySize: 4, memberCount: 3, fits: true },
        { partySize: 4, memberCount: 4, fits: false },
        { partySize: 1, memberCount: 0, fits: true },
        { partySize: 1, memberCount: 1, fits: false },
    ])("returns $fits for $memberCount members with party size $partySize", ({ partySize, memberCount, fits }) => {
        expect(partyFitsSize(partySize, memberCount)).toBe(fits);
    });
});
 
describe("canChangeParty", () => {
    it("allows changes one second before the departure", () => {
        expect(canChangeParty(hike(), new Date("2030-06-15T08:59:59Z"))).toBe(true);
    });
 
    it.each([
        { state: "at the departure", now: DEPARTURE, completedAt: null },
        { state: "active", now: "2030-06-15T10:00:00Z", completedAt: null },
        { state: "overdue", now: "2030-06-15T16:00:00Z", completedAt: null },
        { state: "completed", now: "2030-06-15T16:00:00Z", completedAt: "2030-06-15T14:00:00Z" },
        { state: "cancelled", now: "2030-06-15T08:00:00Z", completedAt: "2030-06-15T07:30:00Z" },
    ])("forbids changes when the hike is $state", ({ now, completedAt }) => {
        expect(canChangeParty(hike(completedAt), new Date(now))).toBe(false);
    });
});
 
describe("minutesOverdue", () => {
    it.each([
        { state: "one hour before the expected return", now: "2030-06-15T14:00:00Z", minutes: 0 },
        { state: "at the expected return", now: RETURN, minutes: 0 },
        { state: "59 seconds after the expected return", now: "2030-06-15T15:00:59Z", minutes: 0 },
        { state: "one minute after the expected return", now: "2030-06-15T15:01:00Z", minutes: 1 },
        { state: "two hours and 59 seconds after the expected return", now: "2030-06-15T17:00:59Z", minutes: 120 },
        { state: "one day after the expected return", now: "2030-06-16T15:00:00Z", minutes: 1440 },
    ])("returns $minutes $state", ({ now, minutes }) => {
        expect(minutesOverdue(RETURN, new Date(now))).toBe(minutes);
    });
});