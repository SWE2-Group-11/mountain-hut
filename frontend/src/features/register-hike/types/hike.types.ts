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

export interface RegisterHikeRequest {
  destination: string;
  route: string;
  passagePoints: string[];
  plannedDepartureAt: string;
  expectedReturnAt: string;
}