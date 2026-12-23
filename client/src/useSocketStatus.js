import { useEffect, useState } from 'react';

const RETRY_MS = 2_000;

function socketUrl(matchId) {
  // A page on https may only open secure WebSockets.
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${scheme}://${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}`;
}

// Keeps a WebSocket open and reports its status. We say "connected" only once
// the server's hello arrives.
export function useSocketStatus(matchId) {
  const [status, setStatus] = useState('connecting');

  useEffect(() => {
    let active = true;
    let socket;
    let retryTimer;

    function connect() {
      socket = new WebSocket(socketUrl(matchId));
      socket.onmessage = (event) => {
        if (active && JSON.parse(event.data).type === 'hello') setStatus('connected');
      };
      socket.onclose = () => {
        if (!active) return;
        setStatus('reconnecting');
        retryTimer = setTimeout(connect, RETRY_MS);
      };
    }

    connect();
    return () => {
      active = false;
      clearTimeout(retryTimer);
      socket.close();
    };
  }, [matchId]);

  return status;
}
