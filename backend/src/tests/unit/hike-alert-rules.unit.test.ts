import { describe, expect, it } from "vitest";
import { getDueHikeAlertHour } from "../../domain/hike-alert-rules";

const EXPECTED_RETURN = "2030-06-15T12:00:00Z";

const dueHourAt = (time: string) =>
    getDueHikeAlertHour(EXPECTED_RETURN, new Date(`2030-06-15T${time}Z`));

describe("getDueHikeAlertHour", () => {
    it("returns null until two hours after the expected return", () => {
        expect(dueHourAt("13:59:59")).toBeNull();
    });

    it.each([
        { time: "14:00:00", hour: 2 },
        { time: "14:59:59", hour: 2 },
        { time: "15:00:00", hour: 3 },
        { time: "18:00:00", hour: 6 },
        { time: "18:59:59", hour: 6 },
    ])("returns $hour at $time", ({ time, hour }) => {
        expect(dueHourAt(time)).toBe(hour);
    });

    it("returns null from seven hours after the expected return", () => {
        expect(dueHourAt("19:00:00")).toBeNull();
    });
});