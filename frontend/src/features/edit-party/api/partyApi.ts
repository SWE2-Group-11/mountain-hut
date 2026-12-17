import { apiClient } from '../../../api/client';
import type { RegisteredHikeWithParty } from '../../register-hike/types/hike.types';

/** The details of one person of the party: the phone is null when it is not given. */
export interface PartyMemberInput {
  fullName: string;
  mobileNumber: string | null;
}

// Each call answers with the hike and its party as they are now, in the same shape as POST /hikes
export const addPartyMember = (hikeId: number, member: PartyMemberInput): Promise<RegisteredHikeWithParty> =>
  apiClient.post(`/hikes/${hikeId}/party-members`, member);

export const updatePartyMember = (
  hikeId: number,
  memberId: number,
  member: PartyMemberInput,
): Promise<RegisteredHikeWithParty> => apiClient.put(`/hikes/${hikeId}/party-members/${memberId}`, member);

export const removePartyMember = (hikeId: number, memberId: number): Promise<RegisteredHikeWithParty> =>
  apiClient.delete(`/hikes/${hikeId}/party-members/${memberId}`);