import React from 'react';
import { Hourglass } from 'lucide-react';

interface SummaryBoxProps {
  selectedDate: Date | null;
  selectedTime: string | null;
  partySize: number;
  isFormValid: boolean;
  maxSeats: number;
  /** The party is bigger than the seats left: the request joins the waiting list */
  joinsWaitingList: boolean;
   isSubmitting: boolean;
  onBookTable: () => void | Promise<unknown>;
 
}

export const SummaryBox: React.FC<SummaryBoxProps> = ({
  selectedDate,
  selectedTime,
  partySize,
  isFormValid,
  maxSeats,
  joinsWaitingList,
     isSubmitting,
  onBookTable,
}) => {
  const formattedDate = selectedDate
    ? selectedDate.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';

  return (
    <div
      className={`rounded-2xl p-6 mt-6 border transition-colors duration-300 ${
        joinsWaitingList
          ? 'bg-[#FDF6E3] border-2 border-[#E0B84A]'
          : 'bg-[#FAF6EE] border-dashed border-[#D4CDBA]'
      }`}
    >
      {joinsWaitingList && (
        <div role="status" className="flex items-start gap-3 rounded-xl bg-[#F6E4A8] text-[#5A4400] px-4 py-3 mb-5">
          <Hourglass className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-bold">Want to join the waiting list?</p>
            <p className="text-xs mt-0.5">There are not enough seats for your party, so no table is booked now.</p>
          </div>
        </div>
      )}
      <h3 className="text-xs font-bold tracking-wider text-[#7C8885] uppercase mb-4">
        {joinsWaitingList ? 'Your waiting list request' : 'Your Reservation'}
      </h3>

      <div className="grid grid-cols-2 gap-y-4 mb-6 text-sm">
        <div>
          <span className="block text-[#7C8885] text-xs mb-1">
            Date
          </span>
          <span className="font-semibold text-[#1C2826]">
            {formattedDate}
          </span>
        </div>

        <div>
          <span className="block text-[#7C8885] text-xs mb-1">
            Time
          </span>
          <span className="font-semibold text-[#1C2826]">
            {selectedTime || '—'}
          </span>
        </div>

        <div>
          <span className="block text-[#7C8885] text-xs mb-1">
            Party
          </span>
          <span className="font-semibold text-[#1C2826]">
            {partySize} people
          </span>
        </div>

        <div>
          <span className="block text-[#7C8885] text-xs mb-1">
            Available seats
          </span>

          <span className="font-semibold text-[#1C2826]">
            {selectedTime
              ? `${maxSeats} available`
              : 'Select a time'}
          </span>
        </div>
      </div>

    <button
  type="button"
  disabled={!isFormValid || isSubmitting}
  onClick={onBookTable}
  className={`w-full py-4 rounded-xl font-semibold text-white transition-all shadow-sm flex items-center justify-center gap-2 ${
    isFormValid && !isSubmitting
      ? joinsWaitingList
        ? 'bg-[#B45309] hover:bg-[#92400E] cursor-pointer'
        : 'bg-[#234E39] hover:bg-[#1C3E2E] cursor-pointer'
      : joinsWaitingList
        ? 'bg-[#D8B98A] cursor-not-allowed opacity-80'
        : 'bg-[#9FB2A9] cursor-not-allowed opacity-80'
  }`}
>
  {joinsWaitingList && <Hourglass className="w-4 h-4" />}
  {joinsWaitingList
    ? isSubmitting
      ? 'Joining...'
      : 'Join the waiting list'
    : isSubmitting
      ? 'Booking...'
      : 'Book Table'}
</button>

      <p className="text-center text-xs text-[#7C8885] mt-3">
        {isFormValid
          ? joinsWaitingList
            ? 'No table is booked yet. If seats free up, you get an email and 6 hours to accept.'
            : 'Ready to confirm your booking.'
          : 'Select a date, time and number of people to continue.'}
      </p>
    </div>
  );
};