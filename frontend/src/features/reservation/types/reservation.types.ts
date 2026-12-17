export interface ReservationState {
  selectedDate: Date | null;
  selectedTime: string | null; // "HH:MM", taken from a slot returned by the API
  partySize: number;
}

// GET /slots?date=YYYY-MM-DD (with includeFull=true, a full slot has available_seats 0)
export interface Slot {
  date: string;
  start_time: string;
  duration: number;
  total_seats: number;
  available_seats: number;
   menu: string | null;
}

// POST /reservations response
export interface Seating {
  table_number: number;
  assigned_seats: number;
}

// A confirmed reservation has no status. "waiting": on the waiting list of a full slot.
// "offered": seats are held for the hiker, who has until offerExpiresAt to accept them.
export type WaitingStatus = 'waiting' | 'offered';

export interface Reservation {
  id: number;
  date: string;
  slot: string;
  partySize: number;
  seatings: Seating[];
  requirements?: Requirement[];
    menu?: string | null;
  status?: WaitingStatus;
  /** UTC timestamp, only for status "offered" */
  offerExpiresAt?: string;
}

export interface Requirement {
  hasAllergies: boolean;
  details: string;
}

// A row of the form: how many people, what applies to them, and optional extra words
export interface RequirementRow {
  key: number;
  count: number;
  tags: string[];
  extra: string;
  hasAllergies: boolean;
}