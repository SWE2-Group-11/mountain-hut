import React from 'react';
import { AlertCircle, Clock, Loader2, PartyPopper } from 'lucide-react';
import type { Reservation } from '../../reservation/types/reservation.types';
import { useAcceptOffer, type AcceptOutcome } from '../hooks/useAcceptOffer';
import { offerDeadlineText } from '../utils/offerDeadline';

interface AcceptOfferBoxProps {
  booking: Reservation;
  onDone: (outcome: AcceptOutcome) => void;
}

// The seats offered from the waiting list: held for the hiker until the deadline
export const AcceptOfferBox: React.FC<AcceptOfferBoxProps> = ({ booking, onDone }) => {
  const { accepting, error, accept } = useAcceptOffer(booking, onDone);
  const people = `${booking.partySize} ${booking.partySize === 1 ? 'person' : 'people'}`;

  return (
    <div
      role="group"
      aria-label="Seats offered"
      className="border-2 border-[#2F7A55] bg-gradient-to-br from-[#EEF5F0] to-white rounded-2xl p-5 space-y-4"
    >
      <div className="flex items-start gap-4">
        <span className="w-11 h-11 rounded-2xl bg-[#234E39] text-white flex items-center justify-center shrink-0">
          <PartyPopper className="w-5 h-5" />
        </span>
        <div className="space-y-2">
          <h3 className="font-serif font-bold text-xl text-[#1C2826]">Seats are free for you</h3>
          <p className="text-sm text-[#5A6865]">
            We are holding a table for {people} at {booking.slot}. If you do not accept, the seats go to the next hiker on the list.
          </p>
          {booking.offerExpiresAt && (
            <p className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FDF6E3] border border-[#E0B84A] text-[#6B5200] text-xs font-semibold">
              <Clock className="w-3.5 h-3.5" />
              Accept before {offerDeadlineText(booking.offerExpiresAt)}
            </p>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-red-700 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-500 mt-0.5" />
          <div>{error}</div>
        </div>
      )}

      <button
        type="button"
        onClick={accept}
        disabled={accepting}
        className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3 bg-[#234E39] text-white rounded-xl text-sm font-semibold shadow-sm hover:bg-[#1C3E2E] disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
      >
        {accepting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Accepting...
          </>
        ) : (
          'Accept the seats'
        )}
      </button>
    </div>
  );
};