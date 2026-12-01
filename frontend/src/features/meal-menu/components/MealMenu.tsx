import React from 'react';
import { UtensilsCrossed } from 'lucide-react';
import { MenuText } from '../../slot-menus/components/MenuText';

interface MealMenuProps {
  /** The menu of the meal (Markdown), or null when the hut has not set one */
  menu: string | null | undefined;
  /** "Menu at 12:00" */
  title?: string;
  className?: string;
}

// What a meal offers, for the people who choose a time or look at their booking
export const MealMenu: React.FC<MealMenuProps> = ({ menu, title = 'Menu', className = '' }) => {
  const text = menu?.trim() ?? '';
  return (
    <section
      aria-label={title}
      className={`rounded-2xl border border-[#EFEADF] bg-[#FAF6EE] px-4 py-3 ${className}`}
    >
      <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#5A6865] mb-2">
        <UtensilsCrossed className="w-3.5 h-3.5 text-[#234E39]" />
        {title}
      </h3>
      {text ? (
        <MenuText text={text} />
      ) : (
        <p className="text-sm text-[#7C8885]">The hut has not published a menu for this meal yet.</p>
      )}
    </section>
  );
};