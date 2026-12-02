import mysql from 'mysql2/promise';
import { config } from './config.js';

export function createPool(overrides = {}) {
  return mysql.createPool({
    ...config.db,
    ...overrides,
    charset: 'utf8mb4',
    timezone: 'Z',
    dateStrings: false,
    waitForConnections: true,
    connectionLimit: 8,
  });
}
