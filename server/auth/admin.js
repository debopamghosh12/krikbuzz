// Creates or updates the admin account from the environment at startup.
import { findLogin, saveAdmin } from '../db/users.js';
import { checkSignup } from './input.js';
import { hashPassword, isRightPassword } from './passwords.js';

export async function setUpAdmin(pool, { adminEmail, adminPassword }) {
  if (!adminEmail || !adminPassword) {
    console.log('ADMIN_EMAIL or ADMIN_PASSWORD is not set: no admin account was set up');
    return;
  }
  const { value, error } = checkSignup({ email: adminEmail, password: adminPassword, name: 'Admin' });
  if (error) throw new Error(`ADMIN_EMAIL or ADMIN_PASSWORD is not usable: ${error}`);

  const login = await findLogin(pool, value.email);
  const samePassword = login && (await isRightPassword(value.password, login.password_hash));
  if (samePassword && login.user.role === 'admin') return;

  const passwordHash = samePassword ? login.password_hash : await hashPassword(value.password);
  await saveAdmin(pool, { email: value.email, name: value.name, passwordHash });
  console.log(login ? 'Admin account updated' : 'Admin account created');
}
