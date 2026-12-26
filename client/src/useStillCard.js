// A new match comes in at the top of a list and pushes the others down. The card
// that somebody is reading must stay where it is on the screen: then the page
// scrolls by as much as the new card takes.
import { useLayoutEffect, useRef } from 'react';

// findCard(): the element that must stay, or undefined. findScroller(): what scrolls.
// Returns a function to call just before the cards change.
export function useStillCard(findCard, findScroller) {
  const still = useRef(null); // { card, top }
  useLayoutEffect(() => {
    if (!still.current) return;
    const { card, top } = still.current;
    still.current = null;
    if (card.isConnected) findScroller().scrollTop += card.getBoundingClientRect().top - top;
  });
  return () => {
    const card = findCard();
    still.current = card ? { card, top: card.getBoundingClientRect().top } : null;
  };
}

export function isOnScreen(element) {
  const { top, bottom } = element.getBoundingClientRect();
  return element.checkVisibility({ visibilityProperty: true }) && top < window.innerHeight && bottom > 0;
}
