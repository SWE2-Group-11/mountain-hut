import React, { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import type { HikerMatch } from '../../staff-reservation/types/staffReservation.types';
import type { Reservation } from '../../reservation/types/reservation.types';
import { bookingReference } from '../../my-bookings/utils/bookingReference';
import { useHikerReservations } from '../hooks/useHikerReservations';
import { ReservationCard } from './ReservationCard';

interface HikerReservationsProps {
  hiker: HikerMatch;
}

// The reservations of the picked hiker, each one with its "Change reservation" button
export const HikerReservations: React.FC<HikerReservationsProps> = ({ hiker }) => {
  const { reservations, loading, error, reload, replaceReservation } = useHikerReservations(hiker);
  const [editingId, setEditingId] = useState<number | null>(null);
  // The reservation just changed: confirmed in a pop-up and highlighted in the list for a few seconds
  const [saved, setSaved] = useState<{ id: number; reference: string } | null>(null);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(null), 6000);
    return () => clearTimeout(timer);
  }, [saved]);

  const handleSaved = (updated: Reservation) => {
    replaceReservation(updated);
    setEditingId(null);
    setSaved({ id: updated.id, reference: bookingReference(updated.id) });
  };

  if (loading) {
    return (
      <p role="status" className="text-[#7C8885]">
        Loading the reservations...
      </p>
    );
  }
  if (error) {
    return (
      <div role="alert" className="p-4 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-700 space-y-2">
        <p>{error}</p>
        <button type="button" onClick={reload} className="font-semibold underline cursor-pointer">
          Try again
        </button>
      </div>
    );
  }
  if (reservations.length === 0) {
    return (
      <div className="bg-white rounded-3xl border border-[#EFEADF] p-8 text-center space-y-2">
        <p className="text-[#1C2826] font-medium [overflow-wrap:anywhere]">{hiker.fullname} has no upcoming reservations.</p>
        <p className="text-sm text-[#5A6865]">
          A reservation whose slot has already started is not shown here, and it can no longer be changed.
        </p>
      </div>
    );
  }

  return (
    <>
      {/* CONFIRMATION: visible without scrolling, closes by itself after a few seconds */}
      {saved && (
        <div
          role="status"
          className="fixed top-24 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md flex items-center gap-3 rounded-2xl bg-[#234E39] text-white px-5 py-4 shadow-2xl"
        >
          <CheckCircle2 className="w-6 h-6 shrink-0" />
          <div className="text-sm">
            <p className="font-bold">Reservation changed</p>
            <p className="text-white/85">
              Reservation {saved.reference} was updated.
              {hiker.hasAccount && ' The hiker was told by email.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSaved(null)}
            aria-label="Close confirmation"
            className="ml-auto p-1 rounded-lg hover:bg-white/15 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <ul aria-label={`Reservations of ${hiker.fullname}`} className="space-y-5">
        {reservations.map((reservation) => (
          <ReservationCard
            key={reservation.id}
            reservation={reservation}
            notifiesHiker={hiker.hasAccount}
            editing={editingId === reservation.id}
            highlighted={saved?.id === reservation.id}
            onEdit={() => {
              setSaved(null);
              setEditingId(reservation.id);
            }}
            onClose={() => setEditingId(null)}
            onSaved={handleSaved}
          />
        ))}
      </ul>
    </>
  );
};