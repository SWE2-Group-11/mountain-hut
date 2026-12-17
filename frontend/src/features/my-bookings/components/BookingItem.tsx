import React, { useEffect, useRef } from 'react';
import { CalendarDays, CalendarX, CheckCircle2, Hourglass, Pencil, Ticket } from 'lucide-react';
import type { Reservation } from '../../reservation/types/reservation.types';
import { canChange, changeDeadlineText, CHANGE_CUTOFF_HOURS } from '../utils/changeWindow';
import { bookingReference } from '../utils/bookingReference';
import { ChangeBookingPanel } from './ChangeBookingPanel';
import { CancelBookingPanel } from './CancelBookingPanel';
import type { CancelOutcome } from '../hooks/useCancelBooking';
import { MealMenu } from '../../meal-menu/components/MealMenu';
import { formatLongDate } from '../utils/formatLongDate';
import { BookingSummary, FoodNeedsList } from './BookingFacts';
import { AcceptOfferBox } from './AcceptOfferBox';
import { WaitingSteps } from './WaitingSteps';
import type { AcceptOutcome } from '../hooks/useAcceptOffer';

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
  onAccepted: (outcome: AcceptOutcome) => void;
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
  onAccepted,
}) => {
  const itemRef = useRef<HTMLLIElement>(null);
  // On the waiting list, or with seats offered: not a table yet, so it cannot be changed
  const waiting = booking.status === 'waiting';
  const offered = booking.status === 'offered';
  const pending = waiting || offered;
  const changeable = !pending && canChange(booking);

  // After a change, bring the booking into view: with several bookings it can be far down the page
  useEffect(() => {
    if (highlighted) itemRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlighted]);

  const barColor = cancelled
    ? 'bg-[#B00020]'
    : waiting
      ? 'bg-[#E0B84A]'
      : offered
        ? 'bg-[#2F7A55]'
        : 'bg-[#234E39]';
  const kindLabel = waiting ? 'Waiting list request' : offered ? 'Offer from the waiting list' : 'Booking';
  const showActions = !editing && !cancelling && !cancelled;

  return (
    <li
      ref={itemRef}
      className={`relative overflow-hidden bg-white rounded-3xl border shadow-sm p-6 pl-8 space-y-5 transition-shadow ${
        highlighted ? 'border-[#234E39] ring-2 ring-[#234E39]/40' : 'border-[#EFEADF]'
      } ${cancelled ? 'opacity-60' : ''}`}
    >
      <span aria-hidden="true" className={`absolute left-0 top-0 bottom-0 w-2 ${barColor}`} />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-widest text-[#7C8885] flex items-center gap-1.5">
            <Ticket className="w-3.5 h-3.5" />
            {kindLabel} {bookingReference(booking.id)}
          </p>
          <h2 className="text-2xl font-serif font-bold text-[#1C2826] flex items-center gap-2 mt-1.5">
            <CalendarDays className="w-6 h-6 text-[#234E39]" />
            {formatLongDate(booking.date)}
          </h2>
        </div>
        {waiting && !cancelled && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FDF6E3] border border-[#E0B84A] text-[#6B5200] text-xs font-semibold">
            <Hourglass className="w-3.5 h-3.5" />
            On the waiting list
          </span>
        )}
        {offered && !cancelled && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#EEF5F0] border border-[#2F7A55] text-[#234E39] text-xs font-semibold">
            <Hourglass className="w-3.5 h-3.5" />
            Seats offered
          </span>
        )}
        {!pending && !cancelled && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#EEF5F0] border border-[#BFD6C7] text-[#234E39] text-xs font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Confirmed
          </span>
        )}
        {cancelled && (
          <span className="inline-block px-3 py-1.5 rounded-full bg-[#FDECEC] text-[#B00020] text-xs font-semibold">
            Cancelled
          </span>
        )}
      </div>

      <BookingSummary booking={booking} />

      {/* Where a waiting list request stands, and what comes next */}
      {pending && !cancelled && !editing && !cancelling && booking.status && (
        <div className="bg-[#FAF6EE] rounded-2xl px-4 py-4">
          <WaitingSteps status={booking.status} />
        </div>
      )}

      {offered && !cancelled && !cancelling && (
        <AcceptOfferBox booking={booking} onDone={onAccepted} />
      )}

      {/* The menu of the booked meal (while changing the booking, the panel below lets you pick another time) */}
      {!editing && <MealMenu menu={booking.menu} title={`Menu at ${booking.slot}`} />}

      {/* While changing the booking, the panel below shows the food needs (and lets you edit them) */}
      {!editing && <FoodNeedsList requirements={booking.requirements} />}

      {showActions && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#EFEADF]">
          <p className="text-xs text-[#5A6865] max-w-md">
            {waiting
              ? 'If seats free up, we offer them to you by email. When the meal starts, the request ends.'
              : offered
                ? 'The seats are held for you until the deadline above. You can decline them at any time.'
                : changeable
                  ? `You can change this booking until ${changeDeadlineText(booking)}. You can cancel it at any time.`
                  : `This booking can no longer be changed: changes close ${CHANGE_CUTOFF_HOURS} hours before it starts. You can still cancel it.`}
          </p>
          <div className="flex flex-wrap gap-2">
            {!pending && (
              <button
                type="button"
                onClick={onEdit}
                disabled={!changeable}
                className="flex items-center gap-2 px-4 py-2 bg-[#234E39] text-white rounded-xl text-sm font-medium hover:bg-[#1C3E2E] transition-colors disabled:opacity-40 disabled:hover:bg-[#234E39] cursor-pointer disabled:cursor-not-allowed"
              >
                <Pencil className="w-4 h-4" />
                Change booking
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="flex items-center gap-2 px-4 py-2 bg-white border border-[#B00020] text-[#B00020] rounded-xl text-sm font-medium hover:bg-[#FDECEC] transition-colors cursor-pointer"
            >
              <CalendarX className="w-4 h-4" />
              {waiting ? 'Withdraw request' : offered ? 'Decline offer' : 'Cancel booking'}
            </button>
          </div>
        </div>
      )}

      {cancelled && (
        <p className="text-xs text-[#5A6865]">
          {waiting
            ? 'This request was withdrawn.'
            : offered
              ? 'This offer was declined. The seats go to the next hiker on the list.'
              : 'This booking was cancelled. The places are free again.'}
        </p>
      )}

      {editing && <ChangeBookingPanel booking={booking} onSaved={onSaved} onClose={onClose} />}
      {cancelling && <CancelBookingPanel booking={booking} onDone={onCancelled} onClose={onCancelClose} />}
    </li>
  );
};