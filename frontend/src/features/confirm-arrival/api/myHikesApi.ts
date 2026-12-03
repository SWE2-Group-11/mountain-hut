import { apiClient } from '../../../api/client';
import type { RegisteredHike } from '../../register-hike/types/hike.types';
import type { MyHike } from '../types/myHikes.types';

export type HikeAction = 'cancel' | 'confirm_return';

export const fetchMyHikes = (): Promise<MyHike[]> => apiClient.get('/hikes');

// Completes the hike, or cancels it if it has not started yet; the server checks the action against its state
export const confirmHike = (hikeId: number, action: HikeAction): Promise<RegisteredHike> =>
  apiClient.post(`/hikes/${hikeId}/completion`, { action });