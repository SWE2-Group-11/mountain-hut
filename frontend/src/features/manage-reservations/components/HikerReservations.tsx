import React, { useEffect, useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { useAuth } from '../../auth/useAuth';
import type { HikerMatch } from '../../staff-reservation/types/staffReservation.types';
import type { Reservation } from '../../reservation/types/reservation.types';
import type { CancelOutcome } from '../../my-bookings/hooks/useCancelBooking';
import { bookingReference } from '../../my-bookings/utils/bookingReference';
import { useHikerReservations } from '../hooks/useHikerReservations';
import { ReservationCard } from './ReservationCard';

interface HikerReservationsProps {
  hiker: HikerMatch;
}

// What the pop-up at the top of the page tells: a reservation was changed, or cancelled (or found already cancelled)
type Notice = { kind: 'changed' | 'cancelled' | 'gone'; id: number; reference: string };

// The reservations of the picked hiker, each one with its "Change reservation" button and, for the warden, "Cancel reservation"
export const HikerReservations: React.FC<HikerReservationsProps> = ({ hiker }) => {
  const { user } = useAuth();
  const { reservations, loading, error, reload, replaceReservation, removeReservation } = useHikerReservations(hiker);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  // The latest change or cancellation: confirmed in a pop-up for a few seconds; a changed reservation is also highlighted
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const handleSaved = (updated: Reservation) => {
    replaceReservation(updated);
    setEditingId(null);
    setNotice({ kind: 'changed', id: updated.id, reference: bookingReference(updated.id) });
  };

  const handleCancelled = (id: number, outcome: CancelOutcome) => {
    removeReservation(id);
    setCancellingId(null);
    setNotice({ kind: outcome === 'gone' ? 'gone' : 'cancelled', id, reference: bookingReference(id) });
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

  // CONFIRMATION: visible without scrolling, closes by itself after a few seconds. It is also
  // shown when the last reservation was just cancelled, so it comes before the empty list.
  const confirmation = notice && (
    <div
      role="status"
      className="fixed top-24 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md flex items-center gap-3 rounded-2xl bg-[#234E39] text-white px-5 py-4 shadow-2xl"
    >
      <CheckCircle2 className="w-6 h-6 shrink-0" />
      <div className="text-sm">
        <p className="font-bold">
          {notice.kind === 'changed' && 'Reservation changed'}
          {notice.kind === 'cancelled' && 'Reservation cancelled'}
          {notice.kind === 'gone' && 'Reservation already cancelled'}
        </p>
        <p className="text-white/85">
          {notice.kind === 'changed' && `Reservation ${notice.reference} was updated.`}
          {notice.kind === 'cancelled' && `Reservation ${notice.reference} was cancelled. The seats are free again.`}
          {notice.kind === 'gone' && `Reservation ${notice.reference} was already cancelled, so nothing was changed.`}
          {notice.kind !== 'gone' && hiker.hasAccount && ' The hiker was told by email.'}
        </p>
      </div>
      <button
        type="button"
        onClick={() => setNotice(null)}
        aria-label="Close confirmation"
        className="ml-auto p-1 rounded-lg hover:bg-white/15 cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );

  if (reservations.length === 0) {
    return (
      <>
        {confirmation}
        <div className="bg-white rounded-3xl border border-[#EFEADF] p-8 text-center space-y-2">
          <p className="text-[#1C2826] font-medium [overflow-wrap:anywhere]">{hiker.fullname} has no upcoming reservations.</p>
          <p className="text-sm text-[#5A6865]">
            A reservation whose slot has already started is not shown here, and it can no longer be changed.
          </p>
        </div>
      </>
    );
  }

  return (
    <>
      {confirmation}

      <ul aria-label={`Reservations of ${hiker.fullname}`} className="space-y-5">
        {reservations.map((reservation) => (
          <ReservationCard
            key={reservation.id}
            reservation={reservation}
            notifiesHiker={hiker.hasAccount}
            editing={editingId === reservation.id}
            highlighted={notice?.kind === 'changed' && notice.id === reservation.id}
            canCancel={user?.role === 'warden'}
            cancelling={cancellingId === reservation.id}
            onEdit={() => {
              setNotice(null);
              setCancellingId(null);
              setEditingId(reservation.id);
            }}
            onClose={() => setEditingId(null)}
            onSaved={handleSaved}
            onCancel={() => {
              setNotice(null);
              setEditingId(null);
              setCancellingId(reservation.id);
            }}
            onCancelClose={() => setCancellingId(null)}
            onCancelled={(outcome) => handleCancelled(reservation.id, outcome)}
          />
        ))}
      </ul>
    </>
  );
};