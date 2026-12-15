import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../../api/client';
import { fetchEmergencyDetails } from '../api/emergencyDetailsApi';
import type { EmergencyHike } from '../types/emergencyDetails.types';

// A hike leaves the list as soon as its hiker confirms the return, so the list is asked again by itself
const REFRESH_MS = 30_000;

const errorText = (err: unknown): string => {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has expired. Please sign in again.';
    if (err.status === 403) return 'Only the warden can see the emergency details.';
  }
  return 'Could not load the emergency details. Please try again.';
};

// The missing hikes. "silent" refreshes keep what is on screen; the others replace it with a loading message.
export function useEmergencyDetails() {
  const [hikes, setHikes] = useState<EmergencyHike[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // A refresh failed while a list is on screen: the list may be out of date
  const [stale, setStale] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const alive = useRef(true);
  // Only the answer of the latest request counts
  const latest = useRef(0);

  const load = useCallback(async (silent: boolean) => {
    const mine = ++latest.current;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const data = await fetchEmergencyDetails();
      if (!alive.current || mine !== latest.current) return;
      setHikes(data);
      setError(null);
      setStale(false);
      setUpdatedAt(new Date());
    } catch (err) {
      if (!alive.current || mine !== latest.current) return;
      if (silent) {
        setStale(true);
      } else {
        setHikes([]);
        setError(errorText(err));
      }
    } finally {
      if (alive.current && mine === latest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    // Started from a timer, not during the effect itself: the page already says "loading"
    const first = setTimeout(() => void load(false), 0);
    const refresh = setInterval(() => void load(true), REFRESH_MS);
    return () => {
      alive.current = false;
      clearTimeout(first);
      clearInterval(refresh);
    };
  }, [load]);

  const reload = useCallback(() => void load(false), [load]);

  return { hikes, loading, error, stale, updatedAt, reload };
}