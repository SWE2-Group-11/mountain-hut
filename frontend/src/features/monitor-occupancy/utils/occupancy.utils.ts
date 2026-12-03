import type { DayTotals, OccupancyLevel, SlotOccupancy } from '../types/occupancy.types';

const pad = (n: number): string => String(n).padStart(2, '0');

/** The end of a slot from its start and its length, e.g. ("12:00", 60) → "13:00". */
export const endTimeOf = (startTime: string, durationMinutes: number): string => {
  const [hours, minutes] = startTime.split(':').map(Number);
  const end = (hours * 60 + minutes + durationMinutes) % (24 * 60);
  return `${pad(Math.floor(end / 60))}:${pad(end % 60)}`;
};

/** Share of the seats that are booked, from 0 to 100. A slot without seats counts as 0. */
export const percentBooked = (bookedSeats: number, totalSeats: number): number =>
  totalSeats > 0 ? Math.min(100, Math.round((bookedSeats / totalSeats) * 100)) : 0;

/** "full" when no seat is left, "busy" from 80 % of the seats booked. */
export const occupancyLevel = (slot: Pick<SlotOccupancy, 'bookedSeats' | 'totalSeats' | 'availableSeats'>): OccupancyLevel => {
  if (slot.totalSeats > 0 && slot.availableSeats <= 0) return 'full';
  return percentBooked(slot.bookedSeats, slot.totalSeats) >= 80 ? 'busy' : 'free';
};

export const dayTotals = (slots: SlotOccupancy[]): DayTotals =>
  slots.reduce<DayTotals>(
    (sum, s) => ({
      totalSeats: sum.totalSeats + s.totalSeats,
      bookedSeats: sum.bookedSeats + s.bookedSeats,
      availableSeats: sum.availableSeats + s.availableSeats,
    }),
    { totalSeats: 0, bookedSeats: 0, availableSeats: 0 },
  );

export const seatsText = (count: number): string => `${count} ${count === 1 ? 'seat' : 'seats'}`;