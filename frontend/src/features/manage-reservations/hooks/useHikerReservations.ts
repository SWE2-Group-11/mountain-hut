import { useCallback, useEffect, useState } from 'react';
import { apiClient, ApiError } from '../../../api/client';
import type { HikerMatch, StaffReservation } from '../../staff-reservation/types/staffReservation.types';
import type { Reservation } from '../../reservation/types/reservation.types';

const byDateAndTime = (a: Reservation, b: Reservation) =>
  `${a.date} ${a.slot}`.localeCompare(`${b.date} ${b.slot}`);

// The reservations of the hiker the staff picked. A registered hiker has an account id and all the
// reservations that have not started (GET /reservations?hikerId=). A quick guest has no account: the
// search gives the id of their one reservation (GET /reservations/:id).
export function useHikerReservations(hiker: HikerMatch) {
  const [reservations, setReservations] = useState<StaffReservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        let data: StaffReservation[] = [];
        if (hiker.id !== null) {
          data = await apiClient.get(`/reservations?hikerId=${hiker.id}`);
        } else if (hiker.bookingId !== null) {
          data = [await apiClient.get(`/reservations/${hiker.bookingId}`)];
        }
        if (!cancelled) setReservations(data);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404 && hiker.id === null) {
          // The reservation of a quick guest is gone (cancelled meanwhile)
          setReservations([]);
        } else {
          setError('Could not load the reservations. Please try again.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [hiker, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  // After a change the reservation may have moved to another day or time
  const replaceReservation = useCallback((updated: Reservation) => {
    setReservations((prev) => prev.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)).sort(byDateAndTime));
  }, []);

  // A cancelled reservation is no longer listed
  const removeReservation = useCallback((id: number) => {
    setReservations((prev) => prev.filter((r) => r.id !== id));
  }, []);

  return { reservations, loading, error, reload, replaceReservation, removeReservation };
}