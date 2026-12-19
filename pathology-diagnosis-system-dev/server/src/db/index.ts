import Database from 'better-sqlite3';
import path from 'node:path';
import { dataDir, ensureDataDir } from './paths';

ensureDataDir();

export const db = new Database(path.join(dataDir, 'pathology.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
