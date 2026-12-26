// Tells the stylesheet about a phone's on-screen keyboard. It covers the bottom
// of the page without making the window smaller, and on an iPhone it also pushes
// the page up. --keyboard and --pushed are those two heights, so that the open
// section can fill exactly the part that can still be seen.
import { useEffect } from 'react';

const KEYBOARD_PX = 120; // anything lower is a toolbar of the browser

export function useKeyboard() {
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return undefined;
    const root = document.documentElement;
    function update() {
      const covered = view.scale === 1 ? window.innerHeight - view.height : 0; // not when zoomed in
      const isOpen = covered > KEYBOARD_PX;
      root.classList.toggle('keyboard', isOpen);
      root.style.setProperty('--keyboard', isOpen ? `${covered - view.offsetTop}px` : '0px');
      root.style.setProperty('--pushed', isOpen ? `${view.offsetTop}px` : '0px');
    }
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
      root.classList.remove('keyboard');
    };
  }, []);
}
