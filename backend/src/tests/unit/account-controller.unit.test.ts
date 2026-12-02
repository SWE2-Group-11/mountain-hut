import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerHiker } from "../../controllers/account-controller";
import { createHikerAccount } from "../../dao/account-dao";
import { AccountResponseDTO, type AccountRegistrationRequestDTO } from "../../models/dto/account-dto";
import { Hiker } from "../../models/entities/account";
import { ConflictError } from "../../models/errors/conflict-error";

/*
UNIT tests for account-controller.
Covered: registerHiker (POST /accounts). The DAO is mocked, the response mapping is the real one.
*/

vi.mock("../../dao/account-dao", () => ({ createHikerAccount: vi.fn() }));

const ACCOUNT_ID = 7;

const REQUEST: AccountRegistrationRequestDTO = {
    fullname: "Mario Rossi",
    mobile_number: "+39 333 123 4567",
    email: "mario@mountainhut.test",
    password: "secret-pass",
    notes: "Vegetarian",
    emergency_contact: "Anna Rossi +39 333 000 0000",
};

const created = (notes: string | null = REQUEST.notes!, emergency_contact: string | null = REQUEST.emergency_contact!) =>
    new Hiker(ACCOUNT_ID, REQUEST.email, "salt", "hash", false,
        REQUEST.fullname, REQUEST.mobile_number, notes, emergency_contact);

beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(createHikerAccount).mockReturnValue(created());
});

describe("POST /accounts — registerHiker controller", () => {
    it("returns the new hiker account with the password-change flag cleared", () => {
        const response = registerHiker(REQUEST);

        expect(response).toBeInstanceOf(AccountResponseDTO);
        expect(response).toEqual(new AccountResponseDTO(ACCOUNT_ID, REQUEST.email, "hiker", false));
    });

    it("returns no password data", () => {
        const response = registerHiker(REQUEST);

        expect(response).not.toHaveProperty("password");
        expect(response).not.toHaveProperty("password_salt");
        expect(response).not.toHaveProperty("password_hash");
    });

    it("throws ConflictError when the email is already registered", () => {
        vi.mocked(createHikerAccount).mockReturnValue(null);

        expect(() => registerHiker(REQUEST)).toThrow(ConflictError);
        expect(() => registerHiker(REQUEST)).toThrow("An account with this email already exists");
    });
});