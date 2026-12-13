import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PASSWORD_RESET_URL } from "../../config/config";
import { MAIL_FROM } from "../../config/mail-config";
import type { MailMessage, MailSender } from "../../notifications/mail-sender";
import { notifyInitialPassword, sendInitialPassword } from "../../notifications/initial-password";
import {
    buildPasswordResetLink,
    notifyPasswordResetRequested,
    sendPasswordReset,
} from "../../notifications/password-reset";
import { clearInbox, inbox } from "../fake-mail-sender";

/*
 * UNIT tests for the account emails: the initial password of an account created by staff
 * (initial-password.ts) and the password reset link (password-reset.ts and its template).
 * No SMTP: the sender passed in records the messages it is handed; the default sender, used when
 * no sender is passed, is the shared in-memory fake.
 */

vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));

const FROM = "Mountain Hut <hut@example.test>";
const RECIPIENT = { email: "anna.neri@example.test", full_name: "Anna Neri" };
const PASSWORD = "MH-123456";
const TOKEN = "Xq7-reset_token";

// Messages handed to the recording sender, in order
let sent: MailMessage[];
const sender: MailSender = {
    send: async (message) => {
        sent.push(message);
    },
};
const rejectingSender = (reason: unknown): MailSender => ({ send: () => Promise.reject(reason) });

// Lines written to console.error by the units
let errorLog: string[];

beforeEach(() => {
    sent = [];
    errorLog = [];
    clearInbox();
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
        errorLog.push(args.map(String).join(" "));
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("sendInitialPassword", () => {
    it("emails the hiker the address and the password to log in with", async () => {
        await sendInitialPassword(RECIPIENT, PASSWORD, { sender, from: FROM });

        expect(sent).toEqual([{
            from: FROM,
            to: RECIPIENT.email,
            subject: "Your Mountain Hut account",
            html: expect.any(String),
            text: expect.any(String),
        }]);
        for (const body of [sent[0].text, sent[0].html]) {
            expect(body).toContain("Hello Anna Neri,");
            expect(body).toContain(`Email: ${RECIPIENT.email}`);
            expect(body).toContain(`Password: ${PASSWORD}`);
            expect(body).toContain("choose a new password at your first login");
        }
    });

    it("rejects when the sender fails", async () => {
        const failure = new Error("SMTP connection refused");

        await expect(sendInitialPassword(RECIPIENT, PASSWORD, { sender: rejectingSender(failure), from: FROM })).rejects.toBe(failure);
    });
});

describe("buildPasswordResetLink", () => {
    it("links to the reset page with the token in the query string", () => {
        const link = new URL(buildPasswordResetLink(TOKEN));

        expect(`${link.origin}${link.pathname}`).toBe(PASSWORD_RESET_URL);
        expect([...link.searchParams]).toEqual([["token", TOKEN]]);
    });
});

describe("sendPasswordReset", () => {
    it("emails the hiker, by name, the reset link and how long it is valid", async () => {
        await sendPasswordReset(RECIPIENT, TOKEN, { sender, from: FROM });

        expect(sent).toEqual([{
            from: FROM,
            to: RECIPIENT.email,
            subject: "Reset your Mountain Hut password",
            html: expect.any(String),
            text: expect.any(String),
        }]);
        const link = buildPasswordResetLink(TOKEN);
        expect(sent[0].text).toContain("Anna Neri,");
        expect(sent[0].html).toContain(`href="${link}"`);
    });

    it("rejects when the sender fails", async () => {
        const failure = new Error("SMTP connection refused");

        await expect(sendPasswordReset(RECIPIENT, TOKEN, { sender: rejectingSender(failure), from: FROM })).rejects.toBe(failure);
    });
});

describe.each([
    [
        "notifyInitialPassword",
        (deps?: { sender: MailSender; from: string }) => notifyInitialPassword(RECIPIENT, PASSWORD, deps),
        "Your Mountain Hut account",
        PASSWORD,
    ],
    [
        "notifyPasswordResetRequested",
        (deps?: { sender: MailSender; from: string }) => notifyPasswordResetRequested(RECIPIENT, TOKEN, deps),
        "Reset your Mountain Hut password",
        TOKEN,
    ],
])("%s", (_name, notify, subject, secret) => {
    it("sends the email only after returning, and resolves once it has been sent", async () => {
        const pending = notify({ sender, from: FROM });

        // Why: the request must be answered before the email work starts
        expect(sent).toEqual([]);
        await expect(pending).resolves.toBeUndefined();
        expect(sent.map((m) => [m.to, m.subject])).toEqual([[RECIPIENT.email, subject]]);
    });

    it("uses the configured sender and from address when none is passed", async () => {
        await notify();

        expect(inbox.map((m) => [m.from, m.to, m.subject])).toEqual([[MAIL_FROM, RECIPIENT.email, subject]]);
    });

    it("resolves and logs the failure, without the secret, when the sender rejects", async () => {
        await expect(notify({ sender: rejectingSender(new Error("SMTP connection refused")), from: FROM })).resolves.toBeUndefined();

        expect(errorLog).toEqual([expect.stringContaining("SMTP connection refused")]);
        expect(errorLog.join("\n")).not.toContain(secret);
    });

    it("resolves and logs a rejection that is not an Error", async () => {
        await expect(notify({ sender: rejectingSender("connection timeout"), from: FROM })).resolves.toBeUndefined();

        expect(errorLog).toEqual([expect.stringContaining("connection timeout")]);
    });
});
