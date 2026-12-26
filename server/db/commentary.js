// All SQL for commentary. A line is { seq, text, source }.

// The newest `limit` balls of a run that have no line yet, oldest first.
export async function findBallsWithoutLine(db, { match_id, run_id }, limit) {
  const { rows } = await db.query(
    `SELECT b.seq, b.outcome FROM balls b
     LEFT JOIN commentary c ON c.match_id = b.match_id AND c.seq = b.seq
     WHERE b.match_id = $1 AND c.seq IS NULL
       AND b.seq >= (SELECT start_seq FROM match_runs WHERE match_id = $1 AND run_id = $2)
     ORDER BY b.seq DESC LIMIT $3`,
    [match_id, run_id, limit],
  );
  return rows.reverse();
}

// Returns a Map of hash -> text.
export async function getCachedLines(db, hashes) {
  const { rows } = await db.query(
    'SELECT hash, text FROM commentary_cache WHERE hash = ANY($1)', [hashes]);
  return new Map(rows.map(({ hash, text }) => [hash, text]));
}

// The AI's line for these facts was rejected, or missing from its answer.
export async function countFailures(db, hashes) {
  await db.query(
    `INSERT INTO commentary_failures (hash, attempts) SELECT DISTINCT unnest($1::text[]), 1
     ON CONFLICT (hash) DO UPDATE SET attempts = commentary_failures.attempts + 1`,
    [hashes],
  );
}

// Returns a Set of the hashes that have failed at least `limit` times.
export async function getHopeless(db, hashes, limit) {
  const { rows } = await db.query(
    'SELECT hash FROM commentary_failures WHERE hash = ANY($1) AND attempts >= $2', [hashes, limit]);
  return new Set(rows.map((row) => row.hash));
}

// Returns the lines that are new. During a deploy another server may be faster.
export async function saveLines(db, matchId, lines) {
  const { rows } = await db.query(
    `INSERT INTO commentary (match_id, seq, text, source)
     SELECT $1, * FROM unnest($2::int[], $3::text[], $4::text[])
     ON CONFLICT DO NOTHING RETURNING seq, text, source`,
    [matchId, lines.map((l) => l.seq), lines.map((l) => l.text), lines.map((l) => l.source)],
  );
  return bySeq(rows);
}

// Keeps checked AI lines { hash, text } for later runs.
export async function cacheLines(db, lines) {
  await db.query(
    `INSERT INTO commentary_cache (hash, text) SELECT * FROM unnest($1::text[], $2::text[])
     ON CONFLICT DO NOTHING`,
    [lines.map((l) => l.hash), lines.map((l) => l.text)],
  );
}

// Keeps checked AI lines { seq, hash, text } for later runs, and puts them in
// place of the template lines. Returns the lines that changed.
export async function saveAiLines(db, matchId, lines) {
  await cacheLines(db, lines);
  const { rows } = await db.query(
    `UPDATE commentary c SET text = new.text, source = 'ai'
     FROM unnest($2::int[], $3::text[]) AS new (seq, text)
     WHERE c.match_id = $1 AND c.seq = new.seq AND c.source = 'template'
     RETURNING c.seq, c.text, c.source`,
    [matchId, lines.map((l) => l.seq), lines.map((l) => l.text)],
  );
  return bySeq(rows);
}

export async function getLinesSince(db, matchId, since) {
  const { rows } = await db.query(
    'SELECT seq, text, source FROM commentary WHERE match_id = $1 AND seq > $2::bigint ORDER BY seq',
    [matchId, since],
  );
  return rows;
}

const bySeq = (rows) => rows.sort((a, b) => a.seq - b.seq);
