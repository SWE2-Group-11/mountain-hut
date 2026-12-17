import { useEffect, useState } from 'react';
import { apiClient } from '../../../api/client';
import type { HikerMatch } from '../../staff-reservation/types/staffReservation.types';
import type { Reservation } from '../../reservation/types/reservation.types';

export type FoundReservation = Pick<Reservation, 'date' | 'slot' | 'partySize'>;

// A hiker with an account is found once, a guest without an account once for each of their reservations,
// always with the same name. The search does not say when they come, so the upcoming reservations of
// each result are asked and shown next to it.
const keyOf = (match: HikerMatch): string | null => {
  if (match.id !== null) return `account-${match.id}`;
  if (match.bookingId !== null) return `guest-${match.bookingId}`;
  return null;
};

// GET /reservations?hikerId= for an account, GET /reservations/:id for the one reservation of a guest
const upcomingOf = (key: string): Promise<Reservation[]> => {
  const [kind, id] = key.split('-');
  return kind === 'account'
    ? apiClient.get(`/reservations?hikerId=${id}`)
    : apiClient.get(`/reservations/${id}`).then((reservation: Reservation) => [reservation]);
};

export function useFoundReservations(results: HikerMatch[]) {
  const [found, setFound] = useState<Record<string, FoundReservation[]>>({});

  // The same results give the same key: nothing is asked again
  const key = results.flatMap((match) => keyOf(match) ?? []).join(',');

  useEffect(() => {
    if (key === '') return;
    let cancelled = false;
    Promise.all(
      key.split(',').map((resultKey) =>
        upcomingOf(resultKey).then(
          (reservations) => [resultKey, reservations] as const,
          () => null,
        ),
      ),
    ).then(
      (entries) => {
        if (cancelled) return;
        const loaded: Record<string, FoundReservation[]> = {};
        for (const entry of entries) {
          if (entry) loaded[entry[0]] = entry[1].map(({ date, slot, partySize }) => ({ date, slot, partySize }));
        }
        setFound((previous) => ({ ...previous, ...loaded }));
      },
      // Every request already answers for itself above, so this cannot fail; a result without its reservations just shows none
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [key]);

  /** The upcoming reservations of a result, once they are known */
  return (match: HikerMatch): FoundReservation[] | undefined => {
    const resultKey = keyOf(match);
    return resultKey ? found[resultKey] : undefined;
  };
}