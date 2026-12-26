// Moves between pages with the browser's History API, without loading the site
// again. Links are real links, so opening them in a new tab works too.
import { useEffect, useRef, useSyncExternalStore } from 'react';

const listeners = new Set();
let hasMoved = false; // not on the page where the visit started

function tellAll() {
  hasMoved = true;
  for (const listener of listeners) listener();
}
window.addEventListener('popstate', tellAll); // back and forward

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const usePath = () => useSyncExternalStore(subscribe, () => window.location.pathname);

function go(path) {
  if (path !== window.location.pathname) {
    window.history.pushState(null, '', path);
    tellAll();
  }
  window.scrollTo(0, 0);
}

export function Link({ to, children, ...rest }) {
  function onClick(event) {
    const isPlain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    if (!isPlain) return; // the browser opens a new tab or window
    event.preventDefault();
    go(to);
  }
  return <a href={to} onClick={onClick} {...rest}>{children}</a>;
}

// Every page calls this once. Returns the ref for its heading, which needs
// tabIndex -1. After a move the focus goes there, so that screen readers read the
// name of the new page, and Tab continues from its top.
export function usePage(title) {
  const heading = useRef(null);
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => {
    if (hasMoved) heading.current.focus({ preventScroll: true });
  }, []);
  return heading;
}
