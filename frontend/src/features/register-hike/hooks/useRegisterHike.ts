import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../../api/client';
import { fetchPopularHikes, registerHike } from '../api/hikeApi';
import type { PopularHike, RegisteredHikeWithParty } from '../types/hike.types';
import { parseInput, toInputValue, toUtcString } from '../utils/hikeTime';

export interface PassagePointRow {
  id: number;
  name: string;
}

/** One person of the party in the form: all the fields are text, as typed. */
export interface PartyMemberRow {
  id: number;
  firstName: string;
  lastName: string;
  phone: string;
}

export interface PartyMemberErrors {
  firstName?: string;
  lastName?: string;
}

export interface HikeFormErrors {
  destination?: string;
  route?: string;
  plannedDepartureAt?: string;
  expectedReturnAt?: string;
  partySize?: string;
  members?: string;
}

// A row the hiker left empty is ignored, as the details of some of the party may be unknown
const isBlankRow = (m: PartyMemberRow) => !m.firstName.trim() && !m.lastName.trim() && !m.phone.trim();

/** The party size as a number, null if the field is empty, NaN if it is not a whole number of at least 1. */
const parsePartySize = (text: string): number | null => {
  const t = text.trim();
  if (!t) return null;
  const n = Number(t);
  return /^\d+$/.test(t) && Number.isSafeInteger(n) && n >= 1 ? n : Number.NaN;
};

const errorMessage = (err: unknown): string => {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Please log in again.';
    if (err.status === 403) return 'Only hikers can register a hike.';
    if (err.status === 400 || err.status === 409) return err.message;
  }
  return 'Something went wrong. Please try again.';
};

const samePoints = (a: string[], b: string[]) => a.length === b.length && a.every((name, i) => name === b[i]);

export function useRegisterHike() {
  const [popular, setPopular] = useState<PopularHike[]>([]);
  const [popularLoading, setPopularLoading] = useState(true);
  const [popularFailed, setPopularFailed] = useState(false);

  const [destination, setDestinationState] = useState('');
  const [route, setRouteState] = useState('');
  const [points, setPoints] = useState<PassagePointRow[]>([]);
  const [plannedDeparture, setPlannedDepartureState] = useState('');
  const [expectedReturn, setExpectedReturnState] = useState('');
  const [partySize, setPartySizeState] = useState('');
  const [members, setMembers] = useState<PartyMemberRow[]>([]);

  const [submitted, setSubmitted] = useState(false); // errors show after the first try to register
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [registered, setRegistered] = useState<RegisteredHikeWithParty | null>(null);
  const nextRowId = useRef(1);
  // What the form had before a popular hike filled it in, to give it back when the hiker undoes the choice
  const beforePopular = useRef<{ destination: string; route: string; points: PassagePointRow[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchPopularHikes()
      .then((hikes) => !cancelled && setPopular(hikes))
      .catch(() => !cancelled && setPopularFailed(true))
      .finally(() => !cancelled && setPopularLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const pointNames = points.map((p) => p.name.trim()).filter(Boolean);

  // The popular hike the form still matches, to mark it on the list
  const activePopularId = useMemo(
    () =>
      popular.find(
        (h) => h.destination === destination.trim() && h.route === route.trim() && samePoints(h.passagePoints, pointNames),
      )?.id ?? null,
    [popular, destination, route, pointNames],
  );

  const newRow = (name = ''): PassagePointRow => ({ id: nextRowId.current++, name });

  const selectPopular = (hike: PopularHike) => {
    // The first choice keeps what was there; another popular hike chosen on top of it keeps the same
    if (activePopularId === null) beforePopular.current = { destination, route, points };
    setDestinationState(hike.destination);
    setRouteState(hike.route);
    setPoints(hike.passagePoints.map((name) => newRow(name)));
  };

  // Gives back the destination, route and passage points the form had before the popular hike
  const undoPopular = () => {
    const before = beforePopular.current ?? { destination: '', route: '', points: [] };
    beforePopular.current = null;
    setDestinationState(before.destination);
    setRouteState(before.route);
    setPoints(before.points);
  };

  const addPoint = () => setPoints((prev) => [...prev, newRow()]);
  const removePoint = (id: number) => setPoints((prev) => prev.filter((p) => p.id !== id));
  const updatePoint = (id: number, name: string) =>
    setPoints((prev) => prev.map((p) => (p.id === id ? { ...p, name } : p)));

  const size = parsePartySize(partySize);
  const sizeValue = size !== null && !Number.isNaN(size) ? size : null; // the size, if it is a valid number
  // The hiker is part of the party, so the other people are at most size - 1
  const maxMembers = sizeValue === null ? null : sizeValue - 1;
  const canAddMember = maxMembers === null || members.length < maxMembers;

  const addMember = () =>
    setMembers((prev) => [...prev, { id: nextRowId.current++, firstName: '', lastName: '', phone: '' }]);
  const removeMember = (id: number) => setMembers((prev) => prev.filter((m) => m.id !== id));
  const updateMember = (id: number, field: 'firstName' | 'lastName' | 'phone', value: string) =>
    setMembers((prev) => prev.map((m) => (m.id === id ? { ...m, [field]: value } : m)));

  const filledMembers = members.filter((m) => !isBlankRow(m));
  // A person who is listed needs a first name and a last name; the phone number is optional
  const memberErrors: Record<number, PartyMemberErrors> = {};
  for (const m of filledMembers) {
    const found: PartyMemberErrors = {};
    if (!m.firstName.trim()) found.firstName = 'Enter the first name.';
    if (!m.lastName.trim()) found.lastName = 'Enter the last name.';
    if (found.firstName || found.lastName) memberErrors[m.id] = found;
  }

  const departure = parseInput(plannedDeparture);
  const returnAt = parseInput(expectedReturn);

  // "Now" is taken when the page opens and again at every try to register, so rendering stays pure
  const [now, setNow] = useState(() => Date.now());
  const [minDateTime] = useState(() => toInputValue(new Date()));

  const validate = (nowMs: number): HikeFormErrors => {
    const found: HikeFormErrors = {};
    if (!destination.trim()) found.destination = 'Enter where you are going.';
    if (!route.trim()) found.route = 'Describe the route you will take.';
    if (!departure) found.plannedDepartureAt = 'Choose the day and time you leave.';
    else if (departure.getTime() <= nowMs) found.plannedDepartureAt = 'The departure must be in the future.';
    if (!returnAt) found.expectedReturnAt = 'Choose the day and time you expect to be back.';
    else if (departure && returnAt.getTime() <= departure.getTime()) {
      found.expectedReturnAt = 'You must be back after you leave.';
    }
    if (size !== null && Number.isNaN(size)) {
      found.partySize = 'Enter a whole number of at least 1, yourself included.';
    } else if (maxMembers !== null && filledMembers.length > maxMembers) {
      found.members =
        maxMembers === 0
          ? 'You are going alone, so there is nobody else to list. Remove them or raise the number of people.'
          : `You can give details for at most ${maxMembers} other ${maxMembers === 1 ? 'person' : 'people'}. Remove some or raise the number of people.`;
    }
    return found;
  };
  const errors = validate(now);

  const submit = async () => {
    if (isSubmitting) return;
    const nowMs = Date.now();
    setNow(nowMs);
    setSubmitted(true);
    if (Object.keys(validate(nowMs)).length > 0 || Object.keys(memberErrors).length > 0 || !departure || !returnAt) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const hike = await registerHike({
        destination: destination.trim(),
        route: route.trim(),
        passagePoints: pointNames,
        plannedDepartureAt: toUtcString(departure),
        expectedReturnAt: toUtcString(returnAt),
        partySize: sizeValue ?? undefined,
        partyMembers: filledMembers.map((m) => ({
          fullName: `${m.firstName.trim()} ${m.lastName.trim()}`,
          ...(m.phone.trim() ? { mobileNumber: m.phone.trim() } : {}),
        })),
      });
      setRegistered(hike);
    } catch (err) {
      setSubmitError(errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  // Back to an empty form for another hike
  const startAnother = () => {
    setDestinationState('');
    setRouteState('');
    setPoints([]);
    setPlannedDepartureState('');
    setExpectedReturnState('');
    setPartySizeState('');
    setMembers([]);
    beforePopular.current = null;
    setSubmitted(false);
    setRegistered(null);
  };

  return {
    popular,
    popularLoading,
    popularFailed,
    activePopularId,
    destination,
    route,
    points,
    plannedDeparture,
    expectedReturn,
    partySize,
    members,
    maxMembers,
    canAddMember,
    memberErrors: submitted ? memberErrors : {},
    departure,
    returnAt,
    minDateTime,
    errors: submitted ? errors : {},
    isSubmitting,
    submitError,
    registered,
    setDestination: setDestinationState,
    setRoute: setRouteState,
    setPlannedDeparture: setPlannedDepartureState,
    setExpectedReturn: setExpectedReturnState,
    setPartySize: setPartySizeState,
    addMember,
    removeMember,
    updateMember,
    selectPopular,
    undoPopular,
    addPoint,
    removePoint,
    updatePoint,
    submit,
    startAnother,
    clearSubmitError: () => setSubmitError(null),
  };
}