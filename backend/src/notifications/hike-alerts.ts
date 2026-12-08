import { randomUUID } from "node:crypto";
import { MAIL_FROM, SMTP_HOST, SMTP_PORT } from "../config/mail-config";
import { getWardenEmailRecipients } from "../dao/account-dao";
import { claimHikeAlertEmail, finishHikeAlertEmail, getOrCreateHikeAlert } from "../dao/hike-alert-dao";
import { getActiveHikes } from "../dao/hike-dao";
import { FIRST_HIKE_ALERT_DELAY_MS, getDueHikeAlertHour } from "../domain/hike-alert-rules";
import { escapeHtml } from "./booking-confirmation-template";
import { createNodemailerSender, type MailSender } from "./mail-sender";

const CHECK_INTERVAL_MS = 60 * 1000;
const EMAIL_CLAIM_MS = 15 * 60 * 1000;

/** Generates the latest due alert per hike and sends outstanding emails for that alert. */
export const checkHikeAlerts = async (now: Date, sender: MailSender): Promise<void> => {
    const cutoff = new Date(now.getTime() - FIRST_HIKE_ALERT_DELAY_MS);
    const hikes = getActiveHikes(now, cutoff);
    const wardens = getWardenEmailRecipients();

    for (const hike of hikes) {
        const overdueHour = getDueHikeAlertHour(hike.expected_return_at, now);
        if (overdueHour === null) continue;

        const alertId = getOrCreateHikeAlert(hike.id, overdueHour, now);
        if (alertId === undefined) continue;

        const subject = `Missing hiker alert · Hike #${hike.id}`;
        const message = [
            `${hike.hiker_name} has not confirmed their return from ${hike.destination}.`,
            `Expected return (UTC): ${hike.expected_return_at}`,
            `Elapsed alert threshold: ${overdueHour} hours`,
        ].join("\n");

        for (const warden of wardens) {
            const claim = { alertId, wardenId: warden.id, claimToken: randomUUID() };
            const claimTime = new Date();
            const claimUntil = new Date(claimTime.getTime() + EMAIL_CLAIM_MS);
            if (!claimHikeAlertEmail(claim, claimTime, claimUntil)) continue;

            try {
                await sender.send({
                    from: MAIL_FROM,
                    to: warden.email,
                    subject,
                    text: message,
                    html: `<pre>${escapeHtml(message)}</pre>`,
                });
            } catch (error) {
                finishHikeAlertEmail(claim, null);
                console.error(`Could not send hike alert ${alertId} to warden ${warden.id}:`, error);
                continue;
            }

            finishHikeAlertEmail(claim, new Date());
        }
    }
};

/** Runs once on startup, then waits between checks to avoid overlapping runs. */
export const startHikeAlertChecks = (): void => {
    const sender = createNodemailerSender({ host: SMTP_HOST, port: SMTP_PORT });

    const check = async (): Promise<void> => {
        try {
            await checkHikeAlerts(new Date(), sender);
        } catch (error) {
            console.error("Could not check overdue hikes:", error);
        } finally {
            setTimeout(() => void check(), CHECK_INTERVAL_MS).unref();
        }
    };

    void check();
};
