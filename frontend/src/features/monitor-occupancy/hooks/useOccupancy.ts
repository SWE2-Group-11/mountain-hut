import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../../../api/client';
import { hutToday } from '../../slot-menus/utils/menuWindow';
import { fetchOccupancy } from '../api/occupanyApi';
import type { SlotOccupancy } from '../types/occupany.types';

// The seats change while people book: the page asks again by itself, without hiding what is on screen
const REFRESH_MS = 30_000;

const errorText = (err: unknown): string => {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Please sign in again.';
    if (err.status === 403) return 'Your account is not allowed to see the occupancy.';
  }
  return 'Could not load the occupancy of this day. Please try again.';
};

// The occupancy of the slots of one day
export function useOccupancy() {
  const [date, setDate] = useState(() => hutToday());
  const [slots, setSlots] = useState<SlotOccupancy[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // An automatic refresh that failed: the numbers on screen may be out of date
  const [stale, setStale] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load(silent: boolean) {
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const data = await fetchOccupancy(date);
        if (cancelled) return;
        setSlots(data);
        setStale(false);
        setUpdatedAt(new Date());
      } catch (err) {
        if (cancelled) return;
        if (silent) setStale(true);
        else {
          setSlots([]);
          setError(errorText(err));
        }
      } finally {
        if (!cancelled && !silent) setLoading(false);
      }
    }

    void load(false);
    const timer = setInterval(() => void load(true), REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [date, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  return { date, setDate, slots, loading, error, stale, updatedAt, reload };
}