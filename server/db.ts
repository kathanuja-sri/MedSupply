import { DatabaseSync } from 'node:sqlite';
import path from 'path';

const DB_PATH = process.env.MEDSUPPLY_DB_PATH || path.resolve(process.cwd(), 'medsupply.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    dbInstance = new DatabaseSync(DB_PATH);
    dbInstance.exec('PRAGMA journal_mode = WAL;');
    dbInstance.exec('PRAGMA foreign_keys = ON;');
    initializeSchema(dbInstance);
  }
  return dbInstance;
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS simulation_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      current_sim_day INTEGER NOT NULL DEFAULT 0,
      units_rescued INTEGER NOT NULL DEFAULT 0,
      units_expired_waste INTEGER NOT NULL DEFAULT 0,
      last_updated TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS facilities (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      facility_type TEXT NOT NULL,
      region TEXT NOT NULL,
      map_x REAL NOT NULL,
      map_y REAL NOT NULL,
      cold_chain_certified INTEGER NOT NULL DEFAULT 1,
      transit_days_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medicines (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      generic_name TEXT NOT NULL,
      category TEXT NOT NULL,
      unit TEXT NOT NULL,
      storage_temp TEXT NOT NULL,
      supplier_lead_days INTEGER NOT NULL,
      unit_cost REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_batches (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL,
      medicine_id TEXT NOT NULL,
      lot_code TEXT NOT NULL,
      quantity REAL NOT NULL,
      daily_consumption_rate REAL NOT NULL,
      expires_in_days INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS consumption_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      facility_id TEXT NOT NULL,
      medicine_id TEXT NOT NULL,
      sim_day INTEGER NOT NULL,
      units_consumed REAL NOT NULL,
      units_expired REAL NOT NULL DEFAULT 0,
      logged_at TEXT NOT NULL,
      FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transfer_proposals (
      id TEXT PRIMARY KEY,
      medicine_id TEXT NOT NULL,
      source_facility_id TEXT NOT NULL,
      target_facility_id TEXT NOT NULL,
      batch_id TEXT NOT NULL,
      lot_code TEXT NOT NULL,
      quantity REAL NOT NULL,
      transit_days INTEGER NOT NULL,
      remaining_transit_days INTEGER NOT NULL,
      status TEXT NOT NULL,
      reason TEXT NOT NULL,
      impact_summary TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE,
      FOREIGN KEY (source_facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
      FOREIGN KEY (target_facility_id) REFERENCES facilities(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      facility_id TEXT NOT NULL,
      medicine_id TEXT NOT NULL,
      quantity REAL NOT NULL,
      estimated_arrival_days INTEGER NOT NULL,
      status TEXT NOT NULL,
      total_cost REAL NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (facility_id) REFERENCES facilities(id) ON DELETE CASCADE,
      FOREIGN KEY (medicine_id) REFERENCES medicines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'pharmacist', 'viewer')),
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT,
      user_email TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details TEXT NOT NULL,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rate_limits (
      bucket_key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      reset_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_batches_fac_med ON inventory_batches (facility_id, medicine_id, expires_in_days);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions (token_hash);
    CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits (reset_at);
  `);
}
