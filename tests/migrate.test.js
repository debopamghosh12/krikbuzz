import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../server/db/migrate.js';
import { createTestDatabase } from './helpers/db.js';

describe('runMigrations', () => {
  let db;
  let dir;

  beforeEach(async () => {
    db = await createTestDatabase();
    dir = await mkdtemp(path.join(os.tmpdir(), 'krikbuzz-migrations-'));
  });
  afterEach(async () => {
    await db?.drop();
    if (dir) await rm(dir, { recursive: true });
  });

  const addFile = (name, sql) => writeFile(path.join(dir, name), sql);

  async function query(sql) {
    const client = new pg.Client({ connectionString: db.url });
    await client.connect();
    try {
      return (await client.query(sql)).rows;
    } finally {
      await client.end();
    }
  }

  it('applies files in name order, and only once', async () => {
    await addFile('002_insert.sql', 'INSERT INTO teams VALUES (1);');
    await addFile('001_create.sql', 'CREATE TABLE teams (id INT);');

    expect(await runMigrations(db.url, dir)).toEqual(['001_create.sql', '002_insert.sql']);
    expect(await runMigrations(db.url, dir)).toEqual([]);
    expect(await query('SELECT id FROM teams')).toEqual([{ id: 1 }]);
  });

  it('rolls back a failed file completely and can be retried', async () => {
    await addFile('001_create.sql', 'CREATE TABLE teams (id INT); SELECT broken;');
    await expect(runMigrations(db.url, dir)).rejects.toThrow('Migration 001_create.sql failed');

    await addFile('001_create.sql', 'CREATE TABLE teams (id INT);');
    expect(await runMigrations(db.url, dir)).toEqual(['001_create.sql']);
  });

  it('is safe when two servers start at the same time', async () => {
    await addFile('001_create.sql', 'CREATE TABLE teams (id INT);');
    const results = await Promise.all([runMigrations(db.url, dir), runMigrations(db.url, dir)]);
    expect(results.flat()).toEqual(['001_create.sql']);
  });
});
