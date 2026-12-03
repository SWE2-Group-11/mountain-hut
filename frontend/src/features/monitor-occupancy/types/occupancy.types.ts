// A slot of one day with its seats. A slot has no id: date + start time identify it.
export interface SlotOccupancy {
  date: string;
  startTime: string;
  endTime: string;
  totalSeats: number;
  bookedSeats: number;
  availableSeats: number;
}

export interface DayTotals {
  totalSeats: number;
  bookedSeats: number;
  availableSeats: number;
}

// How full a slot is, in words as well as in colour
export type OccupancyLevel = 'free' | 'busy' | 'full';