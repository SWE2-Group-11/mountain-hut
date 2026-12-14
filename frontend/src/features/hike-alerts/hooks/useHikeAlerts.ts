import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchHikeAlerts } from '../api/hikeAlertsApi';
import type { HikeAlert } from '../types/hikeAlerts.types';

// How often the staff page asks for new alerts (the server checks for overdue hikes every minute)
const POLL_MS = 30_000;

// How many missing hikers the staff see at the same time: the rest is summed up in one line.
// The good news (a hiker is back) is never hidden: it tells the staff that they can stop looking.
export const MAX_POPUPS = 3;

/** The latest alert of each hike: a new alert replaces the one before it (the next hour, or the return). */
const merge = (known: HikeAlert[], incoming: HikeAlert[]): HikeAlert[] => {
  const byHike = new Map(known.map((a) => [a.hikeId, a]));
  for (const alert of incoming) byHike.set(alert.hikeId, alert); // incoming comes oldest first
  return [...byHike.values()];
};

/** The hikers who are missing for longer first, then the newest. */
const byUrgency = (a: HikeAlert, b: HikeAlert): number =>
  (b.overdueHours ?? 0) - (a.overdueHours ?? 0) || b.id - a.id;

// Polls GET /hikes/alerts while a staff page is open and keeps the pop-ups on screen until they are closed.
// The request that is still running is never overlapped, so the answers arrive in the order of the ids.
export function useHikeAlerts() {
  const [alerts, setAlerts] = useState<HikeAlert[]>([]);
  // The alerts the staff closed: a hike comes back with its next alert, which has a new id
  const [closed, setClosed] = useState<number[]>([]);
  const lastId = useRef(0);
  const inFlight = useRef(false);
  const alive = useRef(true);

  const poll = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const afterId = lastId.current;
    try {
      const incoming = await fetchHikeAlerts(afterId);
      if (!alive.current || incoming.length === 0) return;
      lastId.current = Math.max(lastId.current, ...incoming.map((a) => a.id));
      // The first answer lists the latest alert of every hike, also the ones solved long ago:
      // only the hikers who are still missing are news
      const news = afterId === 0 ? incoming.filter((a) => a.kind === 'overdue') : incoming;
      if (news.length > 0) setAlerts((known) => merge(known, news));
    } catch {
      // A failed check is tried again at the next one; the pop-ups already shown stay
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    // Started from a timer, not during the effect itself
    const first = setTimeout(() => void poll(), 0);
    const timer = setInterval(() => void poll(), POLL_MS);
    return () => {
      alive.current = false;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [poll]);

  // Hikers who are missing now, even if their pop-up was closed: the number for the title of the tab
  const missing = useMemo(() => alerts.filter((a) => a.kind === 'overdue').length, [alerts]);

  // What is open: the hikers who are back first (the newest on top), then the missing ones, the most urgent first
  const open = useMemo(() => {
    const notClosed = alerts.filter((a) => !closed.includes(a.id));
    const back = notClosed.filter((a) => a.kind === 'returned').sort((a, b) => b.id - a.id);
    const overdue = notClosed.filter((a) => a.kind === 'overdue').sort(byUrgency);
    return { back, overdue };
  }, [alerts, closed]);

  const dismiss = useCallback((alertId: number) => setClosed((ids) => [...ids, alertId]), []);
  const dismissAll = useCallback(
    () => setClosed((ids) => [...ids, ...open.back.map((a) => a.id), ...open.overdue.map((a) => a.id)]),
    [open],
  );

  return {
    popups: [...open.back, ...open.overdue.slice(0, MAX_POPUPS)],
    hidden: open.overdue.slice(MAX_POPUPS),
    missing,
    dismiss,
    dismissAll,
  };
}