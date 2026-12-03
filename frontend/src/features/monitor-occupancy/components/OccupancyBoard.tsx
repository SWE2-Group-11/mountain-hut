import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { addDays, parseDate } from '../../repeat-week/utils/weeks';
import { formatLocalDate } from '../../slot-setup/utils/slotSetup.utils';
import { hutToday, slotHasStarted } from '../../slot-menus/utils/menuWindow';
import { useOccupancy } from '../hooks/useOccupancy';
import { dayTotals, percentBooked, seatsText } from '../utils/occupancy.utils';
import { SlotOccupancyCard } from './SlotOccupancyCard';

const longDate = (date: string): string =>
  parseDate(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

const navButton =
  'p-2.5 rounded-xl border border-[#EFEADF] bg-white text-[#3C4A47] hover:bg-[#EFE4D2] cursor-pointer';

export const OccupancyBoard: React.FC = () => {
  const { date, setDate, slots, loading, error, stale, updatedAt, reload } = useOccupancy();
  // "Today" is the day at the hut, not the day of the employee's computer
  const today = hutToday();
  const totals = dayTotals(slots);

  const shiftDay = (days: number) => setDate(formatLocalDate(addDays(parseDate(date), days)));

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <button type="button" aria-label="Previous day" onClick={() => shiftDay(-1)} className={navButton}>
          <ChevronLeft className="w-5 h-5" />
        </button>
        <div>
          <label htmlFor="occupancy-day" className="block text-[10px] uppercase font-bold tracking-widest text-[#7C8885] mb-1.5">
            Day
          </label>
          <input
            id="occupancy-day"
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="rounded-xl border border-[#EFEADF] bg-white px-3 py-2.5 text-sm text-[#1C2826] focus:outline-none focus:ring-2 focus:ring-[#234E39]/30"
          />
        </div>
        <button type="button" aria-label="Next day" onClick={() => shiftDay(1)} className={navButton}>
          <ChevronRight className="w-5 h-5" />
        </button>
        {date !== today && (
          <button
            type="button"
            onClick={() => setDate(today)}
            className="px-4 py-2.5 rounded-xl border border-[#234E39] text-[#234E39] text-sm font-medium hover:bg-[#EFE4D2] cursor-pointer"
          >
            Back to today
          </button>
        )}
        <button
          type="button"
          onClick={reload}
          className="ml-auto flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#EFEADF] bg-white text-sm font-medium text-[#3C4A47] hover:bg-[#EFE4D2] cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      <h2 className="text-xl font-serif font-bold text-[#1C2826] flex flex-wrap items-center gap-3">
        {longDate(date)}
        {date === today && (
          <span className="px-3 py-1 rounded-full bg-[#E3F1E8] text-[#234E39] text-xs font-semibold">Today</span>
        )}
      </h2>

      {loading ? (
        <p role="status" className="text-[#7C8885]">
          Loading the occupancy...
        </p>
      ) : error ? (
        <div role="alert" className="p-4 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-700 space-y-2">
          <p>{error}</p>
          <button type="button" onClick={reload} className="font-semibold underline cursor-pointer">
            Try again
          </button>
        </div>
      ) : slots.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#EFEADF] p-8 text-center space-y-3">
          <p className="text-[#5A6865]">There are no slots on this day.</p>
          <Link
            to={`/staff/slots?date=${date}`}
            className="inline-block px-5 py-2.5 bg-[#234E39] text-white rounded-xl font-medium text-sm hover:bg-[#1C3E2E] transition-colors"
          >
            Create slots
          </Link>
        </div>
      ) : (
        <>
          <section aria-label="Whole day" className="bg-[#234E39] text-white rounded-3xl p-6 space-y-3">
            <p className="text-xs uppercase tracking-widest text-white/70">Whole day</p>
            <p className="text-2xl font-serif font-bold">
              {seatsText(totals.bookedSeats)} booked of {totals.totalSeats} ({percentBooked(totals.bookedSeats, totals.totalSeats)}%)
            </p>
            <p className="text-sm text-white/85">
              {seatsText(totals.availableSeats)} remaining in {slots.length} {slots.length === 1 ? 'slot' : 'slots'}
            </p>
          </section>

          <ul className="space-y-4">
            {slots.map((slot) => (
              <SlotOccupancyCard key={slot.startTime} slot={slot} started={slotHasStarted(slot)} />
            ))}
          </ul>

          <p className="text-xs text-[#7C8885]" role="status">
            {stale
              ? 'The numbers could not be refreshed and may be out of date.'
              : updatedAt
                ? `Updated at ${updatedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. The page refreshes by itself every 30 seconds.`
                : ''}
          </p>
        </>
      )}
    </div>
  );
};