import { apiClient } from '../../../api/client';
import type { RegisteredHike } from '../../register-hike/types/hike.types';
import type { MyHike } from '../types/myHikes.types';

export const fetchMyHikes = (): Promise<MyHike[]> => apiClient.get('/hikes');

// Completes the hike, or cancels it if it has not started yet
export const confirmHike = (hikeId: number): Promise<RegisteredHike> => apiClient.post(`/hikes/${hikeId}/completion`);