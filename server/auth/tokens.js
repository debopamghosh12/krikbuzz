// Signed login tokens (JWT). A token only says who someone is, not their role.
import jwt from 'jsonwebtoken';

const ALGORITHM = 'HS256';

export function createToken(user, secret) {
  return jwt.sign({}, secret, { algorithm: ALGORITHM, expiresIn: '7d', subject: String(user.id) });
}

// Returns the user id, or null if the token is forged, expired or malformed.
// Naming the algorithm matters: otherwise the token itself could choose "none".
export function readToken(token, secret) {
  try {
    const id = Number(jwt.verify(token, secret, { algorithms: [ALGORITHM] }).sub);
    return Number.isInteger(id) ? id : null;
  } catch {
    return null;
  }
}
