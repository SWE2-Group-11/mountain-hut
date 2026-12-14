import React, { useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import type { RegisteredHike } from '../../register-hike/types/hike.types';
import { PartyMembersList } from '../../register-hike/components/PartySummary';
import { partySizeText } from '../../register-hike/utils/partyText';
import { formatMoment } from '../../register-hike/utils/hikeTime';
import { useConfirmHike } from '../hooks/useConfirmHike';
import type { HikeStatus, MyHike } from '../types/myHikes.types';

const STATUS: Record<HikeStatus, { label: string; className: string }> = {
  registered: { label: 'Planned', className: 'bg-[#EEF3F0] text-[#234E39]' },
  active: { label: 'On the trail', className: 'bg-[#FFF4DB] text-[#7A5600]' },
  overdue: { label: 'Overdue', className: 'bg-[#FDECEE] text-[#B00020]' },
  completed: { label: 'Completed', className: 'bg-[#EEF3F0] text-[#234E39]' },
  cancelled: { label: 'Cancelled', className: 'bg-[#F1EFEA] text-[#5A6865]' },
};

interface HikeItemProps {
  hike: MyHike;
  onConfirmed: (updated: RegisteredHike) => void;
  onOutdated: (notice: string) => void;
}

export const HikeItem: React.FC<HikeItemProps> = ({ hike, onConfirmed, onOutdated }) => {
  const [asking, setAsking] = useState(false);

  // Before the departure the same request cancels the hike
  const notStarted = hike.status === 'registered';
  const { saving, error, confirm } = useConfirmHike(hike.id, notStarted, onConfirmed, onOutdated);
  const open = hike.status === 'registered' || hike.status === 'active' || hike.status === 'overdue';
  const badge = STATUS[hike.status];

  return (
    <li className="bg-white rounded-3xl border border-[#EFEADF] p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-serif font-bold text-xl text-[#1C2826]">{hike.destination}</h2>
          <p className="text-sm text-[#5A6865]">{hike.route}</p>
        </div>
        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${badge.className}`}>{badge.label}</span>
      </div>

      <dl className="grid gap-1 text-sm text-[#5A6865]">
        <div>
          <dt className="inline font-medium text-[#1C2826]">Departure: </dt>
          <dd className="inline">{formatMoment(hike.plannedDepartureAt)}</dd>
        </div>
        <div>
          <dt className="inline font-medium text-[#1C2826]">Expected back: </dt>
          <dd className="inline">{formatMoment(hike.expectedReturnAt)}</dd>
        </div>
        {(hike.partySize !== null || hike.partyMembers.length > 0) && (
          <>
            <div>
              <dt className="inline font-medium text-[#1C2826]">Party: </dt>
              <dd className="inline">{partySizeText(hike.partySize)}</dd>
            </div>
            {hike.partyMembers.length > 0 && (
              <div>
                <dt className="font-medium text-[#1C2826]">Other people</dt>
                <dd>
                  <PartyMembersList members={hike.partyMembers} />
                </dd>
              </div>
            )}
          </>
        )}
        {hike.completedAt && (
          <div>
            <dt className="inline font-medium text-[#1C2826]">{hike.status === 'cancelled' ? 'Cancelled: ' : 'Back safely: '}</dt>
            <dd className="inline">{formatMoment(hike.completedAt)}</dd>
          </div>
        )}
      </dl>

      {open && !asking && (
        <button
          type="button"
          onClick={() => setAsking(true)}
          className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
            notStarted
              ? 'bg-white border border-[#D4CDBA] text-[#1C2826] hover:bg-[#FAF6EE]'
              : 'bg-[#234E39] text-white hover:bg-[#1C3E2E]'
          }`}
        >
          {notStarted ? 'Cancel this hike' : 'I am back safely'}
        </button>
      )}

      {open && asking && (
        <div
          role="alertdialog"
          aria-label={notStarted ? 'Cancel this hike' : 'Confirm your safe return'}
          className="border border-[#D4CDBA] bg-[#FAF6EE] rounded-2xl p-5 space-y-4"
        >
          <p className="text-sm text-[#5A6865]">
            {notStarted
              ? 'The hut will be told that you are not going on this hike. This cannot be undone.'
              : 'The hut will know that you are back and that no follow-up action is required. This cannot be undone.'}
          </p>

          {error && (
            <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2 text-red-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-500 mt-0.5" />
              <div>{error}</div>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setAsking(false)}
              disabled={saving}
              className="px-4 py-2 bg-white border border-[#D4CDBA] text-[#1C2826] rounded-xl text-sm font-medium hover:bg-[#FAF6EE] disabled:opacity-50 cursor-pointer"
            >
              Go back
            </button>
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={saving}
              className="flex items-center gap-2 px-4 py-2 bg-[#234E39] text-white rounded-xl text-sm font-medium hover:bg-[#1C3E2E] disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving...
                </>
              ) : notStarted ? (
                'Yes, cancel hike'
              ) : (
                'Yes, I am back'
              )}
            </button>
          </div>
        </div>
      )}
    </li>
  );
};