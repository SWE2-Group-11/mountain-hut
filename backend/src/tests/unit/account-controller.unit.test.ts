import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerHiker, requestPasswordReset } from "../../controllers/account-controller";
import { PASSWORD_RESET_URL } from "../../config/config";
import { createHikerAccount } from "../../dao/account-dao";
import { getHikerByEmail, type HikerProfile } from "../../dao/hiker-dao";
import { issueResetToken, type ResetTokenInput } from "../../dao/password-reset-dao";
import { AccountResponseDTO, type AccountRegistrationRequestDTO } from "../../models/dto/account-dto";
import { Hiker } from "../../models/entities/account";
import { ConflictError } from "../../models/errors/conflict-error";
import type { MailMessage } from "../../notifications/mail-sender";
import { hashResetToken } from "../../services/password-service";
import { clearInbox, inbox } from "../fake-mail-sender";

/*
UNIT tests for account-controller.
Covered: registerHiker (POST /accounts) and requestPasswordReset (POST /accounts/password-reset).
The DAOs are mocked, the response mapping and the token hashing are the real ones. The reset email is
rendered for real and lands in the in-memory inbox of the fake mail sender.
*/

vi.mock("../../dao/account-dao", () => ({ createHikerAccount: vi.fn() }));
vi.mock("../../dao/hiker-dao", () => ({ getHikerByEmail: vi.fn() }));
vi.mock("../../dao/password-reset-dao", () => ({ issueResetToken: vi.fn() }));
vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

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

describe("POST /accounts/password-reset — requestPasswordReset controller", () => {
    const NOW = new Date("2026-12-10T09:00:00Z");
    const MARIO: HikerProfile = {
        id: 1, booking_id: null, full_name: "Mario Rossi", mobile_number: "+39 333 123 4567", email: "mario@mountainhut.test",
    };
    const LAURA: HikerProfile = {
        id: 2, booking_id: null, full_name: "Laura Bianchi", mobile_number: "+39 333 765 4321", email: "laura@mountainhut.test",
    };

    // In-memory stand-in for the password_reset_token table, with the contract of issueResetToken:
    // one token per account, refused while the account has a token created after cooldownStart.
    let storedTokens: Map<number, ResetTokenInput>;

    /** The token in the reset link of an email. */
    const linkToken = (message: MailMessage): string | null => {
        const link = message.text.split(/\s+/).find((word) => word.startsWith(`${PASSWORD_RESET_URL}?`));
        return link ? new URL(link).searchParams.get("token") : null;
    };

    const at = (minutes: number, seconds = 0) => new Date(NOW.getTime() + (minutes * 60 + seconds) * 1000);

    /** Waits until `count` emails are in the inbox (they are sent after the controller returns). */
    const waitForEmails = (count: number) => vi.waitFor(() => expect(inbox).toHaveLength(count));

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(NOW);
        clearInbox();
        storedTokens = new Map();
        vi.mocked(getHikerByEmail).mockImplementation((email) => [MARIO, LAURA].find((h) => h.email === email) ?? null);
        vi.mocked(issueResetToken).mockImplementation((token, cooldownStart) => {
            const previous = storedTokens.get(token.account_id);
            if (previous && previous.created_at > cooldownStart) return false;
            storedTokens.set(token.account_id, token);
            return true;
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("emails the hiker, by name, a link to the reset page, after returning", async () => {
        requestPasswordReset(MARIO.email!);

        // Why: the request must not wait for the SMTP server
        expect(inbox).toEqual([]);
        await waitForEmails(1);
        expect(inbox[0].to).toBe(MARIO.email);
        expect(inbox[0].text).toContain(MARIO.full_name);
        expect(linkToken(inbox[0])).toMatch(/^[\w-]{43}$/);
    });

    it("stores only the hash of the emailed token, valid for 24 hours from the request", async () => {
        requestPasswordReset(MARIO.email!);

        await waitForEmails(1);
        const token = linkToken(inbox[0])!;
        expect(storedTokens.get(MARIO.id!)).toEqual({
            account_id: MARIO.id,
            token_hash: hashResetToken(token),
            created_at: NOW,
            expires_at: at(24 * 60),
        });
    });

    it("sends nothing and stores nothing for an email without a hiker account", async () => {
        // Unknown addresses and staff accounts: getHikerByEmail returns null for both
        requestPasswordReset("nobody@mountainhut.test");

        // Emails go out in call order: once Laura's has arrived, an earlier one would be there too
        requestPasswordReset(LAURA.email!);
        await waitForEmails(1);
        expect(inbox.map((m) => m.to)).toEqual([LAURA.email]);
        expect([...storedTokens.keys()]).toEqual([LAURA.id]);
    });

    it("a second request within 5 minutes sends no new email and keeps the first link", async () => {
        requestPasswordReset(MARIO.email!);
        await waitForEmails(1);
        const first = storedTokens.get(MARIO.id!);

        vi.setSystemTime(at(4, 59));
        requestPasswordReset(MARIO.email!);

        // The cooldown is per account: Laura still gets her email, and it is the only new one
        requestPasswordReset(LAURA.email!);
        await waitForEmails(2);
        expect(inbox.map((m) => m.to)).toEqual([MARIO.email, LAURA.email]);
        expect(storedTokens.get(MARIO.id!)).toBe(first);
    });

    it("a request 5 minutes after the previous one sends a new link that replaces the first", async () => {
        requestPasswordReset(MARIO.email!);
        await waitForEmails(1);

        vi.setSystemTime(at(5));
        requestPasswordReset(MARIO.email!);

        await waitForEmails(2);
        const [firstToken, secondToken] = inbox.map(linkToken);
        expect(inbox.map((m) => m.to)).toEqual([MARIO.email, MARIO.email]);
        expect(secondToken).not.toBe(firstToken);
        expect(storedTokens.get(MARIO.id!)?.token_hash).toBe(hashResetToken(secondToken!));
    });
});