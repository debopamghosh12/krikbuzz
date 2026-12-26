// The state of the connection in words, for the scoreboards.
export const STATUS_TEXT = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
  error: 'Disconnected',
};

// updatedAt: when the score was new, an ISO time.
export const longStatus = (status, updatedAt) => (status === 'offline' && updatedAt
  ? `Offline, last updated at ${timeText(updatedAt)}` : STATUS_TEXT[status]);

// The time, with the date if it is not today.
export function timeText(iso) {
  const time = new Date(iso);
  const isToday = time.toDateString() === new Date().toDateString();
  return time.toLocaleString([], {
    hour: '2-digit', minute: '2-digit', ...(!isToday && { day: 'numeric', month: 'short' }),
  });
}
