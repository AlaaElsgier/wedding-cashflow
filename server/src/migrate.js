import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { config } from './config.js';

export async function migrate(conn) {
  // Phase-2 prototype had a per-year `plans` table; the product uses one plan per user. It held no real data.
  const [old] = await conn.query("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'plans' AND column_name = 'year'");
  if (old.length) await conn.query('DROP TABLE plans');
  const sql = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
  for (const stmt of sql.split(/;\s*\n/).map((s) => s.replace(/^--.*$/gm, '').trim()).filter(Boolean)) {
    await conn.query(stmt);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const conn = await mysql.createConnection({ ...config.db, charset: 'utf8mb4' });
  await migrate(conn);
  await conn.end();
  console.log('migrated');
}
