# Testing strategy

## Shape: the testing trophy

Most of the effort goes into integration tests. They run the real backend and a real, in memory, database, so they catch what users actually hit.

| Level | Amount of tests | Question it answers |
|---|---|---|
| E2E | few | Can a user complete the story in the browser? |
| Integration | most | Does the API do what the story says, with the real database? |
| Unit | some | Is the business rule right? |

## Levels

| Level | What is tested |
|---|---|
| Unit | Business logic and shared utilities inside `backend/src/domain/`, `backend/src/controllers/` and `backend/src/services/`, along with email delivery in `backend/src/notifications/` |
| Integration | Routers, including the HTTP layer |
| E2E | Frontend and backend together |

DAOs and DTOs have no tests on their own: coverage will come from integration testing. Similarly the frontend has no unit or integration tests: it is tested only through E2E.

### Unit tests

Unit tests cover business logic expressed inside `backend/src/domain/` and `backend/src/controllers/`, along shared utilities in `backend/src/services/` and email delivery in `backend/src/notifications/`. Not every file inside `backend/src/services/` is tested (you can find coverage exclusion inside [vitest config](/backend/vitest.config.mts)) as most of them are function without any real logic inside them. Other layers are skipped because they contain trivial logic that is covered by integration and E2E tests.

Unit tests need to mock collaborators of the unit being tested. They should not test how collaborators are used: no assertion on how many times a collaborator has been called or on its input parameters. Assert only on what the unit returns or throws, to avoid coupling tests with the code itself.

When a rule depends on the current time, control it with `vi.setSystemTime`, or pass "now" as a parameter (like `isBookingOpen` in `backend/src/domain/booking-rules.ts`).

### Integration tests

They are the main safety net. One file per feature or component (`<feature/component>.integration.test.ts`). Components to be tested are inside `backend/src/routes/` and all tests need to get through the HTTP layer using `supertest`. Each feature's integration tests must:

- Cover every acceptance criterion of the story with at least one test
- Access: every endpoint is tested with every role (visitor, hiker, employee, warden) in the file of its feature
- Validation: one test per rule of each field the API defines. A required field gets a test where it is missing, each limit of a range gets its own (for example `password` "required, 8 to 128 characters": missing, 7 characters, 129 characters). Do not test `zod`'s own checks (wrong type, not an object, unknown field stripped).
- Check results through the API (a follow-up `GET`) when it exposes them. Read the database only for effects no endpoint shows (a password hash, a stored reset token, "nothing was saved after a refused request"). Write to the database directly only to set up data that no endpoint can create (a slot without tables, a booking in a past week); otherwise create it through the API.
- An exception is made for external collaborators, such as the mail sender service. Mock `notifications/mail-sender` with the shared fake (`vi.mock("../../notifications/mail-sender", () => import("../fake-mail-sender"))`) and assert on its `inbox`, including that none was sent. To prove that nothing was sent without waiting, trigger a later email that must be sent and check that it is the only one in the inbox (emails go out in request order).

### E2E tests

One (or more, if needed) spec per story, kept small:

- the happy path of the story;
- at most two main failures, as the user sees them (for example the slot is full, or the booking is less than 48 h away);
- UI behaviour that no other test can cover, only when it is part of the story (for example a role that must not see a page).

Not in E2E:
- validation done by the server, already covered by integration tests (validation done by the page before sending is covered only by E2E tests, so it is allowed);
- API-only requests with no browser step;
- one test per role when the UI does not differ between roles;
- proving that "nothing happened" by waiting: integration tests check it.

## Writing robust tests

### Tests must not depend on the implementation

A refactor that keeps the behaviour must not break any test. If it does, the test is wrong. Some rules to write robust tests:

- Go through the public entry point: the HTTP API, an exported `domain/` or controller function, the page as a user sees it.
- Assert outcomes, not calls: do not assert SQL text, private helpers or the order of internal calls. Do not test the libraries: zod, Express, luxon, crypto.
- No assertion that only re-reads the value the test itself gave to a mock.

As a result, functions of the family `.toHaveBeenCalled*()` are heavily discouraged, and need to be used sparingly, only when truly needed. A comment explaining why is appreciated as well.

### Test data and isolation

- **Unit**:
  - No database.
  - Build the input in the test.
- **Integration**:
  - `resetTestDatabase()` before each test; the fixed seed is in `backend/src/tests/fixtures/seed.sql`.
  - Log each role in once per file (`beforeAll`): sessions live in memory and survive the reset. Tests that log out or change a password log in on their own.
  - When a rule depends on the time, fake only the date (`vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime`). Restore it with `vi.useRealTimers()` in `afterEach`.
- **E2E**:
  - Create data through the API, not the UI. Log in through the API unless login is what the test is about.
  - Write to the backend's database (`insertIntoBackendDb` in `e2e/tests/helpers/backend-db.ts`) only to set up data that no endpoint can create (a hike already overdue).
  - Each spec works on its own days (today + an offset that no other spec uses, listed in `e2e/tests/helpers.ts`). Tests run in parallel also inside a spec, so tests of the same spec use different days or non-overlapping slots. 

### Time

- No fixed waits (`waitForTimeout`, polling for a set time to prove that nothing happens). Wait for a condition with `expect.poll` or a web-first assertion.
- Tests must be able to run in parallel: they must not depend on the order of the files or share data with other files.
- CI does not retry failed tests. A test that fails only sometimes is a bug: fix it, do not re-run the job until it passes.
