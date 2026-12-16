import React from 'react';
import { RefreshCw, Siren } from 'lucide-react';
import { useEmergencyDetails } from '../hooks/useEmergencyDetails';
import { EmergencyHikeCard } from './EmergencyHikeCard';

export const EmergencyDetailsBoard: React.FC = () => {
  const { hikes, loading, error, stale, updatedAt, reload } = useEmergencyDetails();

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!loading && !error ? (
          <p role="status" className="text-sm text-[#3C4A47]">
            {hikes.length === 0 ? (
              'No hike is missing right now.'
            ) : (
              <>
                <strong className="text-[#B00020]">{hikes.length}</strong> {hikes.length === 1 ? 'hike is' : 'hikes are'} missing.
              </>
            )}
          </p>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={reload}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#EFEADF] bg-white text-sm font-medium text-[#3C4A47] hover:bg-[#EFE4D2] cursor-pointer disabled:opacity-60 disabled:cursor-wait disabled:hover:bg-white"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {loading ? (
        <p role="status" className="text-[#7C8885]">
          Loading the emergency details...
        </p>
      ) : error ? (
        <div role="alert" className="p-4 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-700 space-y-2">
          <p>{error}</p>
          <button type="button" onClick={reload} className="font-semibold underline cursor-pointer">
            Try again
          </button>
        </div>
      ) : hikes.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#EFEADF] p-8 text-center text-[#5A6865] space-y-2">
          <Siren className="w-6 h-6 mx-auto text-[#7C8885]" />
          <p>No hiker is missing: nobody is 2 hours or more past their expected return.</p>
          <p className="text-xs text-[#7C8885]">A hike leaves this list as soon as its hiker confirms the return.</p>
        </div>
      ) : (
        <ul className="space-y-5">
          {hikes.map((hike) => (
            <EmergencyHikeCard key={hike.id} hike={hike} />
          ))}
        </ul>
      )}

      {!loading && !error && (
        <p className="text-xs text-[#7C8885]" role="status">
          {stale
            ? 'The list could not be refreshed and may be out of date.'
            : updatedAt
              ? `Updated at ${updatedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}. The page refreshes by itself. Times are the hut's time.`
              : ''}
        </p>
      )}
    </div>
  );
};