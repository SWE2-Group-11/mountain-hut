/** "4 people, you included"; the size is null if the hiker did not give it. */
export const partySizeText = (size: number | null): string => {
  if (size === null) return 'Not given';
  return size === 1 ? 'Just you' : `${size} people, you included`;
};