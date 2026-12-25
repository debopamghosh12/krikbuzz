// Checks what people type when they sign up or log in.
// Both functions return { value } or { error: 'a message to show' }.

const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores everything after this
const EMAIL = /^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u; // something@something.something

export function checkSignup(body) {
  const { email, password, name } = body ?? {}; // anything else, such as a role, is ignored
  const address = cleanEmail(email);
  if (address === null || address.length > 254 || !EMAIL.test(address)) {
    return { error: 'Enter a valid email address' };
  }
  const cleanName = typeof name === 'string' ? name.trim() : '';
  if (cleanName === '' || [...cleanName].length > 40 || /\p{Cc}/u.test(cleanName)) {
    return { error: 'Name must be 1 to 40 characters' };
  }
  if (typeof password !== 'string' || [...password].length < MIN_PASSWORD_LENGTH) {
    return { error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters` };
  }
  if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES) {
    return { error: `Password must be at most ${MAX_PASSWORD_BYTES} bytes` };
  }
  return { value: { email: address, password, name: cleanName } };
}

export function checkLogin(body) {
  const { email, password } = body ?? {};
  const address = cleanEmail(email);
  if (!address || typeof password !== 'string' || password === '') {
    return { error: 'Email and password are required' };
  }
  // No account can have such an email or password, and bcrypt would only look
  // at the first 72 bytes, so do not let these reach the comparison.
  const possible = EMAIL.test(address) && Buffer.byteLength(password) <= MAX_PASSWORD_BYTES;
  return { value: { email: address, password, possible } };
}

function cleanEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : null;
}
