import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { app } from "../../app";
import { dayFromToday, ALPINE_MENU, DINNER_MENU, EMPLOYEE, loginAs, MARIO, resetTestDatabase, WARDEN } from "../helpers";

/*
 * MH-10 Define menus: PUT /slots/menu and GET /slots/menus - integration tests.
 * Access by role, validation of the body and query, and the menu rules: set, replace, remove,
 * stored as sent (Markdown, not trimmed), and the reusable menus (distinct, most recent first, filtered, limited).
 * Seed: tomorrow 12:00 and 13:00 have ALPINE_MENU, tomorrow 19:30 DINNER_MENU, the day after 12:00 no menu.
 */

const MENU_URL = "/api/v1/slots/menu";
const MENUS_URL = "/api/v1/slots/menus";
const SLOTS_URL = "/api/v1/slots";

const NEW_MENU = { date: dayFromToday(1), startTime: "13:00", menu: "**Soup of the day**" };
// Seeded menus, most recently used first: DINNER_MENU (19:30) is later than ALPINE_MENU (13:00)
const SEEDED_MENUS = [DINNER_MENU, ALPINE_MENU];

// Sessions live in the in-memory store and survive the database reset
let hiker: TestAgent;
let employee: TestAgent;
let warden: TestAgent;

/** The menu of a slot, as anyone reads it through GET /slots. */
const menuOf = async (date: string, startTime: string): Promise<string | null> => {
    const res = await request(app).get(SLOTS_URL).query({ date });
    return res.body.find((slot: { start_time: string }) => slot.start_time === startTime).menu;
};

const menuOfTomorrowAt13 = (): Promise<string | null> => menuOf(dayFromToday(1), "13:00");

/** Creates a one-hour slot through the API and sets its menu. */
const createSlotWithMenu = async (date: string, startTime: string, endTime: string, menu: string): Promise<void> => {
    const created = await employee.post(SLOTS_URL).send({ date, startTime, endTime, tables: [{ tableNumber: 1, seats: 4 }] });
    expect(created.status).toBe(201);
    const set = await employee.put(MENU_URL).send({ date, startTime, menu });
    expect(set.status).toBe(200);
};

const expectBadRequest = (res: request.Response): void => {
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 400, name: expect.any(String), message: expect.any(String) });
};

beforeAll(async () => {
    resetTestDatabase();
    hiker = await loginAs(MARIO);
    employee = await loginAs(EMPLOYEE);
    warden = await loginAs(WARDEN);
});

beforeEach(() => {
    resetTestDatabase();
});

describe("PUT /api/v1/slots/menu - access by role", () => {
    it("a visitor gets 401 and the menu is unchanged", async () => {
        const res = await request(app).put(MENU_URL).send(NEW_MENU);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
        expect(await menuOfTomorrowAt13()).toBe(ALPINE_MENU);
    });

    it("a hiker gets 403 and the menu is unchanged", async () => {
        const res = await hiker.put(MENU_URL).send(NEW_MENU);

        expect(res.status).toBe(403);
        expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
        expect(await menuOfTomorrowAt13()).toBe(ALPINE_MENU);
    });

    it("an employee sets the menu of the slot", async () => {
        const res = await employee.put(MENU_URL).send(NEW_MENU);

        expect(res.status).toBe(200);
        expect(res.body).toEqual(NEW_MENU);
        expect(await menuOfTomorrowAt13()).toBe(NEW_MENU.menu);
    });

    it("a warden sets the menu of the slot", async () => {
        const res = await warden.put(MENU_URL).send(NEW_MENU);

        expect(res.status).toBe(200);
        expect(res.body).toEqual(NEW_MENU);
        expect(await menuOfTomorrowAt13()).toBe(NEW_MENU.menu);
    });
});

describe("PUT /api/v1/slots/menu - validation", () => {
    const { date: _date, ...withoutDate } = NEW_MENU;
    const { startTime: _startTime, ...withoutStartTime } = NEW_MENU;
    const { menu: _menu, ...withoutMenu } = NEW_MENU;

    it.each([
        ["date is missing", withoutDate],
        ["date is not YYYY-MM-DD", { ...NEW_MENU, date: dayFromToday(1).replaceAll("-", "/") }],
        ["date is not a real date", { ...NEW_MENU, date: "2026-02-30" }],
        ["startTime is missing", withoutStartTime],
        ["startTime is not HH:mm", { ...NEW_MENU, startTime: "13.00" }],
        ["menu is missing", withoutMenu],
        ["menu is blank (spaces only)", { ...NEW_MENU, menu: "   " }],
        ["menu is longer than 5000 characters", { ...NEW_MENU, menu: "a".repeat(5001) }],
    ])("rejects the request when %s and the menu is unchanged", async (_case, body) => {
        const res = await employee.put(MENU_URL).send(body);

        expectBadRequest(res);
        expect(await menuOfTomorrowAt13()).toBe(ALPINE_MENU);
    });

    it("accepts a menu of exactly 5000 characters", async () => {
        const menu = "a".repeat(5000);

        const res = await employee.put(MENU_URL).send({ ...NEW_MENU, menu });

        expect(res.status).toBe(200);
        expect(await menuOfTomorrowAt13()).toBe(menu);
    });
});

describe("PUT /api/v1/slots/menu - behaviour", () => {
    it("returns 404 for a slot that does not exist and changes nothing", async () => {
        const res = await employee.put(MENU_URL).send({ ...NEW_MENU, startTime: "15:00" });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ code: 404, name: expect.any(String), message: expect.any(String) });
        expect((await employee.get(MENUS_URL)).body).toEqual(SEEDED_MENUS);
    });

    it("removes the menu when menu is null", async () => {
        const res = await employee.put(MENU_URL).send({ ...NEW_MENU, menu: null });

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ ...NEW_MENU, menu: null });
        expect(await menuOfTomorrowAt13()).toBeNull();
    });

    it("stores the menu as sent, without trimming leading spaces", async () => {
        const menu = "  - indented item\n";

        await employee.put(MENU_URL).send({ ...NEW_MENU, menu });

        expect(await menuOfTomorrowAt13()).toBe(menu);
    });

    it("keeps the Markdown as-is", async () => {
        const menu = "**Lunch**\n- *Soup*\n  - with bread\n- Cake";

        await employee.put(MENU_URL).send({ ...NEW_MENU, menu });

        expect(await menuOfTomorrowAt13()).toBe(menu);
    });

    it("changing the menu of one slot leaves another slot with the same menu unchanged", async () => {
        // Tomorrow 12:00 and 13:00 share ALPINE_MENU
        await employee.put(MENU_URL).send(NEW_MENU);

        expect(await menuOfTomorrowAt13()).toBe(NEW_MENU.menu);
        expect(await menuOf(dayFromToday(1), "12:00")).toBe(ALPINE_MENU);
    });
});

describe("GET /api/v1/slots/menus - access by role", () => {
    it("a visitor gets 401", async () => {
        const res = await request(app).get(MENUS_URL);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({ code: 401, name: expect.any(String), message: expect.any(String) });
    });

    it("a hiker gets 403", async () => {
        const res = await hiker.get(MENUS_URL);

        expect(res.status).toBe(403);
        expect(res.body).toEqual({ code: 403, name: expect.any(String), message: expect.any(String) });
    });

    it("an employee gets the menus already used", async () => {
        const res = await employee.get(MENUS_URL);

        expect(res.status).toBe(200);
        expect(res.body).toEqual(SEEDED_MENUS);
    });

    it("a warden gets the menus already used", async () => {
        const res = await warden.get(MENUS_URL);

        expect(res.status).toBe(200);
        expect(res.body).toEqual(SEEDED_MENUS);
    });
});

describe("GET /api/v1/slots/menus - validation", () => {
    it.each([
        ["limit is 0", { limit: 0 }],
        ["limit is above 100", { limit: 101 }],
        ["limit is not an integer", { limit: 2.5 }],
        ["from is not YYYY-MM-DD", { from: dayFromToday(1).replaceAll("-", "/") }],
        ["from is not a real date", { from: "2026-02-30" }],
        ["to is not YYYY-MM-DD", { to: dayFromToday(1).replaceAll("-", "/") }],
        ["to is not a real date", { to: "2026-02-30" }],
        ["from is after to", { from: dayFromToday(2), to: dayFromToday(1) }],
    ])("rejects the request when %s", async (_case, query) => {
        expectBadRequest(await employee.get(MENUS_URL).query(query));
    });
});

describe("GET /api/v1/slots/menus - behaviour", () => {
    it("returns each identical menu once, most recently used first", async () => {
        // ALPINE_MENU is now also used after DINNER_MENU, so it becomes the most recent
        await createSlotWithMenu(dayFromToday(3), "12:00", "13:00", ALPINE_MENU);

        const res = await employee.get(MENUS_URL);

        expect(res.body).toEqual([ALPINE_MENU, DINNER_MENU]);
    });

    it("returns at most 20 menus by default", async () => {
        const menus = Array.from({ length: 21 }, (_, i) => `Menu ${i}`);
        for (const [i, menu] of menus.entries()) {
            await createSlotWithMenu(dayFromToday(10 + i), "12:00", "13:00", menu);
        }

        const res = await employee.get(MENUS_URL);

        expect(res.body).toEqual(menus.slice(1).reverse());
    });

    it("honours an explicit limit", async () => {
        const res = await employee.get(MENUS_URL).query({ limit: 1 });

        expect(res.body).toEqual([DINNER_MENU]);
    });

    it("returns only the menus of slots between from and to", async () => {
        await createSlotWithMenu(dayFromToday(3), "12:00", "13:00", "Later menu");

        const from = await employee.get(MENUS_URL).query({ from: dayFromToday(2) });
        const to = await employee.get(MENUS_URL).query({ to: dayFromToday(2) });
        const between = await employee.get(MENUS_URL).query({ from: dayFromToday(3), to: dayFromToday(3) });

        expect(from.body).toEqual(["Later menu"]);
        expect(to.body).toEqual(SEEDED_MENUS);
        expect(between.body).toEqual(["Later menu"]);
    });

    it("returns [] when no menu exists", async () => {
        for (const startTime of ["12:00", "13:00", "19:30"]) {
            await employee.put(MENU_URL).send({ date: dayFromToday(1), startTime, menu: null });
        }

        const res = await employee.get(MENUS_URL);

        expect(res.status).toBe(200);
        expect(res.body).toEqual([]);
    });
});
