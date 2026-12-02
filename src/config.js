import { existsSync } from 'node:fs';
const env = process.env;
// Deployed layout: <app root>/src (this file) and <app root>/public (the built client). In the repo the client builds to ../client/dist.
const deployed = new URL('../public', import.meta.url).pathname;
export const config = {
  production: env.NODE_ENV === 'production',
  port: Number(env.PORT || 3000),
  basePath: (env.BASE_PATH ?? '/weddingCashflow').replace(/\/$/, ''),
  trustProxy: env.TRUST_PROXY ? Number(env.TRUST_PROXY) : 0,
  staticDir: env.STATIC_DIR || (existsSync(deployed) ? deployed : new URL('../../client/dist', import.meta.url).pathname),
  db: {
    host: env.DB_HOST || 'localhost',
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER || 'root',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'wct',
  },
  sessionDays: 30,
  maxFailedLogins: 5,
  lockMinutes: 15,
};
