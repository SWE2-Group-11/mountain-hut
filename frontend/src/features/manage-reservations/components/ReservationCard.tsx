import React, { useEffect, useRef } from 'react';
import { CalendarDays, Clock, Pencil, Users, UtensilsCrossed } from 'lucide-react';
import type { StaffReservation } from '../../staff-reservation/types/staffReservation.types';
import type { Reservation } from '../../reservation/types/reservation.types';
import { bookingReference } from '../../my-bookings/utils/bookingReference';
import { slotHasStarted } from '../../my-bookings/utils/changeWindow';
import { ChangeBookingPanel } from '../../my-bookings/components/ChangeBookingPanel';
import { MealMenu } from '../../meal-menu/components/MealMenu';

interface ReservationCardProps {
  reservation: StaffReservation;
  /** The hiker has an account, so they are told of a change by email */
  notifiesHiker: boolean;
  editing: boolean;
  highlighted: boolean;
  onEdit: () => void;
  onClose: () => void;
  onSaved: (updated: Reservation) => void;
}

const formatLongDate = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

// One reservation of the hiker. The staff can change it until its slot starts.
export const ReservationCard: React.FC<ReservationCardProps> = ({
  reservation,
  notifiesHiker,
  editing,
  highlighted,
  onEdit,
  onClose,
  onSaved,
}) => {
  const itemRef = useRef<HTMLLIElement>(null);
  const started = slotHasStarted(reservation.date, reservation.slot);
  const requirements = reservation.requirements ?? [];

  // After a change, bring the reservation into view: the hiker may have several
  useEffect(() => {
    if (highlighted) itemRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlighted]);

  return (
    <li
      ref={itemRef}
      className={`bg-white rounded-3xl border shadow-sm p-6 space-y-4 transition-shadow ${
        highlighted ? 'border-[#234E39] ring-2 ring-[#234E39]/40' : 'border-[#EFEADF]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-serif font-bold text-[#1C2826] flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-[#234E39]" />
            {formatLongDate(reservation.date)}
          </h2>
          <p className="text-xs text-[#7C8885] mt-1">Reservation {bookingReference(reservation.id)}</p>
          {started && (
            <span className="inline-block mt-2 px-3 py-1 rounded-full bg-[#EFEADF] text-[#5A6865] text-xs font-semibold">
              Started
            </span>
          )}
        </div>
        {!editing && (
          <button
            type="button"
            onClick={onEdit}
            disabled={started}
            className="flex items-center gap-2 px-4 py-2 bg-[#234E39] text-white rounded-xl text-sm font-medium hover:bg-[#1C3E2E] transition-colors disabled:opacity-40 disabled:hover:bg-[#234E39] cursor-pointer disabled:cursor-not-allowed"
          >
            <Pencil className="w-4 h-4" />
            Change reservation
          </button>
        )}
      </div>

      <dl className="grid sm:grid-cols-3 gap-3 text-sm">
        <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
          <dt className="text-xs uppercase tracking-wider text-[#7C8885] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" /> Time
          </dt>
          <dd className="font-semibold text-[#1C2826] mt-0.5">{reservation.slot}</dd>
        </div>
        <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
          <dt className="text-xs uppercase tracking-wider text-[#7C8885] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" /> Party
          </dt>
          <dd className="font-semibold text-[#1C2826] mt-0.5">
            {reservation.partySize} {reservation.partySize === 1 ? 'person' : 'people'}
          </dd>
        </div>
        <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
          <dt className="text-xs uppercase tracking-wider text-[#7C8885]">Seats</dt>
          <dd className="font-semibold text-[#1C2826] mt-0.5">
            {reservation.seatings.map((s) => `Table ${s.table_number}: ${s.assigned_seats}`).join(' · ')}
          </dd>
        </div>
      </dl>

      {/* While changing the reservation, the form below lets the staff pick another time */}
      {!editing && <MealMenu menu={reservation.menu} title={`Menu at ${reservation.slot}`} />}

      {/* While changing the reservation, the form below shows the food needs (and lets the staff edit them) */}
      {requirements.length > 0 && !editing && (
        <div>
          <span className="text-xs uppercase tracking-wider text-[#7C8885] flex items-center gap-1.5 mb-2">
            <UtensilsCrossed className="w-3.5 h-3.5" /> Food needs
          </span>
          <ul className="space-y-1.5 text-sm">
            {requirements.map((requirement, index) => (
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
      )}

      {!editing && (
        <p className="text-xs text-[#5A6865]">
          {started
            ? 'The slot has started, so this reservation can no longer be changed.'
            : `You can change this reservation until its slot starts. ${
                notifiesHiker ? 'The hiker is told of the change by email.' : 'This guest has no account, so no email is sent.'
              }`}
        </p>
      )}

      {editing && <ChangeBookingPanel staff booking={reservation} onSaved={onSaved} onClose={onClose} />}
    </li>
  );
};