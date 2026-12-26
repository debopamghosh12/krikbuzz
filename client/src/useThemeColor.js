import { useEffect } from 'react';
import { lookOf } from './teams.js';

// The browser's own bar takes the colour of the team at the top of the page.
export function useThemeColor(team) {
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]').content = lookOf(team).base;
  }, [team]);
}
