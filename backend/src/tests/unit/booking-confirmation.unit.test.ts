import { describe, expect, it, vi } from "vitest";
import { formatSlot } from "../../notifications/booking-confirmation";
import { renderBookingConfirmation } from "../../notifications/booking-confirmation-template";
import type { BookingConfirmationData } from "../../notifications/booking-confirmation-template";

// formatSlot needs no database: the connection of the module is replaced
vi.mock("../../database/database", () => ({ db: {} }));

const DATA: BookingConfirmationData = {
    bookingReference: "MH-000123",
    hikerName: "Mario Rossi",
    date: "Tue 1 Dec 2026",
    slot: "13:00–14:00",
    partySize: 3,
    requirements: [],
};

describe("formatSlot", () => {
    it("computes the end time from the slot duration", () => {
        expect(formatSlot("19:30", 90)).toBe("19:30–21:00");
    });
});

describe("renderBookingConfirmation", () => {
    it("writes a party of one in the singular", () => {
        const { text, html } = renderBookingConfirmation({ ...DATA, partySize: 1 });

        expect(text).toContain("Party size: 1 person\n");
        expect(html).toContain(">1 person<");
    });

    it("escapes the hiker name in the HTML body and keeps it as typed in the plain text", () => {
        const { text, html } = renderBookingConfirmation({ ...DATA, hikerName: "<b>Eve</b> & Co" });

        expect(html).toContain("Hello &lt;b&gt;Eve&lt;/b&gt; &amp; Co,");
        expect(html).not.toContain("<b>Eve</b>");
        expect(text).toContain("Hello <b>Eve</b> & Co,");
    });
});
