import React from 'react';
import { Check } from 'lucide-react';
import type { WaitingStatus } from '../../reservation/types/reservation.types';

const STEPS = ['Request received', 'Seats offered', 'Table booked'];

interface WaitingStepsProps {
  /** Where the request is now: waiting for seats, or seats offered and held */
  status: WaitingStatus;
}

// The way of a waiting list request: the hiker sees what happened and what comes next
export const WaitingSteps: React.FC<WaitingStepsProps> = ({ status }) => {
  const current = status === 'waiting' ? 0 : 1;
  return (
    <ol aria-label="Progress of your request" className="flex items-start">
      {STEPS.map((label, index) => {
        const done = index < current;
        const active = index === current;
        return (
          <li key={label} className="flex-1 flex flex-col items-center text-center relative">
            {index > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-3.5 right-1/2 w-full h-0.5 ${index <= current ? 'bg-[#234E39]' : 'bg-[#E4DDCB]'}`}
              />
            )}
            <span
              aria-current={active ? 'step' : undefined}
              className={`relative z-10 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border-2 ${
                done
                  ? 'bg-[#234E39] border-[#234E39] text-white'
                  : active
                    ? 'bg-white border-[#B45309] text-[#B45309] ring-4 ring-[#B45309]/15'
                    : 'bg-white border-[#E4DDCB] text-[#9AA5A2]'
              }`}
            >
              {done ? <Check className="w-4 h-4" /> : index + 1}
            </span>
            <span className={`mt-2 text-[11px] leading-tight ${active ? 'font-bold text-[#1C2826]' : 'text-[#7C8885]'}`}>
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
};