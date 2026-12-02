import { setImmediate } from "node:timers/promises";
import { MAIL_FROM, SMTP_HOST, SMTP_PORT } from "../config/mail-config";
import { createNodemailerSender, MailSender } from "./mail-sender";
import { escapeHtml } from "./booking-confirmation-template";

export type InitialPasswordDeps = {
    sender: MailSender;
    from: string;
};

export type InitialPasswordRecipient = {
    email: string;
    full_name: string;
};

/**
 * Renders and sends the email with the initial password of an account created by staff.
 * @throws If the sender fails.
 */
export const sendInitialPassword = async (to: InitialPasswordRecipient, password: string, { sender, from }: InitialPasswordDeps): Promise<void> => {
    const subject = "Your Mountain Hut account";
    const text = [
        `Hello ${to.full_name},`,
        "",
        "the hut staff created an account for you. Log in with:",
        `Email: ${to.email}`,
        `Password: ${password}`,
        "",
        "You will be asked to choose a new password at your first login.",
        "",
        "This is an automatic message, please do not reply to it.",
    ].join("\n");
    const html = `<pre style="font-family:sans-serif;font-size:15px;line-height:22px;">${escapeHtml(text)}</pre>`;
    await sender.send({ from, to: to.email, subject, html, text });
};

// Created on first use, so importing this module never opens an SMTP connection
let defaultSender: MailSender | undefined;

const getDefaultDeps = (): InitialPasswordDeps => {
    defaultSender ??= createNodemailerSender({ host: SMTP_HOST, port: SMTP_PORT });
    return { sender: defaultSender, from: MAIL_FROM };
};

/**
 * Sends the initial password email in the background, without awaiting it.
 * The password is never logged.
 * @returns A promise that always resolves, once the email has been sent or the failure logged.
 */
export const notifyInitialPassword = (to: InitialPasswordRecipient, password: string, deps?: InitialPasswordDeps): Promise<void> =>
    setImmediate()
        .then(() => sendInitialPassword(to, password, deps ?? getDefaultDeps()))
        .then(
            () => undefined,
            (err: unknown) => {
                console.error("Initial password email failed:", (err as Error)?.message ?? err);
            }
        );