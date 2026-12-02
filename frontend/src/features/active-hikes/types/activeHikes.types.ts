export interface HikeHiker {
  id: number;
  fullname: string;
  mobileNumber: string;
  // Free text ("Giulia Rossi, +39 333 765 4321"); null when the hiker did not give one
  emergencyContact: string | null;
}

// A hike in progress: the hiker has set off and has not confirmed the return yet
export interface ActiveHike {
  id: number;
  hiker: HikeHiker;
  destination: string;
  route: string;
  // In route order; may be empty
  passagePoints: string[];
  // UTC, "2026-12-05T07:30:00Z"
  plannedDepartureAt: string;
  expectedReturnAt: string;
  overdue: boolean;
}