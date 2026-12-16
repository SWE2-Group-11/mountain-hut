import { beforeEach, describe, expect, it, vi } from "vitest";
import { changePassword, resetPassword } from "../../controllers/account-controller";
import { getAccountById, updatePassword } from "../../dao/account-dao";
import { consumeResetToken } from "../../dao/password-reset-dao";
import {
    generatePasswordHash,
    hashResetToken,
    verifyPassword,
} from "../../services/password-service";
import { AccountResponseDTO } from "../../models/dto/account-dto";
import { Hiker, Staff } from "../../models/entities/account";
import { BadRequestError } from "../../models/errors/badrequest-error";
import { NotFoundError } from "../../models/errors/notfound-error";
import { UnauthorizedError } from "../../models/errors/unauthorized-error";

/*
UNIT tests for the controller layer of MH-171.
Covered: changePassword (PUT /accounts/current/password) and resetPassword (POST /accounts/password-reset/confirm).
The DAOs, the password service and the email are mocked; the response mapping is the real one.
*/

vi.mock("../../dao/account-dao", () => ({
    createHikerAccount: vi.fn(),
    getAccountById: vi.fn(),
    updatePassword: vi.fn(),
}));
vi.mock("../../dao/hiker-dao", () => ({ getHikerByEmail: vi.fn() }));
vi.mock("../../dao/password-reset-dao", () => ({ issueResetToken: vi.fn(), consumeResetToken: vi.fn() }));
vi.mock("../../notifications/password-reset", () => ({ notifyPasswordResetRequested: vi.fn() }));
vi.mock("../../services/password-service", () => ({
    generatePasswordHash: vi.fn(),
    generateResetToken: vi.fn(),
    hashResetToken: vi.fn(),
    verifyPassword: vi.fn(),
}));

const ACCOUNT_ID = 7;
const EMAIL = "anna.neri@mountainhut.test";
const FULL_NAME = "Anna Neri";
const CURRENT = "initial-password-from-staff";
const NEW_PASSWORD = "my-new-password";
const PLAIN_TOKEN = "plain-reset-token";
const NEW_HASH = { salt: "new-salt", hash: "new-hash" };

// A hiker account created by staff, still with its initial password
const staffCreatedHiker = (mustChange = true) =>
    new Hiker(ACCOUNT_ID, EMAIL, "salt", "hash", mustChange, FULL_NAME, "+39 333 444 5555", null, null);

beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getAccountById).mockReturnValue(staffCreatedHiker());
    vi.mocked(verifyPassword).mockReturnValue(true);
    vi.mocked(updatePassword).mockReturnValue(true);
    vi.mocked(generatePasswordHash).mockReturnValue(NEW_HASH);
    vi.mocked(hashResetToken).mockImplementation((token) => `sha256(${token})`);
});

describe("PUT /accounts/current/password — changePassword controller", () => {
    it("returns the account with must_change_password false after the first-login change", () => {
        // Why: api.json - 200 returns id, email, role and must_change_password (false)
        const response = changePassword(ACCOUNT_ID, { current_password: CURRENT, new_password: NEW_PASSWORD });

        expect(response).toBeInstanceOf(AccountResponseDTO);
        expect(response).toEqual(new AccountResponseDTO(ACCOUNT_ID, EMAIL, "hiker", false));
    });
    
    it("also works for an account that does not have to change the password", () => {
        vi.mocked(getAccountById).mockReturnValue(staffCreatedHiker(false));

        const response = changePassword(ACCOUNT_ID, { current_password: CURRENT, new_password: NEW_PASSWORD });
        
        expect(response.must_change_password).toBe(false);
    });

    it("works for a staff account with the staff role", () => {
        vi.mocked(getAccountById).mockReturnValue(new Staff(ACCOUNT_ID, EMAIL, "salt", "hash", true, "Paolo", "employee"));

        const response = changePassword(ACCOUNT_ID, { current_password: CURRENT, new_password: NEW_PASSWORD });

        expect(response).toEqual(new AccountResponseDTO(ACCOUNT_ID, EMAIL, "employee", false));
    });

    it("throws UnauthorizedError when the current password is wrong", () => {
        // Why: api.json - 401 if current_password is wrong
        vi.mocked(verifyPassword).mockReturnValue(false);

        expect(() => changePassword(ACCOUNT_ID, { current_password: "wrong", new_password: NEW_PASSWORD }))
            .toThrow(UnauthorizedError);
    });

    it("throws NotFoundError when the account no longer exists", () => {
        vi.mocked(getAccountById).mockReturnValue(null);

        expect(() => changePassword(ACCOUNT_ID, { current_password: CURRENT, new_password: NEW_PASSWORD }))
            .toThrow(NotFoundError);
    });

    it("throws NotFoundError when the account is deleted before the update", () => {
        vi.mocked(updatePassword).mockReturnValue(false);

        expect(() => changePassword(ACCOUNT_ID, { current_password: CURRENT, new_password: NEW_PASSWORD }))
            .toThrow(NotFoundError);
    });

    it("returns no password data", () => {
        // Why: the result goes into the session and to the client
        const response = changePassword(ACCOUNT_ID, { current_password: CURRENT, new_password: NEW_PASSWORD });

        expect(response).not.toHaveProperty("password_salt");
        expect(response).not.toHaveProperty("password_hash");
        expect(JSON.stringify(response)).not.toContain(NEW_PASSWORD);
    });
});

describe("POST /accounts/password-reset/confirm — resetPassword controller", () => {
    beforeEach(() => {
        vi.mocked(consumeResetToken).mockReturnValue(true);
    });

    it("throws BadRequestError for an unknown, used, replaced or expired token", () => {
        // Why: api.json - 400 if the token is unknown, already used, replaced by a newer link or expired
        vi.mocked(consumeResetToken).mockReturnValue(false);

        expect(() => resetPassword({ token: PLAIN_TOKEN, new_password: NEW_PASSWORD })).toThrow(BadRequestError);
        expect(() => resetPassword({ token: PLAIN_TOKEN, new_password: NEW_PASSWORD })).toThrow("Invalid or expired reset link");
    });
});
