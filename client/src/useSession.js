// Who is logged in. The session is { token, user }, or null.
import { useCallback, useEffect, useState } from 'react';
import { callApi } from './api.js';

const STORAGE_KEY = 'krikbuzz-session';

// Storage can be blocked or full, for example in a private window. Then the
// login simply lasts until the page is closed.
function readSaved() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function save(session) {
  try {
    if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do: see above.
  }
}

export function useSession() {
  const [session, setSession] = useState(readSaved);
  const [notice, setNotice] = useState(null); // why we logged someone out

  const change = useCallback((next, reason = null) => {
    save(next);
    setSession(next);
    setNotice(reason);
  }, []);

  // For requests that need a login. A 401 means the token no longer works.
  const token = session?.token;
  const callAsUser = useCallback(async (path, options) => {
    try {
      return await callApi(path, { ...options, token });
    } catch (err) {
      if (err.status === 401) change(null, 'Your login has expired. Please log in again.');
      throw err;
    }
  }, [token, change]);

  // A saved login may have expired since the last visit.
  useEffect(() => {
    if (token) callAsUser('/api/auth/me').catch(() => {});
  }, [token, callAsUser]);

  return {
    user: session?.user ?? null,
    notice,
    callAsUser,
    signUp: async (form) => change(await callApi('/api/auth/signup', { body: form })),
    logIn: async (form) => change(await callApi('/api/auth/login', { body: form })),
    logOut: () => change(null),
  };
}
