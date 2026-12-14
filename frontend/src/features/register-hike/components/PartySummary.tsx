import React from 'react';
import type { PartyMember } from '../types/hike.types';

/** The known people of the party with their phone number, if any. */
export const PartyMembersList: React.FC<{ members: PartyMember[] }> = ({ members }) =>
  members.length === 0 ? (
    <span>None listed</span>
  ) : (
    <ul className="space-y-0.5">
      {members.map((m) => (
        <li key={m.id} className="[overflow-wrap:anywhere]">
          {m.fullName}
          {m.mobileNumber && <span className="text-[#7C8885]"> · {m.mobileNumber}</span>}
        </li>
      ))}
    </ul>
  );