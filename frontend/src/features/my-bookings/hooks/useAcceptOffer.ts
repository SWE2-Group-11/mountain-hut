import { useState } from 'react';
import { apiClient, ApiError } from '../../../api/client';
import type { Reservation } from '../../reservation/types/reservation.types';

// "accepted": the seats are now a confirmed booking. "gone": the offer is no longer there (it ran out, or was withdrawn)
export type AcceptOutcome = 'accepted' | 'gone';

// POST /reservations/:id/acceptance: the hiker accepts the seats offered from the waiting list
export function useAcceptOffer(booking: Reservation, onDone: (outcome: AcceptOutcome) => void) {
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = () => {
    if (accepting) return;
    setAccepting(true);
    setError(null);
    apiClient.post(`/reservations/${booking.id}/acceptance`).then(
      () => {
        setAccepting(false);
        onDone('accepted');
      },
      (err: unknown) => {
        setAccepting(false);
        if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
          onDone('gone');
        } else if (err instanceof ApiError && err.status === 401) {
          setError('Your session has expired. Please sign in again.');
        } else if (err instanceof ApiError && err.status === 403) {
          setError('This offer cannot be accepted with this account.');
        } else {
          setError('The offer could not be accepted. Please try again.');
        }
      },
    );
  };

  return { accepting, error, accept };
}