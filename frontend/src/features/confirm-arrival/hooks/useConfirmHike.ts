import { useState } from 'react';
import { ApiError } from '../../../api/client';
import type { RegisteredHike } from '../../register-hike/types/hike.types';
import { confirmHike } from '../api/myHikesApi';

// POST /hikes/:id/completion: "I am back safely", or the cancellation of a hike that has not started.
// The server decides which of the two it is from the time of the request, so the page must not send a
// cancellation for a hike that has started in the meantime: it would be saved as "back safely".
export function useConfirmHike(
  hike: { id: number; plannedDepartureAt: string },
  cancelling: boolean,
  onDone: (updated: RegisteredHike) => void,
  onOutdated: (notice: string) => void,
) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (saving) return;
    if (cancelling && Date.now() >= Date.parse(hike.plannedDepartureAt)) {
      // The departure passed while the question was open: nothing is sent, the hiker chooses again
      onOutdated('This hike has just started, so it was not cancelled. If you are back, confirm your return.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      onDone(await confirmHike(hike.id));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        // Confirmed in another tab, or gone: the list is out of date
        onOutdated('This hike was already updated. The list has been refreshed.');
      } else if (err instanceof ApiError && err.status === 401) {
        setError('Your session has expired. Please sign in again.');
      } else if (err instanceof ApiError && err.status === 403) {
        setError('This hike cannot be changed with this account.');
      } else {
        setError('The hike could not be updated. Please try again.');
      }
      setSaving(false);
    }
  };

  return { saving, error, confirm };
}