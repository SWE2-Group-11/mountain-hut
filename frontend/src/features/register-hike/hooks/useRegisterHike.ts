import { useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../../api/client';
import { fetchPopularHikes, registerHike } from '../api/hikeApi';
import type { PopularHike, RegisteredHike } from '../types/hike.types';
import { parseInput, toInputValue, toUtcString } from '../utils/hikeTime';

export interface PassagePointRow {
  id: number;
  name: string;
}

export interface HikeFormErrors {
  destination?: string;
  route?: string;
  plannedDepartureAt?: string;
  expectedReturnAt?: string;
}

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

  const [submitted, setSubmitted] = useState(false); // errors show after the first try to register
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [registered, setRegistered] = useState<RegisteredHike | null>(null);
  const nextRowId = useRef(1);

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
    setDestinationState(hike.destination);
    setRouteState(hike.route);
    setPoints(hike.passagePoints.map((name) => newRow(name)));
  };

  const addPoint = () => setPoints((prev) => [...prev, newRow()]);
  const removePoint = (id: number) => setPoints((prev) => prev.filter((p) => p.id !== id));
  const updatePoint = (id: number, name: string) =>
    setPoints((prev) => prev.map((p) => (p.id === id ? { ...p, name } : p)));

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
    return found;
  };
  const errors = validate(now);

  const submit = async () => {
    if (isSubmitting) return;
    const nowMs = Date.now();
    setNow(nowMs);
    setSubmitted(true);
    if (Object.keys(validate(nowMs)).length > 0 || !departure || !returnAt) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const hike = await registerHike({
        destination: destination.trim(),
        route: route.trim(),
        passagePoints: pointNames,
        plannedDepartureAt: toUtcString(departure),
        expectedReturnAt: toUtcString(returnAt),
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
    selectPopular,
    addPoint,
    removePoint,
    updatePoint,
    submit,
    startAnother,
    clearSubmitError: () => setSubmitError(null),
  };
}