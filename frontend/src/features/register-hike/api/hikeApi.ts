import { apiClient } from '../../../api/client';
import type { PopularHike, RegisterHikeRequest, RegisteredHike } from '../types/hike.types';

export const fetchPopularHikes = (): Promise<PopularHike[]> => apiClient.get('/hikes/popular');

export const registerHike = (request: RegisterHikeRequest): Promise<RegisteredHike> =>
  apiClient.post('/hikes', request);