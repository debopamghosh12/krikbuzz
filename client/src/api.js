// Calls our JSON API. Throws an ApiError with the server's message if it fails.

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function callApi(path, { body, token } = {}) {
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
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Something went wrong. Please try again');
  return data;
}
