import React, { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { useHikerSearch } from '../../staff-reservation/hooks/useHikerSearch';
import { formatLongDate } from '../../my-bookings/utils/formatLongDate';
import { useFoundReservations, type FoundReservation } from '../hooks/useFoundReservation';
import type { HikerMatch } from '../../staff-reservation/types/staffReservation.types';

// How many upcoming reservations a result lists before "and N more"
const MAX_LISTED = 4;

// When the hiker comes: one line for each upcoming reservation, the same for a hiker with an account and for a guest
const upcomingLines = (reservations: FoundReservation[]): string[] => {
  if (reservations.length === 0) return ['No upcoming reservations'];
  const lines = reservations.slice(0, MAX_LISTED).map((r) => {
    const people = `${r.partySize} ${r.partySize === 1 ? 'person' : 'people'}`;
    return `${formatLongDate(r.date)} at ${r.slot} · ${people}`;
  });
  const hidden = reservations.length - MAX_LISTED;
  return hidden > 0 ? [...lines, `and ${hidden} more`] : lines;
};

interface HikerFinderProps {
  onSelect: (hiker: HikerMatch) => void;
}

// "Whose reservation?": the staff search a hiker by name, phone or email, as when they reserve for one
export const HikerFinder: React.FC<HikerFinderProps> = ({ onSelect }) => {
  const [text, setText] = useState('');
  const { results, searching, error, noMatch, tooShort } = useHikerSearch(text);
  const reservationsOf = useFoundReservations(results);

  return (
    <section className="bg-white rounded-3xl border border-[#EFEADF] shadow-sm p-6 space-y-3">
      <div>
        <label htmlFor="reservation-hiker-search" className="block text-sm font-semibold text-[#1C2826] mb-1.5">
          Find the hiker
        </label>
        <div className="relative">
          <Search aria-hidden className="w-4 h-4 text-[#7C8885] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id="reservation-hiker-search"
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search by name, phone or email"
            autoComplete="off"
            className="w-full pl-10 pr-10 py-3 rounded-xl border border-[#D4CDBA] bg-white text-sm text-[#1C2826] focus:outline-none focus:ring-2 focus:ring-[#234E39]/30"
          />
          {searching && (
            <Loader2 aria-hidden className="w-4 h-4 animate-spin text-[#7C8885] absolute right-3.5 top-1/2 -translate-y-1/2" />
          )}
        </div>
      </div>

      {text.trim() === '' && (
        <p className="text-xs text-[#7C8885]">
          Type a name, a phone number or an email. A guest without an account is found while their reservation has not started.
        </p>
      )}
      {tooShort && <p className="text-xs text-[#7C8885]">Keep typing to search.</p>}
      {error && (
        <p role="alert" className="text-xs text-[#B00020]">
          {error}
        </p>
      )}
      {noMatch && (
        <p className="text-xs text-[#5A6865]">
          No hiker found. Check the spelling or search by phone or email. A guest without an account is found only
          until their slot starts.
        </p>
      )}

      {results.length > 0 && (
        <ul aria-label="Matching hikers" className="space-y-2">
          {results.map((match, index) => {
            const reservations = reservationsOf(match);
            return (
              <li
                key={`${match.id ?? 'guest'}-${match.bookingId ?? index}`}
                className="flex items-center justify-between gap-3 bg-[#FAF6EE] border border-[#EFEADF] rounded-xl px-4 py-3"
              >
                <div className="min-w-0 text-sm">
                  <div className="font-semibold text-[#1C2826] truncate">{match.fullname}</div>
                  <div className="text-xs text-[#7C8885] truncate">
                    {[match.mobile_number, match.email].filter(Boolean).join(' · ') || 'No contact details'}
                    {!match.hasAccount && ' · guest without an account'}
                  </div>
                  {reservations && (
                    <div className="mt-1 space-y-0.5 text-xs font-semibold text-[#234E39]">
                      {upcomingLines(reservations).map((line) => (
                        <div key={line}>{line}</div>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onSelect(match)}
                  aria-label={`Show the reservations of ${match.fullname}`}
                  className="shrink-0 px-3 py-1.5 bg-[#234E39] text-white rounded-lg text-xs font-medium hover:bg-[#1C3E2E] cursor-pointer"
                >
                  Show reservations
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};