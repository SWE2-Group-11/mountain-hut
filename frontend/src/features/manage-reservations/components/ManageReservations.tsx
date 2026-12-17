import React, { useState } from 'react';
import { UserCheck } from 'lucide-react';
import type { HikerMatch } from '../../staff-reservation/types/staffReservation.types';
import { HikerFinder } from './HikerFinder';
import { HikerReservations } from './HikerReservations';

// The staff find a hiker, see their upcoming reservations and change them
export const ManageReservations: React.FC = () => {
  const [hiker, setHiker] = useState<HikerMatch | null>(null);

  if (!hiker) return <HikerFinder onSelect={setHiker} />;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 bg-[#EAF3EE] border border-[#BBD5C6] rounded-2xl px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <UserCheck aria-hidden className="w-5 h-5 text-[#234E39] shrink-0" />
          <div className="min-w-0 text-sm">
            <div className="font-semibold text-[#1C2826] truncate">{hiker.fullname}</div>
            <div className="text-xs text-[#5A6865] truncate">
              {[hiker.mobile_number, hiker.email].filter(Boolean).join(' · ') || 'No contact details'}
              {!hiker.hasAccount && ' · guest without an account'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setHiker(null)}
          className="shrink-0 px-3 py-1.5 bg-white border border-[#BBD5C6] rounded-lg text-xs font-medium text-[#234E39] hover:bg-[#F4FAF6] cursor-pointer"
        >
          Find another hiker
        </button>
      </div>

      <HikerReservations key={`${hiker.id ?? 'guest'}-${hiker.bookingId ?? ''}`} hiker={hiker} />
    </div>
  );
};