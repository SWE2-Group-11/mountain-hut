import React, { useEffect, useRef } from 'react';
import { CalendarDays, CalendarX, Pencil } from 'lucide-react';
import type { Reservation } from '../../reservation/types/reservation.types';
import { canChange, changeDeadlineText, CHANGE_CUTOFF_HOURS } from '../utils/changeWindow';
import { bookingReference } from '../utils/bookingReference';
import { ChangeBookingPanel } from './ChangeBookingPanel';
import { CancelBookingPanel } from './CancelBookingPanel';
import type { CancelOutcome } from '../hooks/useCancelBooking';
import { MealMenu } from '../../meal-menu/components/MealMenu';
import { formatLongDate } from '../utils/formatLongDate';
import { BookingSummary, FoodNeedsList } from './BookingFacts';

interface BookingItemProps {
  booking: Reservation;
  editing: boolean;
  cancelling: boolean;
  cancelled?: boolean;
  highlighted?: boolean;
  onEdit: () => void;
  onClose: () => void;
  onSaved: (updated: Reservation) => void;
  onCancel: () => void;
  onCancelClose: () => void;
  onCancelled: (outcome: CancelOutcome) => void;
}

export const BookingItem: React.FC<BookingItemProps> = ({
  booking,
  editing,
  cancelling,
  cancelled = false,
  highlighted = false,
  onEdit,
  onClose,
  onSaved,
  onCancel,
  onCancelClose,
  onCancelled,
}) => {
  const itemRef = useRef<HTMLLIElement>(null);
  const changeable = canChange(booking);

  // After a change, bring the booking into view: with several bookings it can be far down the page
  useEffect(() => {
    if (highlighted) itemRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlighted]);

  return (
    <li
      ref={itemRef}
      className={`bg-white rounded-3xl border shadow-sm p-6 space-y-4 transition-shadow ${
        highlighted ? 'border-[#234E39] ring-2 ring-[#234E39]/40' : 'border-[#EFEADF]'
      } ${cancelled ? 'opacity-60' : ''}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-serif font-bold text-[#1C2826] flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-[#234E39]" />
            {formatLongDate(booking.date)}
          </h2>
          <p className="text-xs text-[#7C8885] mt-1">Booking {bookingReference(booking.id)}</p>
          {cancelled && (
            <span className="inline-block mt-2 px-3 py-1 rounded-full bg-[#FDECEC] text-[#B00020] text-xs font-semibold">
              Cancelled
            </span>
          )}
        </div>
        {!editing && !cancelling && !cancelled && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onEdit}
              disabled={!changeable}
              className="flex items-center gap-2 px-4 py-2 bg-[#234E39] text-white rounded-xl text-sm font-medium hover:bg-[#1C3E2E] transition-colors disabled:opacity-40 disabled:hover:bg-[#234E39] cursor-pointer disabled:cursor-not-allowed"
            >
              <Pencil className="w-4 h-4" />
              Change booking
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-[#B00020] text-[#B00020] rounded-xl text-sm font-medium hover:bg-[#FDECEC] transition-colors cursor-pointer"
            >
              <CalendarX className="w-4 h-4" />
              Cancel booking
            </button>
          </div>
        )}
      </div>

      <BookingSummary booking={booking} />

      {/* The menu of the booked meal (while changing the booking, the panel below lets you pick another time) */}
      {!editing && <MealMenu menu={booking.menu} title={`Menu at ${booking.slot}`} />}

      {/* While changing the booking, the panel below shows the food needs (and lets you edit them) */}
      {!editing && <FoodNeedsList requirements={booking.requirements} />}

      {!editing && !cancelling && !cancelled && (
        <p className="text-xs text-[#5A6865]">
          {changeable
            ? `You can change this booking until ${changeDeadlineText(booking)}. You can cancel it at any time.`
            : `This booking can no longer be changed: changes close ${CHANGE_CUTOFF_HOURS} hours before it starts. You can still cancel it.`}
        </p>
      )}

      {cancelled && (
        <p className="text-xs text-[#5A6865]">This booking was cancelled. The places are free again.</p>
      )}

      {editing && <ChangeBookingPanel booking={booking} onSaved={onSaved} onClose={onClose} />}
      {cancelling && <CancelBookingPanel booking={booking} onDone={onCancelled} onClose={onCancelClose} />}
    </li>
  );
};