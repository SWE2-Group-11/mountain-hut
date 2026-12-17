import { db } from "../database/database";
import { ActiveHike } from "../models/entities/active_hike";
import { Hike } from "../models/entities/hike";
import { PopularHike } from "../models/entities/popular_hike";
import { toTimestamp } from "../services/date-service";
import { HikePartyMember } from "../models/entities/hike_party_member";

export type HikeInput = {
    destination: string;
    route: string;
    passage_points: string[];       // names in route order, validated by the caller
    planned_departure_at: string;   // UTC, YYYY-MM-DDTHH:MM:SSZ
    expected_return_at: string;     // UTC, YYYY-MM-DDTHH:MM:SSZ, after planned_departure_at
    party_size?: number | null;     // optional, positive integer, validated by the caller
    party_members?: UpdateHikePartyMemberInput[] | null; // optional, names of the party members, validated by the caller
};

const toPartyMember = (row: HikePartyMember): HikePartyMember =>
    new HikePartyMember(row.hike_id, row.id, row.full_name, row.mobile_number);

type HikeRow = {
    id: number;
    hiker_id: number;
    destination: string;
    route: string;
    planned_departure_at: string;
    expected_return_at: string;
    completed_at: string | null;
    party_size: number | null;
};

type ActiveHikeRow = {
    id: number;
    hiker_id: number;
    hiker_name: string;
    hiker_mobile_number: string;
    hiker_emergency_contact: string | null;
    hiker_email: string;
    hiker_notes: string | null;
    destination: string;
    route: string;
    planned_departure_at: string;
    expected_return_at: string;
    party_size: number | null;
    overdue: number;
};

type ActiveHikesParams = { now: string; returned_before: string | null };

// Which hikes are in progress at @now (departed, not completed or cancelled),
// optionally only those expected back by @returned_before. Shared by every getActiveHikes query.
const ACTIVE_HIKE_FILTER = `h.completed_at IS NULL AND h.planned_departure_at <= @now
               AND (@returned_before IS NULL OR h.expected_return_at <= @returned_before)`;

// Groups rows, already ordered by parent and then by their own order, into parent id -> values
const groupBy = <T, V>(rows: T[], parentId: (row: T) => number, value: (row: T) => V): Map<number, V[]> => {
    const groups = new Map<number, V[]>();
    for (const row of rows) {
        const id = parentId(row);
        const values = groups.get(id) ?? [];
        values.push(value(row));
        groups.set(id, values);
    }
    return groups;
};

// Groups passage point rows, already ordered by parent and position, into parent id -> names
const groupNames = <T extends { name: string }>(rows: T[], parentId: (row: T) => number): Map<number, string[]> =>
    groupBy(rows, parentId, (row) => row.name);

/**
 * Retrieves the predefined hikes a hiker can start from.
 * @param limit The maximum number of popular hikes to return, a positive integer
 * validated by the caller; all of them if omitted.
 * @returns At most `limit` popular hikes with their passage points in route order,
 * ordered by destination (empty if none).
 */
export const getPopularHikes = (limit?: number): PopularHike[] => {
    const sqlLimit = limit ?? -1;   // in SQLite a negative LIMIT means no limit

    const hikes = db.prepare<[number], { id: number; destination: string; route: string }>(
        `SELECT id, destination, route
         FROM popular_hike
         ORDER BY destination, id
         LIMIT ?`).all(sqlLimit);

    const points = groupNames(
        db.prepare<[number], { popular_hike_id: number; name: string }>(
            `SELECT hp.popular_hike_id, p.name
             FROM has_pop_passage_point hp
             JOIN pop_passage_point p ON p.id = hp.pop_passage_point_id
             WHERE hp.popular_hike_id IN (
                 SELECT id FROM popular_hike ORDER BY destination, id LIMIT ?
             )
             ORDER BY hp.popular_hike_id, hp.position`).all(sqlLimit),
        (r) => r.popular_hike_id);

    return hikes.map((h) => new PopularHike(h.id, h.destination, h.route, points.get(h.id) ?? []));
};

/**
 * Persists a new hike with its passage points, atomically.
 * @param hiker_id The account id of the hiker registering the hike.
 * @param input The hike data, validated by the caller.
 * @returns The new hike with its generated id, its passage points, no completion time and the party members.
 */
export const saveHike = (hiker_id: number, input: HikeInput): Hike =>
    db.transaction(() => {
        const party_size = input.party_size ?? null;
        const result = db.prepare(
            `INSERT INTO hike
                (hiker_id, destination, route, planned_departure_at, expected_return_at, party_size)
             VALUES (?, ?, ?, ?, ?, ?)`
        ).run(
            hiker_id,
            input.destination,
            input.route,
            input.planned_departure_at,
            input.expected_return_at,
            party_size
        );
        const id = Number(result.lastInsertRowid);

        const insertPoint = db.prepare(
            "INSERT INTO passage_point (hike_id, position, name) VALUES (?, ?, ?)"
        );
        input.passage_points.forEach((name, i) => insertPoint.run(id, i + 1, name));

        const insertMember = db.prepare<[number, string, string | null]>(
            `INSERT INTO hike_party_member (hike_id, full_name, mobile_number)
            VALUES (?, ?, ?)`
        );

        const partyMembers = (input.party_members ?? []).map((member) => {
            const mobile_number = member.mobile_number ?? null;
            const inserted = insertMember.run(id, member.full_name, mobile_number);

            return new HikePartyMember(
                id,
                Number(inserted.lastInsertRowid),
                member.full_name,
                mobile_number
            );
        });

        return new Hike(
            id, hiker_id, input.destination, input.route, [...input.passage_points], input.planned_departure_at, input.expected_return_at, null, party_size, partyMembers
        );
    })();

/**
 * Retrieves all the hikes registered by a hiker, in any state.
 * @param hiker_id The account id of the hiker.
 * @returns The hikes with their passage points in route order,
 * most recent departure first (empty if none) and their party members.
 */
export const getHikesByHiker = (hiker_id: number): Hike[] => {
    const rows = db.prepare<[number], HikeRow>(
        `SELECT id, hiker_id, destination, route, planned_departure_at,
                expected_return_at, completed_at, party_size
         FROM hike
         WHERE hiker_id = ?
         ORDER BY planned_departure_at DESC, id DESC`
    ).all(hiker_id);

    const points = groupNames(
        db.prepare<[number], { hike_id: number; name: string }>(
            `SELECT pp.hike_id, pp.name
             FROM passage_point pp
             JOIN hike h ON h.id = pp.hike_id
             WHERE h.hiker_id = ?
             ORDER BY pp.hike_id, pp.position`
        ).all(hiker_id),
        (r) => r.hike_id
    );

    const memberRows = db.prepare<[number], HikePartyMember>(
        `SELECT m.id, m.hike_id, m.full_name, m.mobile_number
         FROM hike_party_member m
         JOIN hike h ON h.id = m.hike_id
         WHERE h.hiker_id = ?
         ORDER BY m.hike_id, m.id`
    ).all(hiker_id);

    const membersByHike = new Map<number, HikePartyMember[]>();
    for (const row of memberRows) {
        const members = membersByHike.get(row.hike_id) ?? [];
        members.push(toPartyMember(row));
        membersByHike.set(row.hike_id, members);
    }

    return rows.map((r) => new Hike(
        r.id, r.hiker_id, r.destination, r.route, points.get(r.id) ?? [],
        r.planned_departure_at, r.expected_return_at, r.completed_at,
        r.party_size, membersByHike.get(r.id) ?? []
    ));
};

/**
 * Retrieves the hikes in progress of all hikers: departed and not completed yet, overdue ones included.
 * @param now The current time.
 * @param returned_before If given, only the hikes whose expected return is at or before this time
 * (e.g. now - 2 hours for the missing hikes); all the hikes in progress if omitted.
 * @returns The active hikes with their passage points in route order, the contacts and notes of their hiker,
 * the declared party size and the other known party members in insertion order,
 * earliest expected return first, so overdue hikes come first (empty if none).
 */
export const getActiveHikes = (now: Date, returned_before?: Date): ActiveHike[] => {
    const params: ActiveHikesParams = {
        now: toTimestamp(now),
        returned_before: returned_before ? toTimestamp(returned_before) : null,
    };

    const rows = db.prepare<ActiveHikesParams, ActiveHikeRow>(
        `SELECT h.id, h.hiker_id, k.full_name AS hiker_name, k.mobile_number AS hiker_mobile_number,
                k.emergency_contact AS hiker_emergency_contact, a.email AS hiker_email, k.notes AS hiker_notes,
                h.destination, h.route, h.planned_departure_at, h.expected_return_at, h.party_size,
                h.expected_return_at < @now AS overdue
         FROM hike h
         JOIN hiker k ON k.account_id = h.hiker_id
         JOIN account a ON a.id = k.account_id
         WHERE ${ACTIVE_HIKE_FILTER}
         ORDER BY h.expected_return_at, h.id`).all(params);

    const points = groupNames(
        db.prepare<ActiveHikesParams, { hike_id: number; name: string }>(
            `SELECT pp.hike_id, pp.name
             FROM passage_point pp
             JOIN hike h ON h.id = pp.hike_id
             WHERE ${ACTIVE_HIKE_FILTER}
             ORDER BY pp.hike_id, pp.position`).all(params),
        (r) => r.hike_id);

    const members = groupBy(
        db.prepare<ActiveHikesParams, HikePartyMember>(
            `SELECT m.id, m.hike_id, m.full_name, m.mobile_number
             FROM hike_party_member m
             JOIN hike h ON h.id = m.hike_id
             WHERE ${ACTIVE_HIKE_FILTER}
             ORDER BY m.hike_id, m.id`).all(params),
        (r) => r.hike_id, toPartyMember);

    return rows.map((r) => new ActiveHike(r.id, r.hiker_id, r.hiker_name, r.hiker_mobile_number,
        r.hiker_emergency_contact, r.destination, r.route, points.get(r.id) ?? [],
        r.planned_departure_at, r.expected_return_at, r.overdue === 1,
        r.hiker_email, r.hiker_notes, r.party_size, members.get(r.id) ?? []));
};

/**
 * Retrieves a single hike by its id, in any state.
 * @param hike_id The id of the hike.
 * @returns The hike with its passage points in route order, or undefined if it does not exist, and their party members.
 */
export const getHikeById = (hike_id: number): Hike | undefined => {
    const row = db.prepare<[number], HikeRow>(
        `SELECT id, hiker_id, destination, route, planned_departure_at,
                expected_return_at, completed_at, party_size
         FROM hike
         WHERE id = ?`
    ).get(hike_id);

    if (!row) return undefined;

    const points = db.prepare<[number], { name: string }>(
        `SELECT name
         FROM passage_point
         WHERE hike_id = ?
         ORDER BY position`
    ).all(hike_id).map((p) => p.name);

    const partyMembers = db.prepare<[number], HikePartyMember>(
        `SELECT id, hike_id, full_name, mobile_number
         FROM hike_party_member
         WHERE hike_id = ?
         ORDER BY id`
    ).all(hike_id).map(toPartyMember);

    return new Hike(
        row.id, row.hiker_id, row.destination, row.route, points,
        row.planned_departure_at, row.expected_return_at, row.completed_at,
        row.party_size, partyMembers
    );
};

export type UpdateHikePartyMemberInput = {
    full_name: string;
    mobile_number: string | null;
};

/**
 * Updates an existing member of the specified hike.
 * The caller validates ownership, hike status and member details.
 * @returns Whether a member of this hike matched the given ID.
 */
export const updateHikePartyMember = (
    hike_id: number,
    member_id: number,
    input: UpdateHikePartyMemberInput
): boolean =>
    db.prepare<[string, string | null, number, number]>(
        `UPDATE hike_party_member
         SET full_name = ?, mobile_number = ?
         WHERE hike_id = ? AND id = ?`
    ).run(input.full_name, input.mobile_number, hike_id, member_id).changes > 0;

/**
 * Adds a member to the party of the specified hike.
 * The caller validates ownership, hike status, party size and member details.
 */
export const addHikePartyMember = (hike_id: number, input: UpdateHikePartyMemberInput): void => {
    db.prepare<[number, string, string | null]>(
        `INSERT INTO hike_party_member (hike_id, full_name, mobile_number)
         VALUES (?, ?, ?)`
    ).run(hike_id, input.full_name, input.mobile_number);
};

/** Removes a known member of the specified hike.
 * @param hike_id The id of the hike.
 * @param member_id The id of the member to remove.
 * @returns Whether a member of this hike matched the given ID.
 */
export const removeHikePartyMember = (hike_id: number, member_id: number): boolean =>
    db.prepare<[number, number]>(
        `DELETE FROM hike_party_member
         WHERE hike_id = ? AND id = ?`
    ).run(hike_id, member_id).changes > 0;

/**
 * Marks a hike as completed, or as cancelled if `completed_at` is before its
 * planned departure (the state is derived from the times).
 * A hike that is already completed or cancelled is left unchanged.
 * @param hike_id The id of the hike.
 * @param completed_at The completion time.
 * @returns true if the hike existed, was still open and was updated; false otherwise.
 */
export const completeHike = (hike_id: number, completed_at: Date): boolean =>
    db.prepare(
        `UPDATE hike
         SET completed_at = ?
         WHERE id = ? AND completed_at IS NULL`)
        .run(toTimestamp(completed_at), hike_id).changes > 0;