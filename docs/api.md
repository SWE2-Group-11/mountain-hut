# API

Base URL: `http://localhost:3000/api/v1`

## Accounts

### POST /accounts - Register a hiker account

- **Description:** registers a new account; every registered account is a hiker account. The user is not logged in by the registration
- **Authentication:** not required
- **Request body:**
  - `fullname`: required string with at least one non-space character; surrounding spaces are removed
  - `mobile_number`: required string with at least one non-space character; surrounding spaces are removed
  - `email`: required, valid email address; stored lowercase, so it is case-insensitive for registration and login
  - `password`: required string, 8 to 128 characters (`PASSWORD_MIN_LENGTH`/`PASSWORD_MAX_LENGTH` in `backend/src/config/config.ts`); stored as a salted hash, never in plain text. Login accepts any non-empty password, so the limits never lock out existing accounts
  - `notes`: optional string, at most 200 characters after removing surrounding spaces; `null` if omitted
  - `emergency_contact`: optional string, at most 200 characters after removing surrounding spaces; `null` if omitted
  - Any other field (e.g. `role`) is ignored
- **Responses:**
  - `201 Created`: account created; returns `id`, `email`, `role` (always `"hiker"`) and `must_change_password` (always `false`)
  - `400 Bad Request`: missing or invalid request fields, a password shorter than 8 or longer than 128 characters, or `notes`/`emergency_contact` longer than 200 characters
  - `409 Conflict`: an account (hiker or staff) with the same email already exists
  - `500 Internal Server Error`: unexpected server error

### GET /accounts - Search hiker profiles

- **Description:** searches hiker profiles: registered hikers and temporary hikers (hikers without an account, created by a staff booking). Staff accounts are never returned
- **Authentication:** required
- **Permissions:** employee, warden
- **Query parameters:** at least one is required; when several are given they are combined with AND. Any other parameter is rejected
  - `name`: partial, case-insensitive match on the full name; surrounding spaces are removed
  - `phone`: partial match on the mobile number; spaces are ignored
  - `email`: exact, case-insensitive match; only registered hikers have an email, so temporary hikers never match
- **Ordering:** by full name; at most 50 results
- **Responses:**
  - `200 OK`: returns the matching hikers, each with `id` (account id, `null` for a temporary hiker), `bookingId` (booking of a temporary hiker, `null` for a registered hiker), `fullname`, `mobile_number`, `email` (`null` for a temporary hiker) and `hasAccount`; a temporary hiker is returned only while its booking is active (slot not started yet), and its `bookingId` is the `reservationId` to use in `/reservations/:reservationId`; returns `[]` if no hiker matches
  - `400 Bad Request`: no search parameter, an empty parameter, an invalid `email`, or an unknown parameter
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions
  - `500 Internal Server Error`: unexpected server error

### PUT /accounts/current/password - Change the password

- **Description:** changes the password of the logged-in account. Accounts created by staff with a temporary password have `must_change_password: true` in the login response: until they call this endpoint, every other route that requires authentication answers `403 Forbidden` ("Password change required"). The change clears the flag (also in the current session) and invalidates any pending reset link
- **Authentication:** required; allowed even while `must_change_password` is `true`
- **Request body:**
  - `current_password`: required, non-empty string
  - `new_password`: required string, 8 to 128 characters, different from `current_password`
- **Responses:**
  - `200 OK`: password changed; returns `id`, `email`, `role` and `must_change_password` (`false`)
  - `400 Bad Request`: missing or invalid request fields
  - `401 Unauthorized`: user is not authenticated, or `current_password` is wrong
  - `404 Not Found`: the account no longer exists
  - `500 Internal Server Error`: unexpected server error

### POST /accounts/password-reset - Request a password reset email

- **Description:** if a hiker account has this email, sends it a link to `<CLIENT_ORIGIN>/reset-password?token=<token>`. The link expires after 24 hours, works only once and replaces any earlier link. A new email is sent at most every 5 minutes per account. Staff accounts never receive the email
- **Authentication:** not required
- **Request body:**
  - `email`: required, valid email address; case-insensitive
- **Responses:**
  - `202 Accepted`: always, whether or not the email is registered or the email was sent, so the endpoint does not reveal which addresses have an account
  - `400 Bad Request`: missing or invalid `email`
  - `500 Internal Server Error`: unexpected server error

### POST /accounts/password-reset/confirm - Set a new password with a reset link

- **Description:** sets a new password with the token of a reset email and clears `must_change_password`. Sessions already open are not logged out
- **Authentication:** not required
- **Request body:**
  - `token`: required, the `token` query parameter of the link, at most 256 characters
  - `new_password`: required string, 8 to 128 characters
- **Responses:**
  - `204 No Content`: password changed
  - `400 Bad Request`: missing or invalid request fields, or the token is unknown, already used, replaced by a newer link or expired
  - `500 Internal Server Error`: unexpected server error

## Service

### GET /slots - Get slots for the selected date

- **Description:** get the slots available for the selected date, including their booking availability
- **Authentication:** not required
- **Query parameters:**
  - `date`: required date, formatted `YYYY-MM-DD`
  - `includeFull`: optional, `true` or `false` (default `false`); `true` also lists the full slots (`available_seats` is `0`), whose waiting list can be joined with `POST /reservations/waiting-list`
- **Responses:**
  - `200 OK` returns the bookable slots for the day, ordered by start time, or `[]` if none are bookable. A slot is bookable if it starts in 2 hours or more, has tables and, unless `includeFull` is `true`, has at least one free seat. Each slot includes `date`, `start_time`, `duration` in minutes, `total_seats`, `available_seats`, and `menu`. The `menu` field contains the original Markdown string or `null` if no menu has been set.
  - `400 Bad Request`: missing date or invalid date, or `includeFull` other than `true` or `false`
  - `500 Internal Server Error`: unexpected server error

### GET /slots/availability - Check availability for a party

- Checks whether a party can be seated in the selected slot and proposes a table arrangement.
- This endpoint is public.
- **Query parameters**
  - `date` is required in `YYYY-MM-DD` format.
  - `slot` is the required start time in `HH:mm` format.
  - `partySize` is required as a positive safe integer in decimal digits, without leading zeros.
- **Responses**
  - `200 OK` returns an object with `available` and `menu`. Each item in `available` contains `tableNumber` and `assignedSeats`. The array is empty when booking has closed for the slot or the party cannot be seated. The `menu` field contains the original Markdown string or `null` if no menu has been set.
  - `400 Bad Request` indicates a missing or invalid query parameter.
  - `404 Not Found` indicates that the requested slot does not exist.
  - `500 Internal Server Error` indicates an unexpected server error.

### GET /slots/configurations - Get saved slots configurations

- **Description:** returns the table configurations of existing slots, so that they can be reused through `copyFrom` when creating a slot
- **Authentication:** required
- **Permissions:** employee, warden
- **Query parameters:**
  - `from`: optional inclusive start date, formatted `YYYY-MM-DD`
  - `to`: optional inclusive end date, formatted `YYYY-MM-DD`
  - `limit`: optional positive integer; defaults to 20, maximum 100
- **Ordering:** most recent dates first, with the latest start time first within the same date
- **Responses:**
  - `200 OK`: returns the list of configurations; returns `[]` if no configuration exists. Each configuration contains:
    - `date`: date of the slot, formatted `YYYY-MM-DD`
    - `startTime`: start time of the slot, formatted `HH:mm`
    - `endTime`: end time of the slot, formatted `HH:mm`
    - `tables`: array of objects, each containing `tableNumber` and `seats`
    - `totalSeats`: sum of the seats of all the tables
  - `400 Bad Request`: invalid `from`, `to` or `limit`, or `from` > `to`
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions
  - `500 Internal Server Error`: unexpected server error

### POST /slots - Create a slot

- **Description:** creates a slot for a specific date and time interval, with the tables and seats available in it
- **Authentication:** required
- **Permissions:** employee, warden
- **Request body:**
  - `date`: required, formatted `YYYY-MM-DD`
  - `startTime`: required, formatted `HH:mm`
  - `endTime`: required, formatted `HH:mm`, later than `startTime`
  - `tables`: non-empty array of objects
    - `tableNumber`: required positive integer, unique within the array
    - `seats`: required positive integer
  - `copyFrom`: object identifying an existing slot whose tables and seats are copied
    - `date`: required, formatted `YYYY-MM-DD`
    - `startTime`: required, formatted `HH:mm`
  - Exactly one of `tables` and `copyFrom` is required
- **Responses:**
  - `201 Created`: returns the created slot (`date`, `startTime`, `endTime`, `tables`, `totalSeats`)
  - `400 Bad Request`: missing fields, invalid values (including `endTime` not after `startTime` or duplicate `tableNumber`), both or neither of `tables` and `copyFrom` provided, or the slot referenced by `copyFrom` has no tables
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions
  - `404 Not Found`: the slot referenced by `copyFrom` does not exist
  - `409 Conflict`: the slot overlaps an existing slot on the same date (slots that only touch, such as 12:00-13:00 and 13:00-14:00, do not overlap)
  - `500 Internal Server Error`: unexpected server error

### POST /reservations - Create a reservation

- **Description:** create the reservation to book a table, optionally declaring the dietary requirements of the party. A hiker books for themself; an employee book on behalf of the hiker described in `hiker`
- **Authentication:** required
- **Permissions:** hiker, employee, warden
- **Request body:**
  - `date`: required, formatted `YYYY-MM-DD`
  - `slot`: required, start time of the slot, formatted `HH:mm`
  - `partySize`: required positive integer
  - `requirements`: optional list of objects, each describing the dietary requirements of a subset of the party; if omitted, no dietary requirements are declared
    - `hasAllergies`: required boolean
    - `details`: required string with at least one non-space character, describing the people of the subset and their dietary restrictions or allergies (e.g. `"2 vegetarians"`)
  - `hiker`: required for staff, ignored for hikers; who the booking is for, selected by `mode` (no other fields are accepted in a staff request):
    - `{ "mode": "existing", "hikerId" }`: an existing hiker account (positive integer id)
    - `{ "mode": "temporary", "fullname", "mobile_number"? }`: a hiker without an account
    - `{ "mode": "registered", "fullname", "mobile_number", "email", "notes"?, "emergency_contact"? }`: creates a hiker account (with a generated initial password that must be changed) and books for it
- **Rules for staff:** the booking is allowed until the slot starts (the 2-hour cutoff applies only to hikers); no booking confirmation email is sent. In `registered` mode, the initial password is emailed to the new hiker after the booking is saved, in the background: if the email fails, the booking and the account stay valid and the password is still returned in the response
- **Responses:**
  - `201 Created` returns the booking details (`id`, `date`, `slot`, `partySize`, `seatings`) and the declared dietary requirements (`requirements`, each with `hasAllergies` and `details`).
    - For hikers, `menu` contains the booked slot's original Markdown or `null` if no menu has been set. The booking confirmation screen can use this field.
    - For staff, the response includes `hikerId` (`null` for a temporary hiker) and, in `registered` mode, `initialPassword` (format `MH-` followed by 8 digits), which is also emailed to the hiker.
  - `400 Bad Request`: missing or invalid request fields (including missing or empty `details` in a requirement, or a missing/invalid `hiker` in a staff request), slot that does not exist (hiker), slot that starts in less than 2 hours (hiker), or slot that has already started (staff)
  - `401 Unauthorized`: user is not authenticated
  - `404 Not Found`: (staff) the slot or the `existing` hiker does not exist
  - `409 Conflict`: the hiker already has a booking in the same slot (date and time), the requested capacity is no longer available (a hiker can then join the waiting list with `POST /reservations/waiting-list`), or (staff, `registered` mode) an account with the given email already exists
  - `500 Internal Server Error`: unexpected server error

### POST /reservations/waiting-list - Join the waiting list of a full slot

- **Description:** puts the hiker on the waiting list of a slot that has no room for the party, with the party size and the optional dietary requirements. Joining is allowed until the slot starts
  - when seats free up before the slot starts, they are offered to the waiting request with the largest party that fits (the earliest request among equal sizes); several offers can be pending at once
  - the hiker is notified by email and has 6 hours, but not later than the slot start, to accept the offer with `POST /reservations/:reservationId/acceptance`; while the offer is pending, its seats are held. An offer not accepted in time is removed and the seats are offered to the next request
  - when the slot starts, all its waiting requests and pending offers are removed, without notification
  - waiting requests and offers are listed by `GET /reservations`, and withdrawn or declined with `DELETE /reservations/:reservationId`
- **Authentication:** required
- **Permissions:** hiker
- **Request body:** the same as `POST /reservations` for a hiker:
  - `date`: required, formatted `YYYY-MM-DD`
  - `slot`: required, start time of the slot, formatted `HH:mm`
  - `partySize`: required positive integer
  - `requirements`: optional list of objects, each describing the dietary requirements of a subset of the party; if omitted, no dietary requirements are declared
    - `hasAllergies`: required boolean
    - `details`: required string with at least one non-space character
- **Responses:**
  - `201 Created` returns the waiting request: `id`, `date`, `slot`, `partySize`, `seatings` (always `[]`), `requirements`, `menu` (original Markdown of the slot, or `null` if no menu has been set) and `status: "waiting"`
  - `400 Bad Request`: missing or invalid request fields, slot that does not exist or has already started, or party larger than the total capacity of the slot
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user is not a hiker, or must change their password
  - `409 Conflict`: the hiker already has a reservation, waiting request or offer in the same slot, or the slot still has enough seats for the party (book it with `POST /reservations`)
  - `500 Internal Server Error`: unexpected server error

### POST /reservations/:reservationId/acceptance - Accept a waiting list offer

- **Description:** accepts a pending waiting list offer of the hiker: the held seats become a confirmed reservation and the booking confirmation email is sent. The offer must be accepted before its `offerExpiresAt` (see `GET /reservations`)
- **Authentication:** required
- **Permissions:** hiker
- **Path parameters:**
  - `reservationId`: required positive integer, reservation identifier
- **Responses:**
  - `204 No Content`: offer accepted; no response body
  - `400 Bad Request`: invalid `reservationId`
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user is not a hiker, must change their password, or the reservation belongs to another user
  - `404 Not Found`: the reservation does not exist (an expired offer is removed)
  - `409 Conflict`: the reservation is not a pending offer, or the offer has expired
  - `500 Internal Server Error`: unexpected server error

### PATCH /reservations/:reservationId - Update a reservation

- **Description:** updates a reservation. When the slot or the party size changes, the seats are released and assigned again
  - a hiker can change only their own reservations, up to 48 hours before the original slot, to a slot starting at least 2 hours from now
  - the staff (employee, warden) can change any reservation until the original slot starts, to a slot that has not started yet, and can also choose the tables; if it belongs to a registered hiker, the hiker is notified by email
- **Authentication:** required
- **Permissions:** hiker, employee, warden
- **Path parameters:**
  - `reservationId`: required positive integer, reservation identifier
- **Request Body:**
  - `date`: optional date, formatted `YYYY-MM-DD`
  - `slot`: optional start time of the slot, formatted `HH:mm`
  - `partySize`: optional positive integer
  - `requirements`: optional list of objects; when provided, replaces all the previous requirements (an empty list removes them)
    - `hasAllergies`: required boolean
    - `details`: required string describing dietary restrictions or preferences
  - `seatings` (staff only; for a hiker it is discarded, so a body with only `seatings` is empty): optional list of the tables the party sits at, replacing the automatic assignment
    - `table_number`: required positive integer, a table of the slot; each table at most once
    - `assigned_seats`: required positive integer, at most the free seats of that table
    - the `assigned_seats` must add up to the party size
    - the list must not use more tables than the automatic assignment would
  - At least one field must be provided
- **Responses:**
  - `200 OK` returns the updated reservation (`id`, `date`, `slot`, `partySize`, `seatings`, `requirements`, `menu`). The `menu` field contains the original Markdown for the slot after the update, or `null` if no menu has been set.
  - `400 Bad Request`: invalid `reservationId`, empty body, invalid fields; for a hiker, change attempted less than 48 hours before the original slot, or requested slot starting in less than 2 hours; for the staff, original or requested slot already started, or `seatings` not matching the party size, with a table not in the slot, or using more tables than needed
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user must change their password, or, for a hiker, the reservation belongs to another user
  - `404 Not Found`: the reservation or requested slot does not exist
  - `409 Conflict`: the reservation is a waiting list request or a pending offer (only confirmed reservations can be changed), the hiker already has a reservation in the requested slot, insufficient availability, or (staff) a chosen table without enough free seats
  - `500 Internal Server Error`: unexpected server error

### GET /reservations - Get the active reservations of a hiker

- **Description:** returns the active reservations (slot not started yet) of a registered hiker
  - a hiker gets their own reservations; the query string is ignored
  - the staff (employee, warden) get the reservations of the hiker given in `hikerId` (the `id` returned by `GET /accounts`); a temporary hiker has no account, so its reservation is read with `GET /reservations/:reservationId`
- **Authentication:** required
- **Permissions:** hiker, employee, warden
- **Query parameters (staff only):**
  - `hikerId`: required positive integer, account id of a registered hiker. Any other parameter is rejected
- **Responses:**
  - `200 OK` returns the reservations ordered by slot date and time, or `[]` if none match. Each reservation includes `id`, `date`, `slot`, `partySize`, `seatings`, `requirements`, and `menu`. The `menu` field contains the original Markdown for the booked slot, or `null` if no menu has been set.
    - Waiting list requests include `status: "waiting"` and have an empty `seatings` array. Pending offers include `status: "offered"` and `offerExpiresAt`, a UTC timestamp (e.g. `"2026-12-20T15:30:00Z"`), the earlier of 6 hours after the offer and the slot start. Confirmed reservations omit both fields. An offer not accepted in time is no longer returned.
  - `400 Bad Request`: (staff) missing or invalid `hikerId`, or an unknown parameter
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions, or must change their password
  - `404 Not Found`: (staff) the hiker does not exist
  - `500 Internal Server Error`: unexpected server error
  
### GET /reservations/:reservationId - Get a reservation

- **Description:** returns any reservation, of a registered or a temporary hiker, whether or not its slot has started; used by the staff before changing or cancelling it
- **Authentication:** required
- **Permissions:** employee, warden
- **Path parameters:**
  - `reservationId`: required positive integer, reservation identifier (for a temporary hiker, the `bookingId` returned by `GET /accounts`)
- **Responses:**
  - `200 OK` returns the reservation: `id`, `date`, `slot`, `partySize`, `seatings`, `requirements`, `menu` (original Markdown of the slot, or `null` if no menu has been set) and `hikerId` (account id of the hiker, `null` for a temporary hiker)
  - `400 Bad Request`: invalid `reservationId`
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions, or must change their password
  - `404 Not Found`: the reservation does not exist
  - `500 Internal Server Error`: unexpected server error

### DELETE /reservations/:reservationId - Cancel a reservation

- **Description:** cancels a reservation, withdraws a waiting list request or declines a pending offer. This endpoint has no cancellation deadline.
  - When a cancellation or decline releases seats before the slot starts, the system offers them to eligible parties on the waiting list.
  - a hiker can cancel only their own reservations
  - The warden can cancel any reservation. The system sends the standard cancellation email when the warden cancels a confirmed reservation belonging to a registered hiker.
- **Authentication:** required
- **Permissions:** hiker, warden
- **Path parameters:**
  - `reservationId`: required positive integer, reservation identifier
- **Responses:**
  - `204 No Content`: reservation cancelled; no response body
  - `400 Bad Request`: invalid `reservationId`
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user is neither a hiker nor the warden (employees included), must change their password, or, for a hiker, the reservation belongs to another user
  - `404 Not Found`: the reservation does not exist
  - `409 Conflict`: the reservation could not be cancelled (hiker only)
  - `500 Internal Server Error`: unexpected server error

### POST /slots/copy-week - Repeat a weekly schedule

- **Description:** copies the slots, tables and seats of a week into one or more later weeks, so that recurring slots do not have to be configured one by one; bookings are never copied. A target week without reservations has its existing schedule completely replaced; if any target week has reservations, nothing is copied. All the target weeks are copied together, or none is. The copied slots can later be adjusted individually
- **Authentication:** required
- **Permissions:** employee, warden
- **Request body:**
  - `sourceWeekStart`: required, Monday of the week to copy, formatted `YYYY-MM-DD`
  - `targetWeekStarts`: required non-empty array (at most 52 elements) of Mondays of the weeks receiving the copy, formatted `YYYY-MM-DD`; no duplicates, must not contain `sourceWeekStart`, each week must start after the current week (Europe/Rome)
- **Responses:**
  - `201 Created`: returns `sourceWeekStart` (Monday date of the copied week), `targetWeekStarts` (dates of Mondays of the weeks that received the copy, without duplicates) and `slotsPerWeek` (number of slots copied into each target week)
  - `400 Bad Request`: missing or invalid fields (dates that are not Mondays, duplicate target weeks, source week among the targets, more than 52 targets), or a target week that has already started or is in the past
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions
  - `404 Not Found`: the source week has no slots to copy
  - `409 Conflict`: a target week already has reservations, so its schedule cannot be replaced; nothing was copied
  - `500 Internal Server Error`: unexpected server error

### GET /hikes - Get the authenticated hiker's hikes

- **Description:** returns all the hikes registered by the authenticated hiker, in any state, so the hiker can see them and choose which one to confirm. The state is computed at request time from the hike times
- **Authentication:** required
- **Permissions:** hiker
- **Responses:**
  - `200 OK`: returns the hikes, most recent planned departure first, or `[]` if none exist. Each hike includes `id`, `destination`, `route`, `passagePoints`, `plannedDepartureAt`, `expectedReturnAt`, `completedAt`, `partySize` (`null` if not declared), `partyMembers` (each with `id`, `fullName` and `mobileNumber`, `null` if not provided; `[]` if none) and `status`, one of:
    - `registered`: not departed yet;
    - `active`: departed and not confirmed yet;
    - `overdue`: active, and the expected return time has passed;
    - `completed`: confirmed after departure;
    - `cancelled`: confirmed before departure
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required role or must change their password
  - `500 Internal Server Error`: unexpected server error

### POST /hikes - Register a hike

- **Description:** registers a planned hike for the authenticated hiker before departure, optionally with the size of the party and the details of the known party members
- **Authentication:** required
- **Permissions:** hiker
- **Request body:**
  - `destination`: required non-blank string, name of the destination
  - `route`: required non-blank string, description of the route
  - `passagePoints`: optional array of non-blank strings, in route order. Defaults to `[]`
  - `plannedDepartureAt`: required future departure time in UTC, formatted `YYYY-MM-DDTHH:mm:ssZ`
  - `expectedReturnAt`: required expected return time in the same format, later than `plannedDepartureAt`
  - `partySize`: optional positive integer, number of people taking part, the hiker included. If omitted, the party size is unknown
  - `partyMembers`: optional array of the known party members other than the hiker, possibly only some of them. Defaults to `[]`. If `partySize` is given, at most `partySize - 1` members
    - `fullName`: required non-blank string, name and surname
    - `mobileNumber`: optional non-blank string, or `null`
- **Responses:**
  - `201 Created`: returns the registered hike (`id`, `destination`, `route`, `passagePoints`, `plannedDepartureAt`, `expectedReturnAt`, `completedAt`, `partySize`, `partyMembers`). `completedAt` is `null`; `partySize` is `null` if omitted; each party member includes `id`, `fullName` and `mobileNumber` (`null` if not provided)
  - `400 Bad Request`: malformed JSON, missing or invalid fields, the planned departure time has already been reached, or more party members than `partySize - 1`
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required role or must change their password
  - `409 Conflict`: the hiker has a hike in progress (departed and not confirmed yet, overdue included), or the new hike overlaps another hike of the hiker planned for the future (cancelled hikes are ignored)
  - `500 Internal Server Error`: unexpected server error
- **Note:** after registration, known party members can be added with `POST /hikes/:hikeId/party-members` and their details changed with `PUT /hikes/:hikeId/party-members/:memberId`, until the hike starts

### DELETE /hikes/:hikeId/party-members/:memberId - Remove a party member

- **Description:** Removes a known party member from one of the authenticated hiker's registered hikes before its planned departure time. The declared `partySize` stays the same.
- **Authentication:** Required
- **Permissions:** Hiker who registered the hike
- **Path parameters:**
  - `hikeId` and `memberId` must be positive integers.
- **Request body:** None
- **Responses:**
  - `200 OK` returns the same hike object as `POST /hikes`, with the remaining `partyMembers`.
  - `400 Bad Request` if either path parameter is invalid.
  - `401 Unauthorized` if the user is unauthenticated.
  - `403 Forbidden` if the user lacks the required role, must change their password, or the hike belongs to another hiker.
  - `404 Not Found` if the hike does not exist or the party member does not belong to it.
  - `409 Conflict` if the hike has reached its planned departure time or is completed or cancelled.
  - `500 Internal Server Error` for an unexpected server error.

### GET /hikes/popular - Get predefined hikes

- **Description:** returns predefined hikes that can be reused when registering a hike
- **Authentication:** required
- **Permissions:** hiker
- **Query parameters:**
  - `limit`: optional positive integer, maximum number of hikes to return. If omitted, returns all predefined hikes
- **Responses:**
  - `200 OK`: returns the list of predefined hikes ordered by destination, then by `id`, or `[]` if none exist. Each hike includes `id`, `destination`, `route` and `passagePoints`
  - `400 Bad Request`: invalid `limit`
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required role or must change their password

### PUT /slots/menu - Define the menu of a slot

- **Description:** sets the menu of an existing slot, replacing the previous one, or removes it. The menu is free text in Markdown (bold, italic, item lists and sub items); a menu returned by `GET /slots/menus` can be reused and edited before being sent. The menu can be set, changed or removed only before the slot starts (in the hut timezone); after that it stays as it was
- **Authentication:** required
- **Permissions:** employee, warden
- **Request body:**
  - `date`: required, formatted `YYYY-MM-DD`
  - `startTime`: required, start time of the slot, formatted `HH:mm`
  - `menu`: required, Markdown string of at most 5000 characters with at least one non-space character (stored as sent, not trimmed), or `null` to remove the menu
- **Responses:**
  - `200 OK`: returns the updated slot menu (`date`, `startTime`, `menu`)
  - `400 Bad Request`: missing or invalid `date` or `startTime`, missing `menu`, blank `menu` or `menu` longer than 5000 characters, or the slot has already started
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions
  - `404 Not Found`: the slot does not exist
  - `500 Internal Server Error`: unexpected server error

### GET /slots/menus - Get reusable menus

- **Description:** returns the distinct menus already defined for existing slots, so that they can be reused as editable drafts for another slot
- **Authentication:** required
- **Permissions:** employee, warden
- **Query parameters:**
  - `from`: optional inclusive start date, formatted `YYYY-MM-DD`
  - `to`: optional inclusive end date, formatted `YYYY-MM-DD`
  - `limit`: optional positive integer; defaults to 20, maximum 100
- **Ordering:** most recently used menus first (by the latest slot date and start time using that menu); identical menus are returned once
- **Responses:**
  - `200 OK`: returns the list of menus as Markdown strings; returns `[]` if no menu exists
  - `400 Bad Request`: `from` > `to`, or invalid `from`, `to` or `limit`
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions
  - `500 Internal Server Error`: unexpected server error

### GET /slots/occupancy - Monitor the occupancy of the slots of a day

- **Description:** returns every slot of the selected date with its booked and remaining seats, including slots that are full or no longer bookable
- **Authentication:** required
- **Permissions:** employee, warden
- **Query parameters:**
  - `date`: required date, formatted `YYYY-MM-DD`
- **Responses:**
  - `200 OK`: returns the slots of the day ordered by start time, or `[]` if there are none. Each slot includes `date`, `start_time`, `duration` in minutes, `total_seats`, `available_seats`, `bookedSeats` and `menu` (Markdown string or `null`)
  - `400 Bad Request`: missing or invalid date
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions
  - `500 Internal Server Error`: unexpected server error

### GET /hikes/active - View the active hikes

- **Description:** returns the hikes in progress of all hikers (departed and not completed yet), so the staff can monitor their expected return times. Overdue hikes are included and flagged
- **Authentication:** required
- **Permissions:** employee, warden
- **Query parameters:**
  - `missing` (optional, `true` or `false`, default `false`): if `true`, returns only the hikes still in progress at least 2 hours after their expected return (missing hikers)
- **Responses:**
  - `200 OK`: returns the active hikes ordered by `expectedReturnAt` (earliest first, so overdue hikes come first), or `[]` if none. Each hike includes `id`, `hiker` (`id`, `fullname`, `mobileNumber`, `emergencyContact`, which is `null` if not provided), `destination`, `route`, `passagePoints` (in route order), `plannedDepartureAt`, `expectedReturnAt` and `overdue` (`true` if `expectedReturnAt` has passed)
  - `400 Bad Request`: invalid `missing` (not `true` or `false`)
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions or must change their password
  - `500 Internal Server Error`: unexpected server error

### GET /hikes/alerts - View the missing hiker alerts

- **Description:** returns the alerts the staff are shown as pop-ups: one `overdue` alert per hour from 2 to 6 hours after a hike's expected return, and one `returned` alert when a hiker whose overdue alert was already emailed confirms the return. Overdue alerts of completed hikes are not returned. The client polls with the id of the last alert it received
- **Authentication:** required
- **Permissions:** employee, warden
- **Query parameters:**
  - `afterId` (optional non-negative integer, default `0`): returns only the alerts with a greater id; with `0`, returns only the latest alert of each hike
- **Responses:**
  - `200 OK`: returns the alerts ordered by `id`, or `[]` if none. Each alert includes `id`, `hikeId`, `hikerName`, `destination`, `expectedReturnAt`, `kind` (`overdue` or `returned`), `overdueHours` (2 to 6, `null` for `returned`) and `createdAt`
  - `400 Bad Request`: invalid `afterId`
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required permissions or must change their password
  - `500 Internal Server Error`: unexpected server error

### GET /hikes/emergency-details - Access the emergency details of the missing hikes

- **Description:** returns the route, party and emergency information of the missing hikes (still in progress at least 2 hours after their expected return), so the warden can pass it to rescue services. A hike leaves the list as soon as its hiker confirms the return
- **Authentication:** required
- **Permissions:** warden
- **Responses:**
  - `200 OK`: returns the missing hikes ordered by `expectedReturnAt` (earliest first), or `[]` if none. Each hike includes:
    - `id`, `destination`, `route`, `passagePoints` (in route order), `plannedDepartureAt`, `expectedReturnAt` and `overdue` (always `true`)
    - `hiker`: the hiker who registered the hike, with `id`, `fullname`, `mobileNumber`, `email`, `emergencyContact` and `notes` (both `null` if not provided)
    - `overdueMinutes`: whole minutes elapsed since `expectedReturnAt`
    - `partySize`: number of people taking part, the hiker included, `null` if not declared
    - `partyMembers`: the known party members other than the hiker, each with `id`, `fullName` and `mobileNumber` (`null` if not provided); `[]` if none
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user is not the warden (employees included) or must change their password
  - `500 Internal Server Error`: unexpected server error

### POST /hikes/:hikeId/completion - Cancel a hike or confirm a safe return

- **Description:** applies the authenticated hiker's requested action to their hike. The server checks its current state and records the completion time together in one transaction
- **Authentication:** required
- **Permissions:** hiker
- **Path parameters:**
  - `hikeId`: required positive integer, hike identifier
- **Request body:**
  - `action`: required, `cancel` or `confirm_return`
    - `cancel`: allowed before `plannedDepartureAt` while the hike is `registered`
    - `confirm_return`: allowed from `plannedDepartureAt` while the hike is `active` or `overdue`
- **Responses:**
  - `200 OK`: returns the updated hike (`id`, `destination`, `route`, `passagePoints`, `plannedDepartureAt`, `expectedReturnAt`, `completedAt`). The hike is cancelled if `completedAt` is before `plannedDepartureAt`
  - `400 Bad Request`: invalid `hikeId`, or missing or invalid `action`
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required role or must change their password, or the hike belongs to another user
  - `404 Not Found`: the hike does not exist
  - `409 Conflict`: the action is incompatible with the hike's current state, including hikes already completed or cancelled. The hike remains unchanged
  - `500 Internal Server Error`: unexpected server error

### PUT /hikes/:hikeId/party-members/:memberId - Update a party member

- **Description:** replaces the details of a known party member of the authenticated hiker's hike. Allowed only before `plannedDepartureAt`, while the hike is `registered`
- **Authentication:** required
- **Permissions:** hiker
- **Path parameters:**
  - `hikeId`: required positive integer, hike identifier
  - `memberId`: required positive integer, party member identifier, as returned in `partyMembers` by `GET /hikes` or `POST /hikes`
- **Request body:**
  - `fullName`: required non-blank string, name and surname
  - `mobileNumber`: optional non-blank string, or `null`. If omitted or `null`, the member's phone number is removed
- **Responses:**
  - `200 OK`: returns the hike with its party, in the same shape as the `201` response of `POST /hikes`
  - `400 Bad Request`: malformed JSON, invalid `hikeId` or `memberId`, or missing or invalid fields
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required role or must change their password, or the hike belongs to another user
  - `404 Not Found`: the hike does not exist, or the member does not belong to it
  - `409 Conflict`: the hike has already started, or is completed or cancelled. The member remains unchanged
  - `500 Internal Server Error`: unexpected server error

### POST /hikes/:hikeId/party-members - Add a party member

- **Description:** adds the details of another known party member to the authenticated hiker's hike. Allowed only before `plannedDepartureAt`, while the hike is `registered`
- **Authentication:** required
- **Permissions:** hiker
- **Path parameters:**
  - `hikeId`: required positive integer, hike identifier
- **Request body:**
  - `fullName`: required non-blank string, name and surname
  - `mobileNumber`: optional non-blank string, or `null`
- **Responses:**
  - `201 Created`: returns the hike with its party, in the same shape as the `201` response of `POST /hikes`
  - `400 Bad Request`: malformed JSON, invalid `hikeId`, or missing or invalid fields
  - `401 Unauthorized`: user is not authenticated
  - `403 Forbidden`: user does not have the required role or must change their password, or the hike belongs to another user
  - `404 Not Found`: the hike does not exist
  - `409 Conflict`: the hike has already started, or is completed or cancelled, or all the declared party members (`partySize - 1`) already have their details. The party remains unchanged
  - `500 Internal Server Error`: unexpected server error
