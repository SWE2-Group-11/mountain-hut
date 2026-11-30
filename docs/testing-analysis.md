# Testing analysis

Snapshot of 2026-11-28 (`dev` at `fea194f`). Goal: describe what is tested and how, and find the tests and settings that cost CI time without adding value.

How the numbers were obtained:

- **Backend:** `vitest run` with the JSON reporter, run locally. Coverage from `@vitest/coverage-v8`, also local.
- **CI:** job and step durations of the last 39 green runs of `ci.yml`, plus their Playwright logs, read with `gh run view`.
- **E2E per-test durations are not available.** Playwright could not be installed locally, and the CI `github` reporter does not print durations. E2E savings below are therefore **estimates**, except for the fixed waits and the retries, which are read directly from the code and the CI logs.
- **The candidate lists come from a static review**: each test was read next to the test said to cover the same thing, and next to the user stories.

## 1. Key numbers

| | Files | Tests | Time |
|---|---|---|---|
| Backend unit (`backend/src/tests/unit`) | 41 | 1333 | 2.0 s summed |
| Backend integration (`backend/src/tests/integration`) | 16 | 420 | 31.6 s summed |
| Backend vitest wall time, local, serial as in CI | 57 | 1753 | 55 s (CI step median **35 s**) |
| E2E (`e2e/tests`, Playwright, chromium) | 11 | 94 | CI step median **164 s** |
| Frontend | 0 | 0 | lint and `tsc` only, 14 s job |

| CI job (median of 39 green runs) | Duration | Main step |
|---|---|---|
| `e2e-ci` | **202 s** | Playwright 164 s, browser install 12 s |
| `backend-ci` | 57 s | vitest 35 s |
| `frontend-ci` | 14 s | `tsc` 3 s |

The three jobs run in parallel, so **`e2e-ci` alone sets the CI wall time**. Making the backend tests faster saves runner minutes and local feedback time, but it does not make a PR go green sooner until E2E drops under about 60 s.

**Backend coverage** (v8, all tests): 90.5 % statements, 87.9 % branches, 91.3 % functions.

| Folder | Lines | Branches |
|---|---|---|
| `controllers/` | 100 % | 100 % |
| `dao/` | 100 % | 99 % |
| `domain/` | 100 % | 100 % |
| `models/` | 100 % | 100 % |
| `routes/` | 97 % | 80 % |
| `services/` | 94 % | 88 % |
| `notifications/` | 94 % | 84 % |
| `database/` (seed for the random demo data, not used by tests) | 52 % | 31 % |

The uncovered lines are mostly:

- the random demo seed;
- `index.ts`;
- the menu handlers in `routes/slot-route.ts`;
- `notifications/booking-change.ts` (67 %);
- `services/date-service.ts` (67 %).

## 2. Methodology per layer

| Layer | Tool | How it works | Strengths | Weaknesses |
|---|---|---|---|---|
| Unit: DTO | Vitest | `schema.parse` / `safeParse` on zod schemas, mostly `it.each` tables | Exact boundaries (lengths, formats) | Large tables that test zod itself (types, `object()`, `email()`). The same `DateSchema` / `TimeSchema` cases are repeated for every schema that uses them. |
| Unit: route | Vitest + Supertest on a minimal Express app | Controller and `requireRole` mocked (`vi.mock`); real router, validators and error format | Checks wiring, status codes and error shapes in milliseconds | Many "answers 200 with what the controller returns" tests (mock echo). The 400 tables repeat the DTO tables row by row. |
| Unit: controller | Vitest | DAO and notifications mocked | Business rules: 48 h, 2 h, seating, ownership | "Lets a DAO error through" and "does not call X" tests that cannot fail |
| Unit: DAO | Vitest | `db.prepare` mocked; asserts SQL text and arguments | Fast | Mostly mirrors the implementation (regex on the SQL text, mocked rows returned unchanged). The real SQL is proven only by the integration tests. |
| Unit: domain | Vitest | Pure functions (`booking-rules`) | High value, no mocks | none |
| Integration | Vitest + Supertest on the real `app` | In-memory SQLite, `resetTestDatabase()` before **every** test, real scrypt login through `loginAs()` for every test | Real SQL, transactions, sessions, auth | Each test costs 50–100 ms, almost all of it the scrypt login (one `hashPassword` takes **78 ms**, a reset takes 4 ms). Validation tables repeat the unit tables. |
| E2E | Playwright, 1 worker, serial | Real backend (in-memory DB, fixed seed), Vite dev server, Mailpit in Docker. Each spec works on its "own day" (today + N) to stay independent. `retries: 1` in CI. | The only test of the frontend; covers every story's acceptance criteria | UI login in almost every test. Fixed "no email" waits. Backend rules (validation, 409 and 400 answers) re-checked through the browser or the API. |

The rule "every layer has unit tests, DAO and Route integration tests, E2E for every AC" (see [working-agreement.md](working-agreement.md#definition-of-done)) means **each behaviour is usually asserted three to five times**: DTO unit, route unit, controller unit, integration, and E2E. The backend has 1753 tests for 1110 lines of code, and controllers, DAOs and domain are at 100 %. The marginal value of extra backend tests is low; the risk sits in the frontend, which only E2E covers.

## 3. What is tested, per story

| Feature (story) | Unit | Integration | E2E | Gaps found |
|---|---|---|---|---|
| Book a table (MH-01), party requirements (MH-05), confirmation email (MH-03), booking after login | 229 | 76 (5.6 s) | 25 | No E2E for the 2-hour booking cutoff. No E2E reads the table assignment on the receipt. No integration test checks that the requirements appear in the email. |
| Change (MH-06) / cancel (MH-08) a booking | 98 | 77 (7.1 s) | 23 | `booking-change.ts` and `booking-change-template.ts` have **no unit tests** (breaks the DoD). The change email has no integration test. `change-booking-route.integration` does not mock the email, so it really tries to send to `localhost:1025`. |
| Slot capacity (MH-02), weekly schedule (MH-09), menus (MH-10) | 444 | 128 (7.6 s) | 22 | **MH-10 has no route tests, no integration tests, no UI and no E2E.** Two of its clarification rules are not implemented. `schedule_dao` has no DAO-level integration test. |
| Check availability (MH-04), slot listing | 48 | 33 (1.0 s) | 12 | No E2E assertion that no alternative slot is offered |
| Reserve for a hiker, hiker search (MH-07) | 215 | 55 (3.9 s) | 6 | No E2E for search by name or phone. No E2E for "staff cannot book after the slot has started". |
| Accounts, session, first login and password reset (MH-07 clarifications) | 254 | 51 (6.5 s) | 6 | No unit test for `routes/auth-route.ts`, `authenticateLocal`, `validateBody` or `validateQuery`. No E2E for the `/register` page. |
| Register a hike (MH-20) | 45 | 0 | 0 | No route exists yet, so there are no route, integration or E2E tests |
| Frontend (all features) | 0 | n/a | (above) | No component or unit tests. `searchQueryFor`, `slotSetup.utils` and similar helpers are only reached through E2E. |

## 4. Where E2E time goes

The 164 s of the Playwright step break down as follows:

| Cost | Amount | Evidence |
|---|---|---|
| **Fixed "no email" waits** | **≥ 54 s per run** | `auto-booking-after-login.spec.ts:35`: `NO_EMAIL_WINDOW_MS = 5_000`, executed 9 times (`:291, :317, :340, :362, :391` ×2 in the staff loop, `:435, :494, :517`) = 45 s. `change-booking.spec.ts:24`: 3 s × 2 (`:713, :726`) = 6 s. `first-login.spec.ts:23`: 3 s × 1 (`:332`) = 3 s. |
| **4 tests that fail on every run and pass on the retry** | about 5–10 s per run (estimate) | Every one of the 39 green runs reports `4 flaky`: `change-booking.spec.ts:433, :455, :476, :505`. These are not flaky but deterministic. `ownDays()` (`change-booking.spec.ts:52-55`) uses today + 120, the same day as `OWN_DAY` in `cancel-booking.spec.ts:29`. The cancel spec runs first and creates 12:00–17:00 slots on that day, so `createSlots` gets 409 for 12:00, 13:00, 14:00 and 16:00. The retry moves to today + 130 and passes. Each run pays 4 failed attempts, 4 worker restarts and 4 retries with trace recording, and `retries: 1` hides the bug. |
| UI login at the start of almost every test | roughly 0.5–1 s × ~60 tests (estimate) | `login` / `signIn` / `openDesk` helpers in 10 of the 11 specs. Login is the behaviour under test only in `first-login` and `auto-booking-after-login`. |
| The actual UI flows | the rest | ~94 tests, ≈ 1 s each once the waits are removed |

The CI also installs every Playwright browser (`npx playwright install`, 12 s) although only chromium is used.

## 5. Recommendations, by CI time saved

### A. Changes that delete no test

| # | Change | Saves (`e2e-ci`, the critical path) | Risk |
|---|---|---|---|
| A1 | Give `change-booking.spec.ts` its own day (e.g. offset 140/141, retry +10), different from `cancel-booking`'s 120 | ~5–10 s, and removes the 4 permanent "flaky" results | None: it fixes a test bug |
| A2 | Drop the 9 `expectNoNewEmail` windows in `auto-booking-after-login.spec.ts`. Every one sits next to a `bookingsIn` / `freeSeats` assertion that already proves no second booking exists. The backend sends a confirmation only after `saveBooking` succeeds (`reservation-controller.ts:83-88`, asserted in `reservation-controller.unit:171` and `booking-confirmation-email.integration:190-221`). If the team wants to keep a check, wait about 1 s once instead of 5 s. | **~40–45 s** | Low. The spec header (`:34`) chose the window on purpose; this is a team decision. |
| A3 | `change-booking.spec.ts:713`: remove the first 3 s window. The final window at `:726` already fails on a late email. Optionally lower `NO_MORE_EMAILS_WINDOW_MS` to 1 s. | 3–5 s | Low |
| A4 | Log in through the API and inject the cookie (or a Playwright `storageState` setup project per role) in the specs where login is not under test. `change-booking` and `cancel-booking` already hold a logged-in API context per test. | ~10–30 s (estimate) | Low. Keep real UI login in `first-login` and `auto-booking-after-login`. |
| A5 | `npx playwright install --with-deps chromium` (only the browser in use), optionally cached on `~/.cache/ms-playwright` | ~5–10 s | None |
| A6 | Skip `e2e-ci` and `frontend-ci` with a job-level `if:` driven by a changed-paths filter (e.g. `dorny/paths-filter`) when a PR only touches `backend/src/tests/**`, `docs/**` or `*.md`. Use job-level skips, not workflow-level `paths`: skipped jobs satisfy required checks, but a workflow that never starts leaves them pending. | **The whole 202 s** on 21 of the last 60 merged PRs (test-only or docs-only) | Low |
| A7 | Add `concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }` | Runner minutes when a branch is pushed several times in a row | None |
| A8 | Backend: drop `fileParallelism: false` / `maxWorkers: 1` in `backend/vitest.config.mts`. Each fork has its own `:memory:` database, and the setting dates from the initial scaffold (`4c2db71`). Measured locally: **55 s → 17 s** with 4 workers, 1753 / 1753 passing. | ~20 s of `backend-ci`, not on the critical path | Low |
| A9 | Backend: log in once per file (`beforeAll` agents). Sessions live in the in-memory express-session store and `deserializeUser` does not read the DB (`auth-service.ts:33-35`), so they survive `resetTestDatabase()`. Alternatively, make the scrypt cost configurable and lower it in `tests/fixtures/test.env`. | Up to ~60 % of the 31.6 s of integration test time (≈ 227 `loginAs` call sites × 50–78 ms). Mostly overlaps with A8 in wall time. | Low; tests that log out keep their own login |
| A10 | Backend: silence `printSeedSummary` (`database/seed/index.ts`) when `SEED_MODE=fixed`. It prints the seed after every reset: the backend CI log is ~7,900 lines, almost all of it seed output. | Log size and some I/O | None |

### B. E2E tests to remove or merge

Here "merge" means folding a test into one that already pays the same login and setup, and moving its unique assertions over. Each row keeps every acceptance criterion covered at E2E level.

| Spec | Remove | Merge | Covered instead by |
|---|---|---|---|
| `auto-booking-after-login` | Staff loop `:378`: keep one role (the frontend treats any non-hiker the same way) | `:243` and `:267` into `:219` (same setup: slot, hiker, check, login, book) | Same spec |
| `change-booking` | `:384` (the API version of `:357`); `:333` (another day: `:357` also changes the date); `:476` and `:505` (MH-01 seating algorithm, already covered by `booking-rules.unit:124,132` and `change-booking-route.integration:353,372`) | `:406` into `:697` (same UI path up to the "not changed" alert); `:595` into `:565` (same card, second edit) | `:357`, `:697`, `:565`, integration `:340-:372`, `:502` |
| `cancel-booking` | `:211` (another hiker books the freed seats): identical to `cancel-booking-route.integration:235`, and `:153` already shows the free seats going back up | `:241` + `:264` (cancel with changes closed / after the slot): one test, two bookings | integration `:235`, `:254` |
| `check-availability` | `:271` (visitor → login → booking: the same path as `auto-booking-after-login:219`, which also books); the employee case of the staff loop `:310` | `:167` into `:220`; `:204` into `:185` | `auto-booking:219`, same spec |
| `define-slot-capacity` | `:90` (warden can use the page: `repeat-weekly-schedule:201` runs as warden) | `:84` into `:98`; `:301` into `:98`; `:164` + `:180` into `:140`; `:207` + `:219` into `:195`; `:254` + `:274` into `:119` | Same spec, `slot-setup.integration:533,549` |
| `repeat-weekly-schedule` | `:95` and `:100` (visitor / hiker blocked from the staff pages: the same `ProtectedRoute` is checked in `define-slot-capacity:67,73`) | `:108` into `:117` | `define-slot-capacity:67,73` |
| `reserve-for-hiker` | (optional) `:96`, `:101`: the same guard as above | `:173` (duplicate refused) into `:109` (same setup, continue with "New reservation") | `define-slot-capacity:67,73`; `reserve-for-hiker.integration:227` |
| `first-login` | `:194` (staff creates an account and sees the initial password: the same flow as `reserve-for-hiker:145`; move its one extra text assertion there); `:319` (forgot-password for an unknown address: the frontend cannot tell the cases apart, `first-login.integration:339` asserts identical answers, and the test pays a 3 s window) | `:224` into `:268` (same setup) | `reserve-for-hiker:145`, `first-login.integration:339` |
| `party-requirements` | `:218` and `:246`: API only, no UI, the same cases as `reservation-route.integration:95-113,220,250` and `provide-party-requirements.integration:40,55,123` | none | Integration |
| `booking-confirmation-email` | `:229` (HTML escaping through an API booking): `booking-confirmation-template.unit:78-104`, `booking-confirmation-email.integration:138` | none | Unit + integration |
| `book-table` | none | `:42` (button disabled until a time is picked) into `:32` | Same spec |

Result: **94 → about 59 tests** (16 removed, 19 merged; 2 more removals optional). At the measured ~1 s per test without fixed waits, that is **about 25–40 s** (estimate).

### C. Integration tests to remove or merge (backend-ci only)

All of these are low-risk duplicates found by the static review. Nearly all of their cost is the scrypt login: once A9 is done, deleting them saves about 0.3 s in total, so treat them as maintenance clean-up.

| File | Tests → after | What goes | Saves today |
|---|---|---|---|
| `slot-setup` | 81 → ~27 | 17 of 19 cases in the 400 table (`:252`), repeated access cases, overlap shapes that belong in `slot-capacity-dao`, availability cases duplicated from `check-availability` (`:603, :613, :619`) | ~3.0 s |
| `change-booking-route` | 56 → ~32 | Validation tables (`:172, :205, :225`), warden 403 (`:124`), branch duplicates (`:385, :491, :539, :565`) | ~2.4 s |
| `reservation-route`, `book-table`, `provide-party-requirements`, `booking-confirmation-email` | 76 → ~38 | Validation tables (`reservation-route:46-63, :95-113`), duplicate branches; then merge the remaining `book-table` and `provide-party` tests into `reservation-route` (−2 files) | ~2.2 s |
| `first-login`, `account-route`, `account-dao` | 51 → ~33 | Mergeable tests with the same setup (`first-login:191, :208, :218+:231, :253+:272, :497, :513, :538`), validation tables | ~1.9 s |
| `reserve-for-hiker`, `hiker-search` | 55 → ~29 | Validation rows (also in `reserve-for-hiker-route.unit:209`), second cases of single-branch `it.each` tables | ~1.5 s |
| `weekly-schedule` | 35 → ~18 | 9 of 11 cases in the 400 table (`:355`), duplicate copy and replace cases | ~1.0 s |
| `cancel-booking-route` | 21 → ~14 | id table (`:131`), warden 403, 2 of 3 "no time limit" cases | ~0.5 s |
| `check-availability`, `slot-route` | 33 → ~20, and merge the two files | Validation tables, anonymous / 404 duplicates | ~0.5 s |

### D. Low-value unit tests (maintenance only, about 0 s of CI)

The 1333 unit tests run in 2 s in total, so deleting them does not lighten CI. They are still worth trimming because they slow down every change to a schema or mock:

- **Testing the library**: zod type, `object()`, `email()`, unknown-field stripping and `iso.datetime` tables (`slot-dto.unit:40,380,467`, `account-dto.unit:78,93,98`, `reservation-dto.unit:70-86`, `hike-dto.unit:43`, `weekly-schedule-dto.unit:48,89`), `crypto` determinism (`first-login-services.unit:154,173`), Express 404 for an unknown method (`slot-availability-route.unit:220`).
- **The same schema tested again in every consumer**: date and time cases (`reservation-dto.unit:38-60` vs `slot-dto.unit:23,106`), password lengths ×3 (`first-login-dto.unit:48,119,133`), route 400 tables that copy the DTO tables row by row (`reserve-for-hiker-route.unit:209`, 26 rows; `slot-availability-route.unit:112`, 15 rows).
- **Mock echo and tautologies**:
  - "returns what the DAO / controller mock returned" and "lets a DAO error through" tests in every controller, DAO and route file;
  - SQL-text regex tests (`hiker-dao.unit:34-102`);
  - `slot-menu-dto.unit:41` (`expect(A).toBe(A)`);
  - `slot-controller.unit:94,210` ("does not create bookings", though `saveBooking` is never imported);
  - `booking-dao.unit:281` (a `void` function "returns nothing").
- **Duplicate files**: all of `slot-capacity-route.unit` (27 tests) is a subset of `slot-route.unit`. `hiker-dao.unit` belongs in `reserve-for-hiker-dao.unit`. `slot-menu-*`, `hike-*` and `account-controller` / `middleware-service` can be merged into their neighbours. Each merged file saves one vitest fork (≤ 0.4 s with the current serial setup).

## 6. Expected effect

| | Today | After A1–A5 | After A + B |
|---|---|---|---|
| Playwright step | 164 s | ~100–110 s | ~65–80 s |
| `e2e-ci` job (critical path) | 202 s | ~135–145 s | ~100–115 s |
| `backend-ci` job | 57 s | ~35 s with A8 | ~30 s with A8 + A9 |
| PRs that only touch backend tests or docs | 202 s | ~60 s (A6: backend job only) | same |

The E2E figures are estimates, since per-test durations are not available; the fixed waits (≥ 54 s) and the four deterministic retries are measured facts. To measure the effect, have CI upload the Playwright JSON report: add `['json', { outputFile: 'results.json' }]` to the CI reporters and an `actions/upload-artifact` step.

## 7. Gaps to close (these add tests)

Removing the duplicates above frees time for the tests that are missing. The Definition-of-Done gaps first:

1. MH-10 menus: route unit tests, integration tests for `PUT /slots/menu` and `GET /slots/menus` (the `getPreviousMenus` SQL never runs against a real DB), then UI and E2E. The "only before the slot" rules are not implemented.
2. Unit tests for `notifications/booking-change.ts` and `booking-change-template.ts`, and for `routes/auth-route.ts`.
3. Mock `notifyBookingChanged` in `change-booking-route.integration` (and `notifyBookingCreated` in `cancel-booking-route.integration`), as `slot-setup.integration:10` does.
4. E2E: the 2-hour booking cutoff (MH-01), staff booking after the slot has started and search by name or phone (MH-07).
5. MH-20 hikes: route, integration and E2E once the route exists.
6. Frontend: consider a few Vitest unit tests for pure helpers (`searchQueryFor`, `slotSetup.utils`, `changePassword`). Today a frontend bug is only caught by a ~1 s E2E test, or not at all.
