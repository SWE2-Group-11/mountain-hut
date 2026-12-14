import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** The database file of the backend under test (see playwright.config.ts), reset at every start. */
export const BACKEND_DB = path.join(tmpdir(), 'mountain-hut-e2e.sqlite');

/**
 * Runs an INSERT on the backend's database and returns the id of the new row. Only for the data that no
 * endpoint can create (e.g. a hike already overdue): everything else goes through the API.
 */
export const insertIntoBackendDb = (sql: string, ...params: (string | number | null)[]): number => {
  // The backend may be writing at the same moment (its checks run in the background)
  const db = new DatabaseSync(BACKEND_DB, { timeout: 5_000 });
  try {
    return Number(db.prepare(sql).run(...params).lastInsertRowid);
  } finally {
    db.close();
  }
};
