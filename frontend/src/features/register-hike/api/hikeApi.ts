import { apiClient } from '../../../api/client';
import type { PopularHike, RegisterHikeRequest, RegisteredHikeWithParty } from '../types/hike.types';

export const fetchPopularHikes = (): Promise<PopularHike[]> => apiClient.get('/hikes/popular');

export const registerHike = (request: RegisterHikeRequest): Promise<RegisteredHikeWithParty> =>
  apiClient.post('/hikes', request);