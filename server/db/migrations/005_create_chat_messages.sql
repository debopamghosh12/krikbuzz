CREATE TABLE chat_messages (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- No foreign key on purpose: checking it would lock the match row for every
  -- message, and the next ball needs that row. Matches are never deleted.
  match_id   TEXT NOT NULL,
  user_id    INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  text       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX chat_messages_newest ON chat_messages (match_id, id);
