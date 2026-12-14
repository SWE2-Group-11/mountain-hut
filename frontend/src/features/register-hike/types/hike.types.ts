/** A predefined hike the hiker can start from. */
export interface PopularHike {
  id: number;
  destination: string;
  route: string;
  passagePoints: string[];
}

/** What the server returns after a hike is registered (times are UTC, YYYY-MM-DDTHH:MM:SSZ). */
export interface RegisteredHike extends PopularHike {
  plannedDepartureAt: string;
  expectedReturnAt: string;
  completedAt: string | null;
}

/** A known person of the party, not the hiker who registers the hike. */
export interface PartyMember {
  id: number;
  fullName: string;
  mobileNumber: string | null;
}

/** The party of a hike: the size is null if the hiker did not give it, and only some members may be known. */
export interface HikeParty {
  partySize: number | null;
  partyMembers: PartyMember[];
}

/** What POST /hikes returns: the registered hike with its party. */
export interface RegisteredHikeWithParty extends RegisteredHike, HikeParty {}

export interface PartyMemberRequest {
  fullName: string;
  mobileNumber?: string;
}

export interface RegisterHikeRequest {
  destination: string;
  route: string;
  passagePoints: string[];
  plannedDepartureAt: string;
  expectedReturnAt: string;
  partySize?: number;
  partyMembers?: PartyMemberRequest[];
}