// JSON requests to a test server.
export const JWT_SECRET = 'test-secret-test-secret-test-secret-';

export function createApi(baseUrl) {
  return async function api(path, { body, token } = {}) {
    const res = await fetch(baseUrl + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
}
