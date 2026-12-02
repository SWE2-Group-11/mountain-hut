import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../../api/client';
import { fetchActiveHikes } from '../api/activeHikesApi';
import type { ActiveHike } from '../types/activeHikes.types';

// The list is asked again by itself, without hiding what is on screen
const REFRESH_MS = 60_000;
// The countdowns move on every tick
const TICK_MS = 30_000;
// A refresh asked by the employee stays visible at least this long, so a quick answer is still noticed
const MIN_REFRESH_VISIBLE_MS = 700;

const errorText = (err: unknown): string => {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Please sign in again.';
    if (err.status === 403) return 'Your account is not allowed to see the active hikes.';
  }
  return 'Could not load the active hikes. Please try again.';
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// "first": the load when the page opens (the state already says "loading"). "initial": a load that starts
// like it, after a failed first load. Both replace the page with a loading message.
// "manual": the Refresh button, which keeps the list on screen and shows that it is working.
// "auto": the periodic refresh, silent.
type LoadMode = 'first' | 'initial' | 'manual' | 'auto';

// The hikes in progress, with the current time for the countdowns
export function useActiveHikes() {
  const [hikes, setHikes] = useState<ActiveHike[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A refresh that failed while a list is on screen: the list may be out of date
  const [stale, setStale] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [now, setNow] = useState(() => new Date());
  const alive = useRef(true);

  const load = useCallback(async (mode: LoadMode) => {
    if (mode === 'initial') {
      setLoading(true);
      setError(null);
    } else if (mode === 'manual') {
      setRefreshing(true);
    }
    const replacesPage = mode === 'first' || mode === 'initial';
    try {
      const [data] = await Promise.all([fetchActiveHikes(), mode === 'manual' ? wait(MIN_REFRESH_VISIBLE_MS) : undefined]);
      if (!alive.current) return;
      setHikes(data);
      setError(null);
      setStale(false);
      setUpdatedAt(new Date());
      setNow(new Date());
    } catch (err) {
      if (!alive.current) return;
      if (replacesPage) {
        setHikes([]);
        setError(errorText(err));
      } else {
        setStale(true);
      }
    } finally {
      if (alive.current) {
        if (replacesPage) setLoading(false);
        if (mode === 'manual') setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    // Started from a timer, not during the effect itself: the page already says "loading"
    const first = setTimeout(() => void load('first'), 0);
    const refresh = setInterval(() => void load('auto'), REFRESH_MS);
    const tick = setInterval(() => setNow(new Date()), TICK_MS);
    return () => {
      alive.current = false;
      clearTimeout(first);
      clearInterval(refresh);
      clearInterval(tick);
    };
  }, [load]);

  // After a failed first load there is no list to keep on screen, so the retry starts like the first load
  const reload = useCallback(() => void load(error ? 'initial' : 'manual'), [load, error]);

  return { hikes, loading, refreshing, error, stale, updatedAt, now, reload };
}