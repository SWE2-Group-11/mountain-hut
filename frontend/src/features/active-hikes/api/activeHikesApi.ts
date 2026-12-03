import { apiClient } from '../../../api/client';
import type { ActiveHike } from '../types/activeHikes.types';

const isHike = (row: unknown): row is ActiveHike => {
  const r = row as Partial<ActiveHike> | null;
  return (
    !!r &&
    typeof r.id === 'number' &&
    typeof r.destination === 'string' &&
    typeof r.route === 'string' &&
    Array.isArray(r.passagePoints) &&
    typeof r.plannedDepartureAt === 'string' &&
    typeof r.expectedReturnAt === 'string' &&
    typeof r.hiker?.fullname === 'string'
  );
};

/** The hikes in progress of all hikers, earliest expected return first (employee and warden only). */
export async function fetchActiveHikes(): Promise<ActiveHike[]> {
  const data = await apiClient.get('/hikes/active');
  return (Array.isArray(data) ? data : []).filter(isHike).map((hike) => ({
    ...hike,
    overdue: hike.overdue === true,
    hiker: {
      ...hike.hiker,
      mobileNumber: hike.hiker.mobileNumber ?? '',
      emergencyContact: hike.hiker.emergencyContact ?? null,
    },
  }));
}