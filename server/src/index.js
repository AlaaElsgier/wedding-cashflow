import { createApp } from './app.js';
import { createPool } from './db.js';
import { config } from './config.js';

const pool = createPool();
const app = createApp({ pool });

// Under Passenger, `PORT` is injected; listening on it (or "passenger") both work.
app.listen(config.port, () => console.log(`wedding-cashflow listening on ${config.port}${config.basePath}`));

setInterval(() => pool.query('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()').catch(() => {}), 6 * 3600 * 1000).unref();
