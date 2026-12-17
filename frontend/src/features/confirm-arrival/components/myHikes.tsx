import React from 'react';
import { Link } from 'react-router-dom';
import { useMyHikes } from '../hooks/useMyHikes';
import { HikeItem } from './HikeItem';

export const MyHikes: React.FC = () => {
  const { hikes, loading, error, notice, reload, refreshWithNotice, replaceConfirmed, replaceParty } = useMyHikes();

  return (
    <div className="w-full max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-4xl font-serif font-bold text-[#1C2826] mb-2">My hikes</h1>
        <p className="text-[#5A6865]">
          When you are back, tell the hut so that nobody has to look for you. If you will not go on a planned hike, cancel
          it here.
        </p>
      </div>

      {notice && (
        <p role="status" className="p-4 bg-[#FFF4DB] border border-[#E8D49A] rounded-2xl text-sm text-[#7A5600]">
          {notice}
        </p>
      )}

      {loading ? (
        <p role="status" className="text-[#7C8885]">
          Loading your hikes...
        </p>
      ) : error ? (
        <div role="alert" className="p-4 bg-red-50 border border-red-200 rounded-2xl text-sm text-red-700 space-y-2">
          <p>{error}</p>
          <button type="button" onClick={reload} className="font-semibold underline cursor-pointer">
            Try again
          </button>
        </div>
      ) : hikes.length === 0 ? (
        <div className="bg-white rounded-3xl border border-[#EFEADF] p-8 text-center space-y-3">
          <p className="text-[#5A6865]">You have not registered any hike.</p>
          <Link
            to="/register-hike"
            className="inline-block px-5 py-2.5 bg-[#234E39] text-white rounded-xl font-medium text-sm hover:bg-[#1C3E2E] transition-colors"
          >
            Register a hike
          </Link>
        </div>
      ) : (
        <ul className="space-y-5">
          {hikes.map((hike) => (
            <HikeItem
              key={hike.id}
              hike={hike}
              onConfirmed={replaceConfirmed}
              onPartyChanged={replaceParty}
              onOutdated={refreshWithNotice}
            />
          ))}
        </ul>
      )}
    </div>
  );
};