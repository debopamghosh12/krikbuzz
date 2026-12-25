// All SQL for chat messages.

const MESSAGES_KEPT = 500; // per match

export async function saveMessage(db, { matchId, user, text }) {
  const { rows } = await db.query(
    `INSERT INTO chat_messages (match_id, user_id, text) VALUES ($1, $2, $3)
     RETURNING id, created_at`,
    [matchId, user.id, text],
  );
  const [{ id, created_at }] = rows;
  return { id, user_id: user.id, name: user.name, text, created_at };
}

export async function deleteOldMessages(db, matchId) {
  await db.query(
    `DELETE FROM chat_messages WHERE match_id = $1 AND id <= (
       SELECT id FROM chat_messages WHERE match_id = $1 ORDER BY id DESC OFFSET $2 LIMIT 1)`,
    [matchId, MESSAGES_KEPT],
  );
}

// The newest `limit` messages, oldest first.
export async function getMessages(db, matchId, limit) {
  const { rows } = await db.query(
    `SELECT c.id, c.user_id, u.name, c.text, c.created_at
     FROM chat_messages c JOIN users u ON u.id = c.user_id
     WHERE c.match_id = $1 ORDER BY c.id DESC LIMIT $2`,
    [matchId, limit],
  );
  return rows.reverse();
}
