import { db, inTransaction } from "../database/database";
import { toTimestamp } from "../services/date-service";

export type HikeAlertRow = {
    id: number;
    hike_id: number;
    hiker_name: string;
    destination: string;
    expected_return_at: string;
    kind: "overdue" | "returned";
    overdue_hours: number | null;
    created_at: string;
};

/** Lists new alerts, excluding overdue alerts once a hike is completed. */
export const getHikeAlerts = (afterId: number): HikeAlertRow[] =>
    db.prepare<{ afterId: number }, HikeAlertRow>(
        `SELECT a.id, a.hike_id, k.full_name AS hiker_name, h.destination,
                h.expected_return_at, a.kind, a.overdue_hours, a.created_at
         FROM hike_alert a
         JOIN hike h ON h.id = a.hike_id
         JOIN hiker k ON k.account_id = h.hiker_id
         WHERE a.id > @afterId AND (a.kind = 'returned' OR h.completed_at IS NULL)
           AND (@afterId > 0 OR NOT EXISTS (
               SELECT 1 FROM hike_alert newer
               WHERE newer.hike_id = a.hike_id AND newer.id > a.id
           ))
         ORDER BY a.id`
    ).all({ afterId });

type AlertParams = { hikeId: number; overdueHour: number; createdAt: string };

/** Creates the alert once and returns its ID while it is the latest alert of an open hike. */
export const getOrCreateHikeAlert = (hikeId: number, overdueHour: number, now: Date): number | undefined =>
    inTransaction(() => {
        const params: AlertParams = { hikeId, overdueHour, createdAt: toTimestamp(now) };
        db.prepare<AlertParams>(
            `INSERT INTO hike_alert (hike_id, overdue_hours, created_at)
             SELECT h.id, @overdueHour, @createdAt
             FROM hike h
             WHERE h.id = @hikeId AND h.completed_at IS NULL
               AND NOT EXISTS (
                   SELECT 1 FROM hike_alert a WHERE a.hike_id = h.id AND a.overdue_hours > @overdueHour
               )
             ON CONFLICT (hike_id, overdue_hours) DO NOTHING`
        ).run(params);

        return db.prepare<[number, number], { id: number }>(
            `SELECT a.id
             FROM hike_alert a
             JOIN hike h ON h.id = a.hike_id
             WHERE h.id = ? AND a.overdue_hours = ? AND h.completed_at IS NULL
               AND NOT EXISTS (
                   SELECT 1 FROM hike_alert newer
                   WHERE newer.hike_id = a.hike_id AND newer.overdue_hours > a.overdue_hours
               )`
        ).get(hikeId, overdueHour)?.id;
    });

/** Saves a resolution once a hike is complete and at least one overdue email was sent. */
export const enqueueReturnedHikeAlerts = (): void => {
    db.prepare(`
        INSERT INTO hike_alert (hike_id, kind, created_at)
        SELECT h.id, 'returned', h.completed_at
        FROM hike h
        WHERE h.completed_at >= h.planned_departure_at
          AND EXISTS (
              SELECT 1 FROM hike_alert overdue
              JOIN hike_alert_email e ON e.alert_id = overdue.id
              WHERE overdue.hike_id = h.id AND overdue.kind = 'overdue' AND e.sent_at IS NOT NULL
          )
          AND NOT EXISTS (
              SELECT 1 FROM hike_alert returned
              WHERE returned.hike_id = h.id AND returned.kind = 'returned'
          )
        ON CONFLICT DO NOTHING
    `).run();
};

type ReturnedEmail = {
    alertId: number;
    hikeId: number;
    hikerName: string;
    destination: string;
    returnedAt: string;
    wardenId: number;
    email: string;
};

/** Returns pending resolution emails only for wardens who received an overdue email. */
export const getPendingReturnedHikeEmails = (): ReturnedEmail[] =>
    db.prepare<[], ReturnedEmail>(`
        SELECT DISTINCT a.id AS alertId, h.id AS hikeId, k.full_name AS hikerName,
               h.destination, a.created_at AS returnedAt, s.account_id AS wardenId, w.email
        FROM hike_alert a
        JOIN hike h ON h.id = a.hike_id
        JOIN hiker k ON k.account_id = h.hiker_id
        JOIN hike_alert overdue ON overdue.hike_id = h.id AND overdue.kind = 'overdue'
        JOIN hike_alert_email e ON e.alert_id = overdue.id AND e.sent_at IS NOT NULL
        JOIN staff s ON s.account_id = e.warden_id AND s.role = 'warden'
        JOIN account w ON w.id = s.account_id
        LEFT JOIN hike_alert_email sent ON sent.alert_id = a.id AND sent.warden_id = e.warden_id
        WHERE a.kind = 'returned' AND sent.sent_at IS NULL
        ORDER BY a.id, s.account_id
    `).all();

type EmailClaim = { alertId: number; wardenId: number; claimToken: string };
type EmailClaimParams = EmailClaim & { now: string; claimedUntil: string };

/** Claims an unsent email for one worker. Another worker can retry after the claim expires. */
export const claimHikeAlertEmail = (
    claim: EmailClaim,
    now: Date,
    claimedUntil: Date,
): boolean => db.prepare<EmailClaimParams>(
    `INSERT INTO hike_alert_email (alert_id, warden_id, claim_token, claimed_until)
     SELECT a.id, s.account_id, @claimToken, @claimedUntil
     FROM hike_alert a
     JOIN hike h ON h.id = a.hike_id
     JOIN staff s ON s.account_id = @wardenId AND s.role = 'warden'
     WHERE a.id = @alertId AND (
        (a.kind = 'overdue' AND h.completed_at IS NULL AND NOT EXISTS (
            SELECT 1 FROM hike_alert newer
            WHERE newer.hike_id = a.hike_id AND newer.overdue_hours > a.overdue_hours
        ))
        OR (a.kind = 'returned' AND EXISTS (
            SELECT 1 FROM hike_alert overdue
            JOIN hike_alert_email e ON e.alert_id = overdue.id
            WHERE overdue.hike_id = a.hike_id AND overdue.kind = 'overdue'
            AND e.warden_id = @wardenId AND e.sent_at IS NOT NULL
        ))
     )
     ON CONFLICT (alert_id, warden_id) DO UPDATE SET
         claim_token = excluded.claim_token,
         claimed_until = excluded.claimed_until
     WHERE hike_alert_email.sent_at IS NULL
       AND (hike_alert_email.claimed_until IS NULL OR hike_alert_email.claimed_until <= @now)`
).run({ ...claim, now: toTimestamp(now), claimedUntil: toTimestamp(claimedUntil) }).changes === 1;

/** Records acceptance by SMTP, or releases a failed delivery for retry. */
export const finishHikeAlertEmail = (claim: EmailClaim, sentAt: Date | null): void => {
    db.prepare<EmailClaim & { sentAt: string | null }>(
        `UPDATE hike_alert_email
         SET sent_at = @sentAt, claim_token = NULL, claimed_until = NULL
         WHERE alert_id = @alertId AND warden_id = @wardenId AND claim_token = @claimToken`
    ).run({ ...claim, sentAt: sentAt && toTimestamp(sentAt) });
};
