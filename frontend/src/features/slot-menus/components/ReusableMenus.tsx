import React, { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { fetchReusableMenus } from '../api/slotMenusApi';
import { menuMatchesSearch } from '../utils/menuSearch';
import { MenuText } from './MenuText';

interface ReusableMenusProps {
  onPick: (menu: string) => void;
}

// The server gives at most this many menus: the most recent ones, each once.
const MAX_MENUS = 100;

// The menus written for other slots. Choosing one only copies its text into the editor:
// the slot it came from is never changed. The employee can search them by any word of the menu.
export const ReusableMenus: React.FC<ReusableMenusProps> = ({ onPick }) => {
  const [menus, setMenus] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchReusableMenus(MAX_MENUS)
      .then((data) => {
        if (!cancelled) setMenus(data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const shown = useMemo(() => (menus ?? []).filter((menu) => menuMatchesSearch(menu, search)), [menus, search]);

  if (failed) {
    return (
      <p role="alert" className="text-sm text-red-700">
        Could not load the previous menus.
      </p>
    );
  }
  if (menus === null) return <p className="text-sm text-[#7C8885]">Loading the previous menus...</p>;
  if (menus.length === 0) return <p className="text-sm text-[#5A6865]">There is no previous menu yet.</p>;

  const searching = search.trim() !== '';

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#7C8885]" />
        <input
          type="search"
          aria-label="Search the previous menus"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search a menu, e.g. polenta"
          autoComplete="off"
          className="w-full rounded-xl border border-[#D4CDBA] bg-white pl-9 pr-9 py-2 text-sm text-[#1C2826] placeholder:text-[#9AA5A2] focus:outline-none focus:ring-2 focus:ring-[#234E39]/30 focus:border-[#234E39] [&::-webkit-search-cancel-button]:hidden"
        />
        {search !== '' && (
          <button
            type="button"
            aria-label="Clear the search"
            onClick={() => setSearch('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#5A6865] hover:bg-[#FAF6EE] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <p role="status" className="text-xs text-[#7C8885]">
        {searching
          ? shown.length === 0
            ? 'No menu matches your search.'
            : `${shown.length} of ${menus.length} menus`
          : menus.length >= MAX_MENUS
            ? `The ${MAX_MENUS} most recent menus. Search to narrow them down.`
            : `${menus.length} menus`}
      </p>

      {shown.length > 0 && (
        <ul aria-label="Previous menus" className="space-y-2 max-h-96 overflow-y-auto pr-1">
          {shown.map((menu) => (
            <li key={menu} className="flex items-start gap-3 rounded-xl border border-[#EFEADF] bg-white p-3">
              <div className="flex-1 min-w-0">
                <MenuText text={menu} />
              </div>
              <button
                type="button"
                onClick={() => onPick(menu)}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-[#234E39] text-white text-xs font-medium hover:bg-[#1C3E2E] cursor-pointer"
              >
                Use this menu
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};