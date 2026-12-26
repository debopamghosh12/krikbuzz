// Calls our JSON API. Throws an ApiError with the server's message if it fails.

export class ApiError extends Error {
  constructor(status, message, retryAfter = 0) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter; // seconds, with a 429
  }
}

// onSaved(time): called if the server could not be reached and the answer is the
// copy that the service worker saved at that time.
export async function callApi(path, { body, token, onSaved } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Please try again");
  }
  const data = await res.json().catch(() => ({})); // a proxy may answer with HTML
  if (!res.ok) {
    const message = data.error ?? 'Something went wrong. Please try again';
    throw new ApiError(res.status, message, Number(res.headers.get('retry-after')));
  }
  const savedAt = res.headers.get('x-saved-at');
  if (savedAt) onSaved?.(savedAt);
  return data;
}
