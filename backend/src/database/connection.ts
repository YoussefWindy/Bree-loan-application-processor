import initSqlJs, { Database } from 'sql.js';
import fs from 'fs';
import path from 'path';
import { config } from '../config';

let db: Database | null = null;

const schemaSQL = fs.readFileSync(
  path.join(__dirname, 'schema.sql'),
  'utf-8'
);

export async function getDb(): Promise<Database> {
  if (db) return db;

  const SQL = await initSqlJs();

  // Load existing database file if it exists
  if (fs.existsSync(config.dbPath)) {
    const fileBuffer = fs.readFileSync(config.dbPath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  // Enable WAL mode equivalent and run schema
  db.run('PRAGMA journal_mode=WAL;');
  db.run('PRAGMA foreign_keys=ON;');
  db.exec(schemaSQL);

  // Migration: add flagged_reason column if missing (for existing databases)
  const cols = db.exec("PRAGMA table_info(applications)");
  if (cols.length > 0) {
    const hasCol = cols[0].values.some((row) => row[1] === 'flagged_reason');
    if (!hasCol) {
      db.run("ALTER TABLE applications ADD COLUMN flagged_reason TEXT");
    }
  }

  // Persist after schema creation
  saveDb();

  return db;
}

export function saveDb(): void {
  if (!db) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(config.dbPath, buffer);
}

export function closeDb(): void {
  if (db) {
    saveDb();
    db.close();
    db = null;
  }
}

// For testing: reset with a fresh in-memory database
export async function resetDb(): Promise<Database> {
  if (db) {
    db.close();
    db = null;
  }

  const SQL = await initSqlJs();
  db = new SQL.Database();
  db.run('PRAGMA foreign_keys=ON;');
  db.exec(schemaSQL);
  return db;
}
