import { randomUUID } from "node:crypto";
import { DateTime } from "luxon";
import {
    HIKE_ALERT_CHECK_INTERVAL_MS,
    HIKE_ALERT_EMAIL_CLAIM_MS,
    HUT_TIMEZONE,
    MISSING_HIKE_DELAY_MS,
} from "../config/config";
import { MAIL_FROM, SMTP_HOST, SMTP_PORT } from "../config/mail-config";
import { getWardenEmailRecipients } from "../dao/account-dao";
import {
    claimHikeAlertEmail,
    enqueueReturnedHikeAlerts,
    finishHikeAlertEmail,
    getOrCreateHikeAlert,
    getPendingReturnedHikeEmails,
} from "../dao/hike-alert-dao";
import { getActiveHikes } from "../dao/hike-dao";
import { getDueHikeAlertHour } from "../domain/hike-alert-rules";
import { escapeHtml } from "./booking-confirmation-template";
import { createNodemailerSender, type MailMessage, type MailSender } from "./mail-sender";

const formatHutTime = (timestamp: string): string =>
    DateTime.fromISO(timestamp, { zone: HUT_TIMEZONE }).toFormat("yyyy-MM-dd HH:mm ZZZZ");

const sendHikeAlertEmail = async (
    alertId: number,
    wardenId: number,
    message: Pick<MailMessage, "to" | "subject" | "text">,
    sender: MailSender,
): Promise<void> => {
    const claim = { alertId, wardenId, claimToken: randomUUID() };
    const claimTime = new Date();
    const claimUntil = new Date(claimTime.getTime() + HIKE_ALERT_EMAIL_CLAIM_MS);
    if (!claimHikeAlertEmail(claim, claimTime, claimUntil)) return;

    try {
        await sender.send({
            ...message,
            from: MAIL_FROM,
            html: `<pre>${escapeHtml(message.text)}</pre>`,
        });
    } catch (error) {
        finishHikeAlertEmail(claim, null);
        console.error(`Could not send hike alert ${alertId} to warden ${wardenId}:`, error);
        return;
    }

    finishHikeAlertEmail(claim, new Date());
};

/** Saves all alerts before opening any SMTP connection. */
export const checkHikeAlerts = async (
    now: Date,
    sender: MailSender,
    sendEmails = true,
): Promise<void> => {
    const cutoff = new Date(now.getTime() - MISSING_HIKE_DELAY_MS);
    const dueAlerts = getActiveHikes(now, cutoff).flatMap((hike) => {
        const overdueHour = getDueHikeAlertHour(hike.expected_return_at, now);
        if (overdueHour === null) return [];

        const alertId = getOrCreateHikeAlert(hike.id, overdueHour, now);
        return alertId === undefined ? [] : [{ hike, overdueHour, alertId }];
    });

    enqueueReturnedHikeAlerts();
    if (!sendEmails) return;

    const wardens = getWardenEmailRecipients();
    for (const { hike, overdueHour, alertId } of dueAlerts) {
        const subject = `Missing hiker alert · Hike #${hike.id}`;
        const message = [
            `${hike.hiker_name} has not confirmed their return from ${hike.destination}.`,
            `Expected return: ${formatHutTime(hike.expected_return_at)}`,
            `Overdue by at least ${overdueHour} hours`,
            `Mobile: ${hike.hiker_mobile_number}`,
            `Emergency contact: ${hike.hiker_emergency_contact ?? "not provided"}`,
        ].join("\n");

        for (const warden of wardens) {
            await sendHikeAlertEmail(
                alertId, warden.id, { to: warden.email, subject, text: message }, sender
            );
        }
    }

    enqueueReturnedHikeAlerts();
    for (const email of getPendingReturnedHikeEmails()) {
        const subject = `Hiker returned · Hike #${email.hikeId}`;
        const text = [
            `${email.hikerName} has confirmed their safe return from ${email.destination}.`,
            `Returned at: ${formatHutTime(email.returnedAt)}`,
        ].join("\n");

        await sendHikeAlertEmail(
            email.alertId, email.wardenId, { to: email.email, subject, text }, sender
        );
    }
};

/** Keeps checking for alerts while an earlier batch of emails is still sending. */
export const startHikeAlertChecks = (): void => {
    const sender = createNodemailerSender({ host: SMTP_HOST, port: SMTP_PORT });
    let sending = false;

    const check = async (): Promise<void> => {
        const sendEmails = !sending;
        if (sendEmails) sending = true;

        try {
            await checkHikeAlerts(new Date(), sender, sendEmails);
        } catch (error) {
            console.error("Could not check overdue hikes:", error);
        } finally {
            if (sendEmails) sending = false;
        }
    };

    void check();
    setInterval(() => void check(), HIKE_ALERT_CHECK_INTERVAL_MS).unref();
};