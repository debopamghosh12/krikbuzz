// Users for prediction tests, added directly because hashing passwords is slow.
import { createToken } from '../../server/auth/tokens.js';
import { createFan } from '../../server/db/users.js';
import { JWT_SECRET } from './http.js';

export async function addFan(pool, name) {
  const user = await createFan(pool, {
    email: `${name.toLowerCase()}@example.com`, name, passwordHash: 'not used',
  });
  return { ...user, token: createToken(user, JWT_SECRET) };
}
