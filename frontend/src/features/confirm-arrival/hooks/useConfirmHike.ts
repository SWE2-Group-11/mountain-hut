import { useState } from 'react';
import { ApiError } from '../../../api/client';
import type { RegisteredHike } from '../../register-hike/types/hike.types';
import { confirmHike } from '../api/myHikesApi';

// POST /hikes/:id/completion with the action the hiker chose: "cancel" before the departure,
// "confirm_return" after it. If the state changed while the question was open, the server answers 409.
export function useConfirmHike(
  hikeId: number,
  cancelling: boolean,
  onDone: (updated: RegisteredHike) => void,
  onOutdated: (notice: string) => void,
) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      onDone(await confirmHike(hikeId, cancelling ? 'cancel' : 'confirm_return'));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) {
        // The hike changed while the hiker was deciding: show the list again so they can choose again
        onOutdated(
          cancelling
            ? 'This hike has just started, so it was not cancelled. If you are back, confirm your return.'
            : 'This hike was already updated. The list has been refreshed.',
        );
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