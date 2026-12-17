# Database

SQLite, accessed with `better-sqlite3`. The DB file path comes from the `DB_PATH` environment variable (default `backend/src/data/database.sqlite`).

## Conceptual schema

![Core schema](img/schema-core.png)

The diagram was drawn with [designER](https://designer.designerdb.io/).
The editable source is [`img/schema-core.er`](img/schema-core.er): load it in the tool to change the diagram, then export it again as `img/schema-core.png`.

## Logical schema

Primary keys in **bold**, `*` = nullable.

- account(**id**, email, password_salt, password_hash, must_change_password)
- password_reset_token(**token_hash**, account_id → account, created_at, expires_at)
- hiker(**account_id** → account, full_name, mobile_number, notes\*, emergency_contact\*)
- staff(**account_id** → account, name, role)
- slot(**date**, **start_time**, duration, menu\*)
- slot_table(**(slot_date, slot_start_time)** → slot, **table_number**, seats)
- booking(**id**, hiker_id\* → hiker, status, offered_at\*)
- is_waiting_for(**booking_id** → booking, (slot_date, slot_start_time) → slot, party_size)
- temporary_hiker(**booking_id** → booking, full_name, mobile_number\*)
- seated_at(**booking_id** → booking, **(slot_date, slot_start_time, table_number)** → slot_table, assigned_seats)
- dietary_requirement(**id**, booking_id → booking, allergy_flag, description)
- hike(**id**, hiker_id → hiker, destination, route, planned_departure_at, expected_return_at, completed_at\*, party_size\*)
- hike_party_member(**id**, hike_id → hike, full_name, mobile_number\*)
- hike_alert(**id**, hike_id → hike, kind, overdue_hours\*, created_at)
- hike_alert_email(**alert_id** → hike_alert, **warden_id** → staff, sent_at\*, claim_token\*, claimed_until\*)
- passage_point(**hike_id** → hike, **position**, name)
- popular_hike(**id**, destination, route)
- pop_passage_point(**id**, name)
- has_pop_passage_point(**popular_hike_id** → popular_hike, **pop_passage_point_id** → pop_passage_point, position)

## Rules not visible in the diagrams

- `account.email` is unique.
- `account.must_change_password` = 1 for accounts created by staff with a temporary password; it is cleared by any password change.
- `password_reset_token`: at most one row per account (`account_id` is unique); `token_hash` is the hex SHA-256 of the emailed token, never the token itself; `created_at` and `expires_at` are UTC (`YYYY-MM-DDTHH:MM:SSZ`), `expires_at` = `created_at` + 24 hours. A row is deleted when it is redeemed, replaced, expired (on the next request) or when the account password changes.
- Every account is either a hiker or a staff member, never both: exactly one row in `hiker` or `staff` per `account` (generalization (t,e), checked by the backend).
- `staff.role` ∈ {`employee`, `warden`}; a warden can also perform employee functions.
- `slot.duration` is expressed in minutes.
- `slot.menu` is free text in Markdown (bold, italic, nested lists); NULL means the menu is not defined yet, the empty string is not allowed.
- All `seated_at` rows of the same booking refer to the same slot.
- For each `slot_table`: SUM(`assigned_seats`) ≤ `seats`.
- `assigned_seats` ≥ 1.
- Party size of a booking = SUM(`assigned_seats`) if it is `confirmed` or `offered`, `is_waiting_for.party_size` if it is `waiting`.
- A hiker can have at most one booking per slot, counting `waiting` and `offered` bookings too.
- A hiker can book seats directly up to 2 hours before the slot start (`date` + `start_time`). Staff can book seats for a hiker until the slot starts. Before the slot starts, a hiker can join the waiting list if the party fits within the slot's total capacity and there are too few free seats. This waiting list rule also applies during the final 2 hours.
- A booking can be changed only up to 48 hours before the slot start.
- Every booking belongs to exactly one of: a hiker (`booking.hiker_id`) or a temporary hiker (a row in `temporary_hiker`), never both and never none.
- `booking.status` ∈ {`confirmed`, `waiting`, `offered`}. `offered_at` is UTC (`YYYY-MM-DDTHH:MM:SSZ`).
- Rows of a booking in each status (checked by the backend):
  - `waiting`: one `is_waiting_for` row, no `seated_at` rows, `offered_at` NULL;
  - `offered`: no `is_waiting_for` row, at least one `seated_at` row, `offered_at` set;
  - `confirmed`: no `is_waiting_for` row, at least one `seated_at` row, `offered_at` NULL.
- `offered_at` is set if and only if `status` = `offered` (checked by the DB); it is cleared when the hiker accepts the offer.
- Seats of a pending offer are held in `seated_at`, so they count as taken until the offer is accepted or expires.
- Only bookings of a hiker (`hiker_id` not NULL) can be `waiting` or `offered` (checked by the DB): temporary hikers have no email to receive the offer.
- When seats are freed in a slot, the waiting request with the largest `party_size` that fits is offered first. Ties go to the earliest request (lowest `booking.id`). The system keeps offering seats while another waiting party fits. A cancellation, a reservation change that frees seats, or an offer expiry triggers this process. The transaction that releases the seats also saves the new offers. Email notifications are sent after the transaction commits.
- An offer expires at min(`offered_at` + 6 hours, slot start). The deadline is derived, not stored, so moving a slot earlier shortens it with no update.
- Expired offers and waiting requests withdrawn by the hiker are deleted, like cancelled bookings.
- The server checks for expired offers and started slots on startup and once a minute. It removes `waiting` and `offered` bookings for started slots without sending a notification. An offer can only be accepted before its deadline, even between checks.
- `hike.planned_departure_at`, `hike.expected_return_at` and `hike.completed_at` are UTC (`YYYY-MM-DDTHH:MM:SSZ`); `expected_return_at` > `planned_departure_at`.
- The state of a hike is derived from its times, with no extra column:
  - registered: `completed_at` is NULL and now < `planned_departure_at`;
  - active: `completed_at` is NULL and now ≥ `planned_departure_at`;
  - overdue: active and now > `expected_return_at`;
  - completed: `completed_at` ≥ `planned_departure_at`;
  - cancelled: `completed_at` < `planned_departure_at` (marked as completed before it started).
- `hike_alert` stores one alert per hike and threshold (2 through 6 hours after expected return). On recovery the check records only the latest due threshold for an open hike inside the alert window. The final 6-hour threshold stays eligible for one hour interval so the worker can reach it on its next check.
- `hike_alert.kind` ∈ {`overdue`, `returned`}; an `overdue` alert has `overdue_hours` between 2 and 6, a `returned` alert has it NULL, and a hike has at most one `returned` alert.
- `hike_alert_email.warden_id` must be a staff member with role `warden` (checked by the backend).
- A safe return after an overdue email creates one `returned` alert. Its `overdue_hours` is NULL. The worker sends a resolution email to each warden who received an overdue email for that hike.
- `hike_alert_email` tracks email delivery separately for each warden. The check retries failed deliveries for the latest overdue alert and for return alerts and uses a temporary claim to coordinate workers.
- `position` starts at 1 and is consecutive within the same hike and within the same popular hike; in `has_pop_passage_point` the pair (`popular_hike_id`, `position`) is unique.
- When a hiker selects a popular hike, its destination, route and passage points are copied into `hike` and `passage_point`: later changes to the popular hike do not affect registered hikes.
- `popular_hike`, `pop_passage_point` and `has_pop_passage_point` are filled by the seed.
- `hike.party_size` is the declared number of people, including the hiker who registered the hike. It is NULL if omitted.
- `hike_party_member` stores the other participants whose details are known. The name is required and the mobile number is optional. If the total is declared, the controller must reject more than `party_size - 1` accompanying members.

## SQL scripts (`backend/src/database/sql/`)

| File | Content |
|---|---|
| `drop.sql` | Drops all tables |
| `init.sql` | Creates all the tables |
| `clear.sql` | Empties all tables, keeping the schema |
| `seed.sql` | Popular hikes, inserted in every SEED_MODE |

The fixed demo data for the tests is in `backend/src/tests/fixtures/seed.sql` (see [Seed](#seed)). SQL files are read through `readSql` (`backend/src/database/sql-files.ts`).

## Seed

`resetDatabase` (`backend/src/database/database.ts`) drops, recreates and seeds the database in a single transaction: if any step fails, the database is left unchanged. It runs at startup when `RESET_DB=true` or when the database has no tables yet (first start, or a previous start whose seeding failed and was rolled back). The seed itself is in `backend/src/database/seed/` (`index.ts` runs the steps below).

1. Accounts (`seed/accounts.ts`): read from `seed-accounts.json` in the repository root (see `seed-accounts.example.json`; `SEED_ACCOUNTS_FILE` overrides the path). Passwords are hashed at that moment; the account at position `n` gets id `n`.
2. Reference data (`sql/seed.sql`): the popular hikes, in every `SEED_MODE`.
3. Slots, tables, bookings and hikes, according to `SEED_MODE`

| `SEED_MODE` | Used by | Data |
|---|---|---|
| `random` (default) | the app | `seed/slots.ts`: slots for the next 3 days, 1 to 3 per day, never overlapping and ending by 23:59, each with 1 to 6 tables of 2 to 8 seats; about half of the slots get one of 4 demo Markdown menus, the others have `menu` NULL. `seed/bookings.ts`: some of the hikers and some temporary hikers (at least one of each) book a random set of slots, with a party of 1 to half the slot capacity seated with `assignSeats` (skipped if the slot is full) and random dietary requirements (at most one per person). `seed/hikes.ts`: some of the hikers register one of 3 demo hikes (registered, active or overdue). |
| `fixed` | the tests (`src/tests/fixtures/test.env`) | `src/tests/fixtures/seed.sql`: 4 slots with the same table layout, 4 bookings with seats and dietary requirements (3 by accounts 3 and 4, 1 for a temporary hiker), 5 hikes by accounts 3 and 4, one per state (registered, active, overdue, completed, cancelled), and 1 active hike by account 5 (Elena). It works only with `src/tests/fixtures/seed-accounts.json`. |

In `random` mode the data depends on `SEED_RANDOM_SEED`: the same value always gives the same slots, bookings and hikes. If it is not set, a new seed is chosen at every reset and printed at startup (`Random seed: ...`).

After seeding, `seed/index.ts` prints a summary: slots with their tables, bookings with guest and seats, hikers with their hikes.
