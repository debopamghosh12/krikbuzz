// The shared connection pool for the API. The simulator has its own connection.
import pg from 'pg';

export function createPool(databaseUrl) {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 4, // plus the simulator's one: 5 in total on a very small database
    connectionTimeoutMillis: 5_000,
    query_timeout: 10_000,
    // If this server vanishes in the middle of a prediction, Postgres must soon
    // free the match row, or another server could not store balls.
    idle_in_transaction_session_timeout: 5_000,
  });
  // An idle connection can drop at any time. Without a listener that would
  // crash the process; the pool simply opens a new one when needed.
  pool.on('error', (err) => console.error('Database pool error:', err.message));
  return pool;
}
