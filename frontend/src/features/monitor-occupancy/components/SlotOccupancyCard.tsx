import React from 'react';
import { Clock } from 'lucide-react';
import type { OccupancyLevel, SlotOccupancy } from '../types/occupancy.types';
import { occupancyLevel, percentBooked, seatsText } from '../utils/occupancy.utils';

interface SlotOccupancyCardProps {
  slot: SlotOccupancy;
  started: boolean;
}

const LEVELS: Record<OccupancyLevel, { label: string; badge: string; bar: string }> = {
  free: { label: 'Seats available', badge: 'bg-[#E3F1E8] text-[#234E39]', bar: 'bg-[#234E39]' },
  busy: { label: 'Almost full', badge: 'bg-[#FFF3D6] text-[#8A5A00]', bar: 'bg-[#D9961A]' },
  full: { label: 'Full', badge: 'bg-[#FDECEC] text-[#B00020]', bar: 'bg-[#B00020]' },
};

export const SlotOccupancyCard: React.FC<SlotOccupancyCardProps> = ({ slot, started }) => {
  const percent = percentBooked(slot.bookedSeats, slot.totalSeats);
  const level = LEVELS[occupancyLevel(slot)];
  const range = `${slot.startTime} - ${slot.endTime}`;

  return (
    <li
      aria-label={`Slot ${range}`}
      className={`bg-white rounded-3xl border border-[#EFEADF] shadow-sm p-5 space-y-4 ${started ? 'opacity-75' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-serif font-bold text-[#1C2826] flex items-center gap-2">
          <Clock className="w-5 h-5 text-[#234E39]" />
          {range}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {started && (
            <span className="px-3 py-1 rounded-full bg-[#EFEADF] text-[#5A6865] text-xs font-semibold">Started</span>
          )}
          <span className={`px-3 py-1 rounded-full text-xs font-semibold ${level.badge}`}>{level.label}</span>
        </div>
      </div>

      <div
        role="meter"
        aria-label={`Seats booked in ${range}`}
        aria-valuemin={0}
        aria-valuemax={slot.totalSeats}
        aria-valuenow={slot.bookedSeats}
        className="h-3 w-full rounded-full bg-[#EFEADF] overflow-hidden"
      >
        <div className={`h-full rounded-full ${level.bar}`} style={{ width: `${percent}%` }} />
      </div>

      <dl className="grid grid-cols-3 gap-3 text-sm">
        <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
          <dt className="text-xs uppercase tracking-wider text-[#7C8885]">Booked</dt>
          <dd className="font-semibold text-[#1C2826] mt-0.5">{seatsText(slot.bookedSeats)}</dd>
        </div>
        <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
          <dt className="text-xs uppercase tracking-wider text-[#7C8885]">Remaining</dt>
          <dd className="font-semibold text-[#1C2826] mt-0.5">{seatsText(slot.availableSeats)}</dd>
        </div>
        <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
          <dt className="text-xs uppercase tracking-wider text-[#7C8885]">Capacity</dt>
          <dd className="font-semibold text-[#1C2826] mt-0.5">{seatsText(slot.totalSeats)}</dd>
        </div>
      </dl>
    </li>
  );
};