import React from 'react';
import { Clock, Users, UtensilsCrossed } from 'lucide-react';
import type { Reservation } from '../../reservation/types/reservation.types';

type Facts = Pick<Reservation, 'slot' | 'partySize' | 'seatings'>;

// Time, party and tables of a reservation: shown to the hiker and to the staff
export const BookingSummary: React.FC<{ booking: Facts }> = ({ booking }) => (
  <dl className="grid sm:grid-cols-3 gap-3 text-sm">
    <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
      <dt className="text-xs uppercase tracking-wider text-[#7C8885] flex items-center gap-1.5">
        <Clock className="w-3.5 h-3.5" /> Time
      </dt>
      <dd className="font-semibold text-[#1C2826] mt-0.5">{booking.slot}</dd>
    </div>
    <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
      <dt className="text-xs uppercase tracking-wider text-[#7C8885] flex items-center gap-1.5">
        <Users className="w-3.5 h-3.5" /> Party
      </dt>
      <dd className="font-semibold text-[#1C2826] mt-0.5">
        {booking.partySize} {booking.partySize === 1 ? 'person' : 'people'}
      </dd>
    </div>
    <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
      <dt className="text-xs uppercase tracking-wider text-[#7C8885]">Seats</dt>
      <dd className="font-semibold text-[#1C2826] mt-0.5">
        {booking.seatings.map((s) => `Table ${s.table_number}: ${s.assigned_seats}`).join(' · ')}
      </dd>
    </div>
  </dl>
);

// The food needs of a reservation, allergies in red. Nothing is shown when there are none.
export const FoodNeedsList: React.FC<{ requirements: Reservation['requirements'] }> = ({ requirements }) => {
  const list = requirements ?? [];
  if (list.length === 0) return null;
  return (
    <div>
      <span className="text-xs uppercase tracking-wider text-[#7C8885] flex items-center gap-1.5 mb-2">
        <UtensilsCrossed className="w-3.5 h-3.5" /> Food needs
      </span>
      <ul className="space-y-1.5 text-sm">
        {list.map((requirement, index) => (
          <li
            key={index}
            className={`px-3 py-1.5 rounded-xl ${
              requirement.hasAllergies ? 'bg-[#FDECEC] text-[#B00020] font-semibold' : 'bg-[#FAF6EE] text-[#1C2826]'
            }`}
          >
            {requirement.hasAllergies && 'Allergy: '}
            {requirement.details}
          </li>
        ))}
      </ul>
    </div>
  );
};