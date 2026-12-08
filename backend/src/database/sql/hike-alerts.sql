-- Persist the alerts independently of their email deliveries.
CREATE TABLE IF NOT EXISTS hike_alert (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    hike_id       INTEGER NOT NULL REFERENCES hike(id) ON DELETE CASCADE,
    overdue_hours INTEGER NOT NULL CHECK (overdue_hours BETWEEN 2 AND 6),
    created_at    TEXT    NOT NULL CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at)),
    UNIQUE (hike_id, overdue_hours)
);

CREATE TABLE IF NOT EXISTS hike_alert_email (
    alert_id      INTEGER NOT NULL REFERENCES hike_alert(id) ON DELETE CASCADE,
    warden_id     INTEGER NOT NULL REFERENCES staff(account_id) ON DELETE CASCADE,
    sent_at       TEXT             CHECK (sent_at IS NULL OR sent_at IS strftime('%Y-%m-%dT%H:%M:%SZ', sent_at)),
    claim_token   TEXT,
    claimed_until TEXT             CHECK (claimed_until IS NULL OR claimed_until IS strftime('%Y-%m-%dT%H:%M:%SZ', claimed_until)),
    PRIMARY KEY (alert_id, warden_id),
    CHECK ((claim_token IS NULL) = (claimed_until IS NULL)),
    CHECK (sent_at IS NULL OR claim_token IS NULL)
);
