export interface EmergencyHiker {
  id: number;
  fullname: string;
  mobileNumber: string | null;
  email: string;
  // Free text ("Giulia Rossi, +39 333 765 4321"); null when the hiker did not give one
  emergencyContact: string | null;
  notes: string | null;
}

export interface PartyMember {
  id: number;
  fullName: string;
  mobileNumber: string | null;
}

// A missing hike: still in progress at least 2 hours after the expected return
export interface EmergencyHike {
  id: number;
  hiker: EmergencyHiker;
  destination: string;
  route: string;
  // In route order; may be empty
  passagePoints: string[];
  // UTC, "2026-12-05T07:30:00Z"
  plannedDepartureAt: string;
  expectedReturnAt: string;
  // Whole minutes since the expected return, when the server answered
  overdueMinutes: number;
  // People taking part, the hiker included; null when the hiker did not say
  partySize: number | null;
  // The known members other than the hiker, possibly only some of them
  partyMembers: PartyMember[];
}