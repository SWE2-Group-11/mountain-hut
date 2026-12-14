/** Lowercase, no accents, no Markdown signs, single spaces: "**Crème** brûlée" becomes "creme brulee". */
const normalise = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[*_#>`~[\]()-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** True when every word typed in the search is somewhere in the menu. An empty search matches every menu. */
export const menuMatchesSearch = (menu: string, search: string): boolean => {
  const words = normalise(search).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const text = normalise(menu);
  return words.every((word) => text.includes(word));
};