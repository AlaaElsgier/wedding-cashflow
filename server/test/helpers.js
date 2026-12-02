import mysql from 'mysql2/promise';
import { createApp } from '../src/app.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { config } from '../src/config.js';

const dbCfg = { host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '' };
export const TEST_DB = 'wct_test';

export async function setup(clock, dbName = TEST_DB) {
  const admin = await mysql.createConnection({ ...dbCfg, multipleStatements: false });
  await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await admin.query(`CREATE DATABASE ${dbName} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await admin.end();
  const pool = createPool({ ...dbCfg, database: dbName });
  await migrate(pool);
  const app = createApp({ pool, now: clock || (() => new Date()), cfg: { ...config, production: false, basePath: '/weddingCashflow', staticDir: '/nonexistent' } });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/weddingCashflow/api`;
  return { pool, app, server, base, close: async () => { server.close(); await pool.end(); } };
}

/** Minimal client with its own cookie jar (one per simulated browser). */
export function client(base) {
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.startsWith('wct_sid=;') || /Max-Age=0/.test(sc) ? '' : sc.split(';')[0];
    let json = null;
    try { json = await res.json(); } catch {}
    return { status: res.status, json, headers: res.headers, get cookie() { return cookie; } };
  };
  return { get: (p, h) => call('GET', p, undefined, h), post: (p, b, h) => call('POST', p, b ?? {}, h), put: (p, b) => call('PUT', p, b), patch: (p, b) => call('PATCH', p, b), del: (p, b) => call('DELETE', p, b ?? {}), get jar() { return cookie; }, setJar(c) { cookie = c; } };
}
