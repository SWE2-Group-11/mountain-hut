import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineMenu } from "../../controllers/slot-menu-controller";
import { getSlot, updateSlotMenu } from "../../dao/slot-dao";
import { inTransaction } from "../../database/database";
import { SlotMenuDTO } from "../../models/dto/slot-menu-dto";
import { Slot } from "../../models/entities/slot";
import { NotFoundError } from "../../models/errors/notfound-error";
import { BadRequestError } from "../../models/errors/badrequest-error";

vi.mock("../../dao/slot-dao", () => ({ getSlot: vi.fn(), updateSlotMenu: vi.fn(), getPreviousMenus: vi.fn() }));
vi.mock("../../database/database", () => ({ inTransaction: vi.fn() }));

const DAY = "2030-06-15";
const START_TIME = "19:00";
const markdownMenu = "**Dinner**\n- *Polenta* with mushrooms\n  - gluten free\n- Apple strudel";

beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-06-14T12:00:00Z"));   // the day before DAY: the slot has not started
    vi.mocked(inTransaction).mockImplementation((callback) => callback());
    vi.mocked(getSlot).mockReturnValue(new Slot(DAY, START_TIME, 90, null));
});

afterEach(() => vi.useRealTimers());

describe("PUT /slots/menu — defineMenu controller", () => {
    it.each([markdownMenu, null])("maps the updated slot to a SlotMenuDTO (menu: %j)", (menu) => {
        vi.mocked(updateSlotMenu).mockReturnValue(new Slot(DAY, START_TIME, 90, menu));

        const result = defineMenu({ date: DAY, startTime: START_TIME, menu });

        // Strict: duration must not leak into the response
        expect(result).toStrictEqual(new SlotMenuDTO(DAY, START_TIME, menu));
    });

    it("throws NotFoundError when the slot does not exist", () => {
        vi.mocked(getSlot).mockReturnValue(null);

        expect(() => defineMenu({ date: DAY, startTime: "07:00", menu: markdownMenu })).toThrow(NotFoundError);
    });
    
    it("throws BadRequestError when the slot has already started", () => {
        vi.setSystemTime(new Date("2030-06-15T17:00:00Z"));   // 19:00 in Rome: the slot starts now

        expect(() => defineMenu({ date: DAY, startTime: START_TIME, menu: markdownMenu })).toThrow(BadRequestError);
    });
});