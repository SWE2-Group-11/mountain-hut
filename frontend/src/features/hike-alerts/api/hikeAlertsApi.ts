import { apiClient } from '../../../api/client';
import type { HikeAlert } from '../types/hikeAlerts.types';

const isAlert = (row: unknown): row is HikeAlert => {
  const r = row as Partial<HikeAlert> | null;
  return (
    !!r &&
    typeof r.id === 'number' &&
    typeof r.hikeId === 'number' &&
    typeof r.hikerName === 'string' &&
    typeof r.destination === 'string' &&
    typeof r.expectedReturnAt === 'string' &&
    (r.kind === 'overdue' || r.kind === 'returned')
  );
};

/**
 * The alerts with an id greater than afterId, oldest first (employee and warden only).
 * With 0 the server returns only the latest alert of each hike.
 */
export async function fetchHikeAlerts(afterId: number): Promise<HikeAlert[]> {
  const data = await apiClient.get(`/hikes/alerts?afterId=${afterId}`);
  return (Array.isArray(data) ? data : []).filter(isAlert).map((alert) => ({
    ...alert,
    overdueHours: typeof alert.overdueHours === 'number' ? alert.overdueHours : null,
  }));
}