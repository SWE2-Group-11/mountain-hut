import type { HikeParty, RegisteredHike } from '../../register-hike/types/hike.types';

/**
 * registered: not departed yet. active: departed, not confirmed. overdue: active and past the expected return.
 * completed: confirmed after departure. cancelled: confirmed before departure.
 */
export type HikeStatus = 'registered' | 'active' | 'overdue' | 'completed' | 'cancelled';

/** A hike of the logged-in hiker, as returned by GET /hikes. */
export interface MyHike extends RegisteredHike, HikeParty {
  status: HikeStatus;
}