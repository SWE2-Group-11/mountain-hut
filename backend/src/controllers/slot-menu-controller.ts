import { getPreviousMenus, getSlot, updateSlotMenu } from "../dao/slot-dao";
import { inTransaction } from "../database/database";
import { isMenuChangeOpen } from "../domain/menu-rules";
import {
    SlotMenuDTO,
    type DefineMenuRequestDTO,
    type GetReusableMenusRequestDTO,
} from "../models/dto/slot-menu-dto";
import { BadRequestError } from "../models/errors/badrequest-error";
import { NotFoundError } from "../models/errors/notfound-error";

/** Sets or removes the menu of a slot identified by its date and start time, only before the slot starts.
 * @param {DefineMenuRequestDTO} request - The request object containing the date, start time, and menu to be defined (null to remove it).
 * @returns {SlotMenuDTO} - The updated slot menu data transfer object.
 * @throws {NotFoundError} - If the slot with the specified date and start time is not found.
 * @throws {BadRequestError} - If the slot has already started.
*/
export const defineMenu = ({ date, startTime, menu }: DefineMenuRequestDTO): SlotMenuDTO => {
    const updated = inTransaction(() => {
        const slot = getSlot(date, startTime);
        if (!slot) {
            throw new NotFoundError(`Slot not found`);
        }
        if (!isMenuChangeOpen(slot.date, slot.start_time)) {
            throw new BadRequestError("The menu can be changed only before the slot starts");
        }
        // getSlot above runs in the same IMMEDIATE transaction, so the row cannot disappear here
        return updateSlotMenu(date, startTime, menu)!;
    });
    return new SlotMenuDTO(updated.date, updated.start_time, updated.menu);
};

/** Returns saved menus that can be reused as editable drafts for another slot.
 * @param {GetReusableMenusRequestDTO} request - The request object containing optional date range and limit for fetching reusable menus.
 * @returns {string[]} - An array of reusable menu strings.
*/
export const getReusableMenus = ({ from, to, limit }: GetReusableMenusRequestDTO): string[] =>
    getPreviousMenus(from ?? null, to ?? null, limit);
