import { useEffect } from 'react';

// Puts the number of missing hikers in the title of the browser tab, "(2) Mountain Hut", so it is seen
// from another tab. The title goes back to what it was when nobody is missing or the staff leave.
export function useMissingInTitle(missing: number): void {
  useEffect(() => {
    if (missing === 0) return;
    const original = document.title;
    document.title = `(${missing}) ${original}`;
    return () => {
      document.title = original;
    };
  }, [missing]);
}