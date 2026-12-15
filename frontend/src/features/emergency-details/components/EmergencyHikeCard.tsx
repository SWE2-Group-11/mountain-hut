import React, { useState } from 'react';
import { AlertTriangle, Check, ClipboardCopy, Mail, MapPin, Phone, Route, ShieldAlert, StickyNote, Users } from 'lucide-react';
import { formatMoment, formatSpan, telHref } from '../../active-hikes/utils/activeHikes.utils';
import type { EmergencyHike } from '../types/emergencyDetails.types';
import { emergencySummary, partyLine } from '../utils/emergencyDetails.utils';

type CopyState = 'idle' | 'copied' | 'failed';

const NOT_PROVIDED = <span className="text-[#7C8885]">Not provided</span>;

// A labelled line with an icon: the label above, the value below
const Field: React.FC<{ icon: React.ReactNode; label: string; children: React.ReactNode }> = ({ icon, label, children }) => (
  <p className="flex items-start gap-2 text-[#1C2826]">
    <span className="mt-0.5 shrink-0 text-[#234E39]">{icon}</span>
    <span className="min-w-0 break-words">
      <span className="block text-xs uppercase tracking-wider text-[#7C8885]">{label}</span>
      {children}
    </span>
  </p>
);

const PhoneLink: React.FC<{ number: string | null }> = ({ number }) =>
  number ? (
    <a href={telHref(number)} className="font-semibold underline">
      {number}
    </a>
  ) : (
    NOT_PROVIDED
  );

// A missing hike with everything the warden may need to tell the rescue services
export const EmergencyHikeCard: React.FC<{ hike: EmergencyHike }> = ({ hike }) => {
  const [copy, setCopy] = useState<CopyState>('idle');
  const { hiker } = hike;

  const copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(emergencySummary(hike));
      setCopy('copied');
      setTimeout(() => setCopy('idle'), 3000);
    } catch {
      setCopy('failed');
    }
  };

  return (
    <li
      aria-label={`Missing hike of ${hiker.fullname}`}
      className="bg-white rounded-3xl border border-[#B00020] ring-2 ring-[#B00020]/15 shadow-sm p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-serif font-bold text-[#1C2826]">{hiker.fullname}</h2>
          <p className="flex items-center gap-1.5 text-sm text-[#3C4A47] mt-1">
            <MapPin className="w-4 h-4 text-[#234E39]" />
            {hike.destination}
          </p>
        </div>
        <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#FDECEC] text-[#B00020]">
          <AlertTriangle className="w-3.5 h-3.5" />
          Overdue by {formatSpan(hike.overdueMinutes)}
        </span>
      </div>

      <section aria-label="Hike" className="space-y-3">
        <dl className="grid sm:grid-cols-2 gap-3 text-sm">
          <div className="bg-[#FAF6EE] rounded-2xl px-4 py-3">
            <dt className="text-xs uppercase tracking-wider text-[#7C8885]">Left at</dt>
            <dd className="font-semibold text-[#1C2826] mt-0.5">{formatMoment(hike.plannedDepartureAt)}</dd>
          </div>
          <div className="bg-[#FDECEC] rounded-2xl px-4 py-3">
            <dt className="text-xs uppercase tracking-wider text-[#7C8885]">Expected back</dt>
            <dd className="font-semibold text-[#B00020] mt-0.5">{formatMoment(hike.expectedReturnAt)}</dd>
          </div>
        </dl>
        <p className="flex items-start gap-2 text-sm text-[#1C2826]">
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
      </section>

      <section aria-label="Hiker" className="grid sm:grid-cols-2 gap-4 text-sm border-t border-[#EFEADF] pt-4">
        <Field icon={<Phone className="w-4 h-4" />} label="Mobile">
          <PhoneLink number={hiker.mobileNumber} />
        </Field>
        <Field icon={<Mail className="w-4 h-4" />} label="Email">
          <a href={`mailto:${hiker.email}`} className="font-semibold underline">
            {hiker.email}
          </a>
        </Field>
        <Field icon={<ShieldAlert className="w-4 h-4" />} label="Emergency contact">
          {hiker.emergencyContact ? <span className="font-semibold">{hiker.emergencyContact}</span> : NOT_PROVIDED}
        </Field>
        <Field icon={<StickyNote className="w-4 h-4" />} label="Notes">
          {hiker.notes ? <span className="font-semibold">{hiker.notes}</span> : NOT_PROVIDED}
        </Field>
      </section>

      <section aria-label="Party" className="border-t border-[#EFEADF] pt-4 space-y-2 text-sm">
        <p className="flex items-center gap-2 font-semibold text-[#1C2826]">
          <Users className="w-4 h-4 text-[#234E39]" />
          {partyLine(hike)}
        </p>
        {hike.partyMembers.length > 0 && (
          <ul className="grid sm:grid-cols-2 gap-2">
            {hike.partyMembers.map((member) => (
              <li key={member.id} className="bg-[#FAF6EE] rounded-2xl px-4 py-2.5">
                <span className="block font-semibold text-[#1C2826]">{member.fullName}</span>
                <PhoneLink number={member.mobileNumber} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t border-[#EFEADF] pt-4">
        <button
          type="button"
          onClick={() => void copyDetails()}
          className="flex items-center gap-2 px-4 py-2.5 bg-[#234E39] text-white rounded-xl text-sm font-medium hover:bg-[#1C3E2E] transition-colors cursor-pointer"
        >
          {copy === 'copied' ? <Check className="w-4 h-4" /> : <ClipboardCopy className="w-4 h-4" />}
          Copy details
        </button>
        <span role="status" className={`text-sm ${copy === 'failed' ? 'text-[#B00020]' : 'text-[#234E39]'}`}>
          {copy === 'copied' && 'Copied. You can paste it into a message.'}
          {copy === 'failed' && 'Could not copy. Select the text above and copy it.'}
        </span>
      </div>
    </li>
  );
};