import { useCallback, useEffect, useState } from 'react';
import type { RegisteredHike, RegisteredHikeWithParty } from '../../register-hike/types/hike.types';
import { fetchMyHikes } from '../api/myHikesApi';
import type { MyHike } from '../types/myHikes.types';

// GET /hikes: the hikes of the logged-in hiker
export function useMyHikes() {
  const [hikes, setHikes] = useState<MyHike[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // Why the list was refreshed by itself, shown above it
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchMyHikes();
        if (!cancelled) setHikes(data);
      } catch {
        if (!cancelled) setError('Could not load your hikes. Please try again.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const reload = useCallback(() => {
    setNotice(null);
    setReloadKey((k) => k + 1);
  }, []);

  // The hike changed while the hiker was deciding: show the new list and say why
  const refreshWithNotice = useCallback((text: string) => {
    setReloadKey((k) => k + 1);
    setNotice(text);
  }, []);

  // The hike was just confirmed: it is cancelled if that happened before it started
  const replaceConfirmed = useCallback((updated: RegisteredHike) => {
    const cancelled =
      updated.completedAt !== null && new Date(updated.completedAt) < new Date(updated.plannedDepartureAt);
    setHikes((prev) =>
      prev.map((h) => (h.id === updated.id ? { ...h, ...updated, status: cancelled ? 'cancelled' : 'completed' } : h)),
    );
  }, []);

  // The party of a hike was changed: the answer holds the hike with its party as they are now
  const replaceParty = useCallback((updated: RegisteredHikeWithParty) => {
    setNotice(null);
    setHikes((prev) => prev.map((h) => (h.id === updated.id ? { ...h, ...updated, status: h.status } : h)));
  }, []);

  return { hikes, loading, error, notice, reload, refreshWithNotice, replaceConfirmed, replaceParty };
}