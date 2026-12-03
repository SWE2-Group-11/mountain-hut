import React from 'react';
import { AlertTriangle, MapPin, Phone, Route, ShieldAlert, Timer } from 'lucide-react';
import type { ActiveHike } from '../types/activeHikes.types';
import { formatMoment, isOverdue, returnCountdown, telHref } from '../utils/activeHikes.utils';

interface ActiveHikeCardProps {
  hike: ActiveHike;
  now: Date;
}

export const ActiveHikeCard: React.FC<ActiveHikeCardProps> = ({ hike, now }) => {
  const overdue = isOverdue(hike, now);
  const { hiker } = hike;

  return (
    <li
      aria-label={`Hike of ${hiker.fullname}`}
      className={`bg-white rounded-3xl border shadow-sm p-6 space-y-4 ${
        overdue ? 'border-[#B00020] ring-2 ring-[#B00020]/15' : 'border-[#EFEADF]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-xl font-serif font-bold text-[#1C2826]">{hiker.fullname}</h3>
          <p className="flex items-center gap-1.5 text-sm text-[#3C4A47] mt-1">
            <MapPin className="w-4 h-4 text-[#234E39]" />
            {hike.destination}
          </p>
        </div>
        <span
          className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
            overdue ? 'bg-[#FDECEC] text-[#B00020]' : 'bg-[#E3F1E8] text-[#234E39]'
          }`}
        >
          {overdue ? <AlertTriangle className="w-3.5 h-3.5" /> : <Timer className="w-3.5 h-3.5" />}
          {returnCountdown(hike, now)}
        </span>
      </div>

      <dl className="grid sm:grid-cols-2 gap-3 text-sm">
        <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
          <dt className="text-xs uppercase tracking-wider text-[#7C8885]">Left at</dt>
          <dd className="font-semibold text-[#1C2826] mt-0.5">{formatMoment(hike.plannedDepartureAt)}</dd>
        </div>
        <div className={`rounded-2xl px-4 py-3 ${overdue ? 'bg-[#FDECEC]' : 'bg-[#FAF6EE]'}`}>
          <dt className="text-xs uppercase tracking-wider text-[#7C8885]">Expected back</dt>
          <dd className={`font-semibold mt-0.5 ${overdue ? 'text-[#B00020]' : 'text-[#1C2826]'}`}>
            {formatMoment(hike.expectedReturnAt)}
          </dd>
        </div>
      </dl>

      <div className="space-y-2 text-sm">
        <p className="flex items-start gap-2 text-[#1C2826]">
          <Route className="w-4 h-4 mt-0.5 shrink-0 text-[#234E39]" />
          <span>
            <span className="sr-only">Route: </span>
            {hike.route}
          </span>
        </p>
        {hike.passagePoints.length > 0 && (
          <div>
            <p className="text-xs uppercase tracking-wider text-[#7C8885] mb-1.5">Passage points</p>
            <ol className="flex flex-wrap gap-2">
              {hike.passagePoints.map((point, index) => (
                <li key={index} className="px-3 py-1 rounded-full bg-[#EFE4D2] text-[#1C2826] text-xs font-medium">
                  {index + 1}. {point}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-3 text-sm border-t border-[#EFEADF] pt-4">
        <p className="flex items-start gap-2 text-[#1C2826]">
          <Phone className="w-4 h-4 mt-0.5 shrink-0 text-[#234E39]" />
          <span>
            <span className="block text-xs uppercase tracking-wider text-[#7C8885]">Mobile</span>
            {hiker.mobileNumber ? (
              <a href={telHref(hiker.mobileNumber)} className="font-semibold underline">
                {hiker.mobileNumber}
              </a>
            ) : (
              <span className="text-[#7C8885]">Not provided</span>
            )}
          </span>
        </p>
        <p className="flex items-start gap-2 text-[#1C2826]">
          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-[#234E39]" />
          <span>
            <span className="block text-xs uppercase tracking-wider text-[#7C8885]">Emergency contact</span>
            {hiker.emergencyContact ? (
              <span className="font-semibold">{hiker.emergencyContact}</span>
            ) : (
              <span className="text-[#7C8885]">Not provided</span>
            )}
          </span>
        </p>
      </div>
    </li>
  );
};