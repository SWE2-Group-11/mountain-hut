import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addDays, monthLabel, monthWeeks, parseDate, weekLabel } from '../utils/weeks';

interface WeekCalendarProps {
  /** Name of the calendar for screen readers, e.g. "Week to copy" */
  label: string;
  /** Monday of the chosen week */
  selected: string;
  /** First and last week that can be chosen (their Mondays) */
  minWeek: string;
  maxWeek: string;
  /** Today, YYYY-MM-DD, to mark it */
  today: string;
  /** Any day of the month shown first */
  startMonth: string;
  disabled?: boolean;
  onPick: (weekStart: string) => void;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const monthIndex = (d: Date): number => d.getFullYear() * 12 + d.getMonth();

// A month calendar where a click on any day chooses the whole week (Monday to Sunday)
export const WeekCalendar: React.FC<WeekCalendarProps> = ({
  label,
  selected,
  minWeek,
  maxWeek,
  today,
  startMonth,
  disabled = false,
  onPick,
}) => {
  const [view, setView] = useState(() => {
    const first = parseDate(startMonth);
    return { year: first.getFullYear(), month: first.getMonth() };
  });

  const current = monthIndex(new Date(view.year, view.month, 1));
  const canGoBack = current > monthIndex(parseDate(minWeek));
  const canGoForward = current < monthIndex(addDays(parseDate(maxWeek), 6));
  const move = (delta: number) =>
    setView((v) => {
      const d = new Date(v.year, v.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  const monthKey = `${view.year}-${String(view.month + 1).padStart(2, '0')}`;
  const weeks = monthWeeks(view.year, view.month);
  const navClass =
    'p-1.5 rounded-lg border border-[#EFEADF] bg-white text-[#3C4A47] hover:bg-[#EFE4D2] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div
      role="group"
      aria-label={label}
      data-month={monthKey}
      data-min={minWeek}
      data-max={maxWeek}
className="w-full rounded-2xl border border-[#EFEADF] bg-white p-3 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <button type="button" aria-label="Previous month" onClick={() => move(-1)} disabled={disabled || !canGoBack} className={navClass}>
          <ChevronLeft className="w-4 h-4" />
        </button>
        <p aria-live="polite" className="text-sm font-semibold text-[#1C2826]">
          {monthLabel(`${monthKey}-01`)}
        </p>
        <button type="button" aria-label="Next month" onClick={() => move(1)} disabled={disabled || !canGoForward} className={navClass}>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div aria-hidden="true" className="grid grid-cols-7 text-center text-[10px] font-bold uppercase tracking-wider text-[#7C8885]">
        {WEEKDAYS.map((d, i) => (
          <span key={d} className={i === 0 || i === 6 ? 'text-[#234E39]' : ''}>
            {d}
          </span>
        ))}
      </div>

      <ul className="space-y-1">
        {weeks.map((week) => {
          const isSelected = week.start === selected;
          const outOfRange = week.start < minWeek || week.start > maxWeek;
          return (
            <li key={week.start}>
              <button
                type="button"
                data-week={week.start}
                aria-pressed={isSelected}
                aria-label={weekLabel(week.start)}
                disabled={disabled || outOfRange}
                onClick={() => onPick(week.start)}
                className={`group w-full grid grid-cols-7 rounded-full py-0.5 text-center text-sm tabular-nums transition-colors ${
                  isSelected ? 'bg-[#DCEBE2] text-[#1C2826]' : 'text-[#1C2826]'
                } ${outOfRange || disabled ? 'opacity-45 cursor-not-allowed' : `cursor-pointer ${isSelected ? '' : 'hover:bg-[#EAF3EE]'}`}`}
              >
                {week.days.map((d, i) => {
                  // Monday and Sunday are the ends of the week: solid circles when the week is chosen
                  const isEnd = i === 0 || i === 6;
                  return (
                    <span
                      key={d.date}
                      className={`mx-auto w-7 h-7 flex items-center justify-center rounded-full ${
                        isSelected && isEnd
                          ? 'bg-[#234E39] text-white font-bold'
                          : isEnd
                            ? 'font-semibold'
                            : ''
                      } ${!isSelected && !(outOfRange || disabled) && isEnd ? 'group-hover:bg-[#234E39] group-hover:text-white' : ''} ${
                        d.inMonth || isSelected ? '' : 'opacity-40'
                      } ${d.date === today && !(isSelected && isEnd) ? 'ring-1 ring-current font-bold' : ''}`}
                    >
                      {d.day}
                    </span>
                  );
                })}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};