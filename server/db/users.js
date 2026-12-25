// All SQL for users. password_hash leaves this file only through findLogin.

const PUBLIC_FIELDS = 'id, email, name, role';

export async function findUserById(db, id) {
  const { rows } = await db.query(`SELECT ${PUBLIC_FIELDS} FROM users WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function emailExists(db, email) {
  const { rows } = await db.query('SELECT 1 FROM users WHERE email = $1', [email]);
  return rows.length > 0;
}

// Returns { user, password_hash }, or null.
export async function findLogin(db, email) {
  const { rows } = await db.query(
    `SELECT ${PUBLIC_FIELDS}, password_hash FROM users WHERE email = $1`,
    [email],
  );
  if (rows.length === 0) return null;
  const { password_hash, ...user } = rows[0];
  return { user, password_hash };
}

// Creates a fan. Returns null if the email is already used, also when two
// signups arrive at the same moment: the unique constraint decides.
export async function createFan(db, { email, name, passwordHash }) {
  const { rows } = await db.query(
    `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING RETURNING ${PUBLIC_FIELDS}`,
    [email, name, passwordHash],
  );
  return rows[0] ?? null;
}

// Creates the admin, or turns the existing account with this email into it.
export async function saveAdmin(db, { email, name, passwordHash }) {
  await db.query(
    `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (email) DO UPDATE SET password_hash = $3, role = 'admin'`,
    [email, name, passwordHash],
  );
}
