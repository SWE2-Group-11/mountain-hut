import { apiClient } from '../../../api/client';
import type { SlotOccupancy } from '../types/occupancy.types';
import { endTimeOf } from '../utils/occupancy.utils';

interface OccupancyRow {
  date: string;
  start_time: string;
  duration: number;
  total_seats: number;
  available_seats: number;
  bookedSeats: number;
}

const isRow = (row: unknown): row is OccupancyRow => {
  const r = row as Partial<Record<keyof OccupancyRow, unknown>> | null;
  return (
    !!r &&
    typeof r.date === 'string' &&
    typeof r.start_time === 'string' &&
    typeof r.duration === 'number' &&
    typeof r.total_seats === 'number' &&
    typeof r.available_seats === 'number' &&
    typeof r.bookedSeats === 'number'
  );
};

/** Every slot of a day, earliest first, with its booked and remaining seats (employee and warden only). */
export async function fetchOccupancy(date: string): Promise<SlotOccupancy[]> {
  const data = await apiClient.get(`/slots/occupancy?date=${date}`);
  return (Array.isArray(data) ? data : []).filter(isRow).map((row) => ({
    date: row.date,
    startTime: row.start_time,
    endTime: endTimeOf(row.start_time, row.duration),
    totalSeats: row.total_seats,
    bookedSeats: row.bookedSeats,
    availableSeats: row.available_seats,
  }));
}