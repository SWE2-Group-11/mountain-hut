import React from 'react';
import { RefreshCw } from 'lucide-react';
import { useActiveHikes } from '../hooks/useActiveHikes';
import { isOverdue } from '../utils/activeHikes.utils';
import { ActiveHikeCard } from './ActiveHikeCard';

export const ActiveHikesBoard: React.FC = () => {
  const { hikes, loading, refreshing, error, stale, updatedAt, now, reload } = useActiveHikes();
  const busy = loading || refreshing;
  const overdueCount = hikes.filter((h) => isOverdue(h, now)).length;

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!loading && !error ? (
          <p role="status" className="text-sm text-[#3C4A47]">
            <strong>{hikes.length}</strong> {hikes.length === 1 ? 'hiker is' : 'hikers are'} out on a hike
            {overdueCount > 0 && (
              <>
                {', '}
                <strong className="text-[#B00020]">{overdueCount} overdue</strong>
              </>
            )}
            .
          </p>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={reload}
          disabled={busy}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#EFEADF] bg-white text-sm font-medium text-[#3C4A47] hover:bg-[#EFE4D2] cursor-pointer disabled:opacity-60 disabled:cursor-wait disabled:hover:bg-white"
        >
          <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
          {busy ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {/* A bar that moves while the list is being loaded or refreshed; the space stays reserved so the page does not jump */}
      <div className="h-1 w-full rounded-full bg-[#EFEADF] overflow-hidden" aria-hidden={!busy}>
        {busy && <div role="progressbar" aria-label="Loading the active hikes" className="h-full w-full bg-[#234E39] animate-pulse" />}
      </div>

      {loading ? (
        <p role="status" className="text-[#7C8885]">
          Loading the active hikes...
        </p>
      ) : error ? (
        <div role="alert" className="p-4 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-700 space-y-2">
          <p>{error}</p>
          <button type="button" onClick={reload} className="font-semibold underline cursor-pointer">
            Try again
          </button>
        </div>
      ) : hikes.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#EFEADF] p-8 text-center text-[#5A6865]">
          No hiker is out on a hike right now.
        </div>
      ) : (
        <ul className="space-y-5">
          {hikes.map((hike) => (
            <ActiveHikeCard key={hike.id} hike={hike} now={now} />
          ))}
        </ul>
      )}

      {/* Shown also when the list is empty, so a refresh that finds nothing new still gives a sign */}
      {!loading && !error && (
        <p className="text-xs text-[#7C8885]" role="status">
          {stale
            ? 'The list could not be refreshed and may be out of date.'
            : updatedAt
              ? `Updated at ${updatedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}. The page refreshes by itself every minute. Times are the hut's time.`
              : ''}
        </p>
      )}
    </div>
  );
};