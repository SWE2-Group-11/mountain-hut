import { useState } from 'react';
import { ApiError } from '../../../api/client';
import type { RegisteredHike } from '../../register-hike/types/hike.types';
import { confirmHike } from '../api/myHikesApi';

// POST /hikes/:id/completion: "I am back safely", or the cancellation of a hike that has not started
export function useConfirmHike(
  hikeId: number,
  onDone: (updated: RegisteredHike) => void,
  onOutdated: () => void,
) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      onDone(await confirmHike(hikeId));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        // Confirmed in another tab, or gone: the list is out of date
        onOutdated();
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