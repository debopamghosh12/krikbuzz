import { useEffect, useState } from 'react';

const CHECK_EVERY_MS = 10_000;

// Asks /api/health now and then every few seconds.
export function useHealth() {
  const [health, setHealth] = useState('checking');

  useEffect(() => {
    let active = true;

    async function check() {
      let result = 'unreachable';
      try {
        const res = await fetch('/api/health');
        if (res.ok) result = (await res.json()).status;
      } catch {
        // The server is down or the phone is offline: stay "unreachable".
      }
      if (active) setHealth(result);
    }

    check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return health;
}
