import type { MailMessage, MailSender } from "../notifications/mail-sender";

/*
 * In-memory replacement for notifications/mail-sender, for integration tests:
 *     vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"));
 * Every email the app sends lands in `inbox` instead of reaching an SMTP server.
 * Each test file runs in its own module graph, so the inbox is never shared between files.
 */

export const inbox: MailMessage[] = [];

/** The emails received by one address, in order. */
export const emailsTo = (email: string): MailMessage[] => inbox.filter((message) => message.to === email);

let nextFailure: Error | null = null;

/** Empties the inbox and drops a pending failNextSend: call it in beforeEach. */
export const clearInbox = (): void => {
    inbox.length = 0;
    nextFailure = null;
};

/** Makes the next send reject with this error, as an unreachable SMTP server would. */
export const failNextSend = (error: Error): void => {
    nextFailure = error;
};

/** Same signature as the real factory; the SMTP config is ignored. */
export const createNodemailerSender = (): MailSender => ({
    send: async (message) => {
        if (nextFailure) {
            const error = nextFailure;
            nextFailure = null;
            throw error;
        }
        inbox.push(message);
    },
});
