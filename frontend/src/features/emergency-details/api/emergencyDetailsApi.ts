import { apiClient } from '../../../api/client';
import type { EmergencyHike } from '../types/emergencyDetails.types';

const isHike = (row: unknown): row is EmergencyHike => {
  const r = row as Partial<EmergencyHike> | null;
  return (
    !!r &&
    typeof r.id === 'number' &&
    typeof r.destination === 'string' &&
    typeof r.route === 'string' &&
    typeof r.plannedDepartureAt === 'string' &&
    typeof r.expectedReturnAt === 'string' &&
    typeof r.hiker?.fullname === 'string'
  );
};

/** The missing hikes with the route, party and emergency information, earliest expected return first (warden only). */
export async function fetchEmergencyDetails(): Promise<EmergencyHike[]> {
  const data = await apiClient.get('/hikes/emergency-details');
  return (Array.isArray(data) ? data : []).filter(isHike).map((hike) => ({
    ...hike,
    passagePoints: Array.isArray(hike.passagePoints) ? hike.passagePoints : [],
    partyMembers: Array.isArray(hike.partyMembers) ? hike.partyMembers : [],
    partySize: hike.partySize ?? null,
    overdueMinutes: typeof hike.overdueMinutes === 'number' ? hike.overdueMinutes : 0,
    hiker: {
      ...hike.hiker,
      mobileNumber: hike.hiker.mobileNumber ?? null,
      emergencyContact: hike.hiker.emergencyContact ?? null,
      notes: hike.hiker.notes ?? null,
    },
  }));
}