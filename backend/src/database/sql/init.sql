PRAGMA foreign_keys = ON;

-- Accounts
CREATE TABLE account (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    email         TEXT    NOT NULL UNIQUE,
    password_salt TEXT    NOT NULL,
    password_hash TEXT    NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1))
);

-- Password reset links sent by email; at most one live token per account
CREATE TABLE password_reset_token (
    token_hash TEXT    PRIMARY KEY CHECK (length(token_hash) = 64),   -- hex SHA-256 of the emailed token
    account_id INTEGER NOT NULL UNIQUE REFERENCES account(id) ON DELETE CASCADE,
    created_at TEXT    NOT NULL CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at)),
    expires_at TEXT    NOT NULL CHECK (expires_at IS strftime('%Y-%m-%dT%H:%M:%SZ', expires_at)),
    CHECK (expires_at > created_at)
);

-- Hikers
CREATE TABLE hiker (
    account_id        INTEGER PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
    full_name         TEXT    NOT NULL,
    mobile_number     TEXT    NOT NULL,
    notes             TEXT,
    emergency_contact TEXT
);

-- Staff
CREATE TABLE staff (
    account_id INTEGER PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
    name       TEXT    NOT NULL,
    role       TEXT    NOT NULL CHECK (role IN ('employee', 'warden'))
);

-- Meal slots
CREATE TABLE slot (
    date       TEXT    NOT NULL CHECK (date IS strftime('%Y-%m-%d', date)),
    start_time TEXT    NOT NULL CHECK (start_time IS strftime('%H:%M', start_time)),
    duration   INTEGER NOT NULL CHECK (duration > 0),
    menu       TEXT             CHECK (menu IS NULL OR trim(menu) <> ''),
    PRIMARY KEY (date, start_time),
    -- A slot must end within the day it starts (at 23:59 at the latest)
    CHECK (CAST(substr(start_time, 1, 2) AS INTEGER) * 60
           + CAST(substr(start_time, 4, 2) AS INTEGER) + duration < 1440)
);

-- Tables available in each slot
CREATE TABLE slot_table (
    slot_date       TEXT    NOT NULL,
    slot_start_time TEXT    NOT NULL,
    table_number    INTEGER NOT NULL CHECK (table_number > 0),
    seats           INTEGER NOT NULL CHECK (seats > 0),
    PRIMARY KEY (slot_date, slot_start_time, table_number),
    FOREIGN KEY (slot_date, slot_start_time)
        REFERENCES slot(date, start_time) ON UPDATE CASCADE
);

-- Bookings
CREATE TABLE booking (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    hiker_id INTEGER REFERENCES hiker(account_id),
    status     TEXT NOT NULL CHECK (status IN ('confirmed', 'waiting', 'offered')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at)),
    offered_at TEXT CHECK (offered_at IS NULL OR offered_at IS strftime('%Y-%m-%dT%H:%M:%SZ', offered_at)),
    CHECK ((status = 'offered') = (offered_at IS NOT NULL)),
    CHECK (status = 'confirmed' OR hiker_id IS NOT NULL)   -- temporary hikers have no email, cannot be notified
);

-- Waiting-list requests
CREATE TABLE is_waiting_for (
    booking_id      INTEGER PRIMARY KEY REFERENCES booking(id) ON DELETE CASCADE,
    slot_date       TEXT    NOT NULL,
    slot_start_time TEXT    NOT NULL,
    party_size      INTEGER NOT NULL CHECK (party_size >= 1),
    FOREIGN KEY (slot_date, slot_start_time)
        REFERENCES slot(date, start_time) ON UPDATE CASCADE
);

-- Temporary hikers
CREATE TABLE temporary_hiker (
    booking_id    INTEGER PRIMARY KEY REFERENCES booking(id) ON DELETE CASCADE,
    full_name     TEXT    NOT NULL,
    mobile_number TEXT
);

-- Seats assigned to a booking at each table
CREATE TABLE seated_at (
    booking_id      INTEGER NOT NULL REFERENCES booking(id) ON DELETE CASCADE,
    slot_date       TEXT    NOT NULL,
    slot_start_time TEXT    NOT NULL,
    table_number    INTEGER NOT NULL,
    assigned_seats  INTEGER NOT NULL CHECK (assigned_seats >= 1),
    PRIMARY KEY (booking_id, slot_date, slot_start_time, table_number),
    FOREIGN KEY (slot_date, slot_start_time, table_number)
        REFERENCES slot_table(slot_date, slot_start_time, table_number) ON UPDATE CASCADE
);

-- Dietary requirements of a booking
CREATE TABLE dietary_requirement (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id   INTEGER NOT NULL REFERENCES booking(id) ON DELETE CASCADE,
    allergy_flag INTEGER NOT NULL CHECK (allergy_flag IN (0, 1)),
    description  TEXT    NOT NULL
);

-- Hikes registered by hikers before departure
CREATE TABLE hike (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    hiker_id             INTEGER NOT NULL REFERENCES hiker(account_id) ON DELETE CASCADE,
    destination          TEXT    NOT NULL CHECK (trim(destination) <> ''),
    route                TEXT    NOT NULL CHECK (trim(route) <> ''),
    planned_departure_at TEXT    NOT NULL CHECK (planned_departure_at IS strftime('%Y-%m-%dT%H:%M:%SZ', planned_departure_at)),
    expected_return_at   TEXT    NOT NULL CHECK (expected_return_at IS strftime('%Y-%m-%dT%H:%M:%SZ', expected_return_at)),
    -- Before planned_departure_at it means the hike was cancelled
    completed_at         TEXT             CHECK (completed_at IS NULL OR completed_at IS strftime('%Y-%m-%dT%H:%M:%SZ', completed_at)),
    party_size INTEGER CHECK (party_size IS NULL OR (typeof(party_size) = 'integer' AND party_size >= 1)),
    CHECK (expected_return_at > planned_departure_at)
);

-- Members of a registered hike
CREATE TABLE hike_party_member (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    hike_id           INTEGER NOT NULL REFERENCES hike(id) ON DELETE CASCADE,
    full_name         TEXT    NOT NULL CHECK (trim(full_name) <> ''),
    mobile_number     TEXT
);

-- Index to speed up queries for members of a hike
CREATE INDEX idx_hike_party_member_hike_id ON hike_party_member (hike_id);

-- Intermediate passage points of a registered hike, in route order
CREATE TABLE passage_point (
    hike_id  INTEGER NOT NULL REFERENCES hike(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position >= 1),
    name     TEXT    NOT NULL CHECK (trim(name) <> ''),
    PRIMARY KEY (hike_id, position)
);

-- Predefined hikes a hiker can start from
CREATE TABLE popular_hike (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    destination TEXT    NOT NULL CHECK (trim(destination) <> ''),
    route       TEXT    NOT NULL CHECK (trim(route) <> '')
);

-- Passage points shared among popular hikes
CREATE TABLE pop_passage_point (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT    NOT NULL CHECK (trim(name) <> '')
);

-- Passage points of each popular hike, in route order
CREATE TABLE has_pop_passage_point (
    popular_hike_id      INTEGER NOT NULL REFERENCES popular_hike(id) ON DELETE CASCADE,
    pop_passage_point_id INTEGER NOT NULL REFERENCES pop_passage_point(id),
    position             INTEGER NOT NULL CHECK (position >= 1),
    PRIMARY KEY (popular_hike_id, pop_passage_point_id),
    UNIQUE (popular_hike_id, position)
);

-- Persist the alerts independently of their email deliveries.
CREATE TABLE hike_alert (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    hike_id       INTEGER NOT NULL REFERENCES hike(id) ON DELETE CASCADE,
    kind          TEXT    NOT NULL DEFAULT 'overdue',
    overdue_hours INTEGER,
    created_at    TEXT    NOT NULL CHECK (created_at IS strftime('%Y-%m-%dT%H:%M:%SZ', created_at)),
    CHECK (
        (kind = 'overdue' AND overdue_hours IS NOT NULL AND overdue_hours BETWEEN 2 AND 6)
        OR (kind = 'returned' AND overdue_hours IS NULL)
    ),
    UNIQUE (hike_id, overdue_hours)
);

CREATE UNIQUE INDEX hike_one_return_alert ON hike_alert (hike_id) WHERE kind = 'returned';

CREATE TABLE hike_alert_email (
    alert_id      INTEGER NOT NULL REFERENCES hike_alert(id) ON DELETE CASCADE,
    warden_id     INTEGER NOT NULL REFERENCES staff(account_id) ON DELETE CASCADE,
    sent_at       TEXT             CHECK (sent_at IS NULL OR sent_at IS strftime('%Y-%m-%dT%H:%M:%SZ', sent_at)),
    claim_token   TEXT,
    claimed_until TEXT             CHECK (claimed_until IS NULL OR claimed_until IS strftime('%Y-%m-%dT%H:%M:%SZ', claimed_until)),
    PRIMARY KEY (alert_id, warden_id),
    CHECK ((claim_token IS NULL) = (claimed_until IS NULL)),
    CHECK (sent_at IS NULL OR claim_token IS NULL)
);
