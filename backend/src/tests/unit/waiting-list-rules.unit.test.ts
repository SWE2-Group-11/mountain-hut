import { describe, expect, it } from "vitest";
import { getWaitingListOfferDeadline } from "../../domain/waiting-list-rules";

/*
 * UNIT tests for the deadline of a waiting list offer: the hiker has 6 hours to accept,
 * but never later than the start of the slot. Slot times are in the hut's time zone (Europe/Rome).
 */

describe("getWaitingListOfferDeadline", () => {
    it("gives the hiker 6 hours from the offer when the slot starts later", () => {
        // Slot 19:00 in Rome is 17:00 UTC in summer
        expect(getWaitingListOfferDeadline("2030-06-15", "19:00", "2030-06-15T08:00:00Z"))
            .toBe(Date.parse("2030-06-15T14:00:00Z"));
    });

    it("ends the offer at the slot start when that comes before the 6 hours", () => {
        // Slot 12:00 in Rome is 10:00 UTC in summer
        expect(getWaitingListOfferDeadline("2030-06-15", "12:00", "2030-06-15T07:00:00Z"))
            .toBe(Date.parse("2030-06-15T10:00:00Z"));
    });

    it("reads the slot start in the hut's time zone", () => {
        // In winter Rome is UTC+1: slot 12:00 starts at 11:00 UTC
        expect(getWaitingListOfferDeadline("2030-01-15", "12:00", "2030-01-15T08:00:00Z"))
            .toBe(Date.parse("2030-01-15T11:00:00Z"));
    });
});
