import React from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { formatMoment } from '../../register-hike/utils/hikeTime';
import type { HikeAlert } from '../types/hikeAlerts.types';

interface HikeAlertPopupsProps {
  alerts: HikeAlert[];
  /** The alerts that do not fit on the screen: they are summed up in one line */
  hiddenCount: number;
  onDismiss: (alertId: number) => void;
  onDismissAll: () => void;
}

// The pop-ups of the staff: a hiker who is missing, and the good news when the hiker is back
export const HikeAlertPopups: React.FC<HikeAlertPopupsProps> = ({ alerts, hiddenCount, onDismiss, onDismissAll }) => {
  if (alerts.length === 0) return null;
  const total = alerts.length + hiddenCount;

  return (
    <div className="fixed top-20 right-4 z-50 w-[calc(100%-2rem)] max-w-sm space-y-3">
      {total > 1 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onDismissAll}
            className="px-3 py-1 rounded-full bg-white/90 text-xs font-semibold text-[#1C2826] shadow hover:bg-white cursor-pointer"
          >
            Close all
          </button>
        </div>
      )}
      {alerts.map((alert) =>
        alert.kind === 'overdue' ? (
          <div
            key={alert.id}
            role="alert"
            className="flex items-start gap-3 rounded-2xl bg-[#B00020] text-white px-5 py-4 shadow-2xl"
          >
            <AlertTriangle className="w-6 h-6 shrink-0 mt-0.5" />
            <div className="text-sm space-y-1">
              <p className="font-bold">Hiker not back: {alert.hikerName}</p>
              <p className="text-white/90">
                {alert.destination}. Expected back {formatMoment(alert.expectedReturnAt)}.
              </p>
              <p className="text-white/90">Overdue by at least {alert.overdueHours} hours.</p>
              <Link to="/staff/hikes" className="inline-block font-semibold underline">
                See the active hikes
              </Link>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(alert.id)}
              aria-label={`Close the alert for ${alert.hikerName}`}
              className="ml-auto p-1 rounded-lg hover:bg-white/15 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div
            key={alert.id}
            role="status"
            className="flex items-start gap-3 rounded-2xl bg-[#234E39] text-white px-5 py-4 shadow-2xl"
          >
            <CheckCircle2 className="w-6 h-6 shrink-0 mt-0.5" />
            <div className="text-sm space-y-1">
              <p className="font-bold">Hiker back safely: {alert.hikerName}</p>
              <p className="text-white/90">
                {alert.hikerName} confirmed the return from {alert.destination}. The emergency is solved.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(alert.id)}
              aria-label={`Close the message about ${alert.hikerName}`}
              className="ml-auto p-1 rounded-lg hover:bg-white/15 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ),
      )}
      {hiddenCount > 0 && (
        <Link
          to="/staff/hikes"
          className="block rounded-2xl bg-[#7A1020] text-white text-sm font-semibold px-5 py-3 shadow-2xl hover:bg-[#5E0C19]"
        >
          {hiddenCount === 1 ? '1 more alert' : `${hiddenCount} more alerts`}: see all the active hikes
        </Link>
      )}
    </div>
  );
};