# Wedding Cashflow Tracker — server

Node 18+ / Express / MySQL 5.7+ (mysql2). Serves the built client and the JSON API under BASE_PATH (default /weddingCashflow).

Environment variables (set them in cPanel → Setup Node.js App, never commit them):
- DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
- NODE_ENV=production   (adds the Secure flag to the session cookie; needs HTTPS)
- TRUST_PROXY=1         (so rate limiting sees the real client IP behind Passenger)
- BASE_PATH             (optional, default /weddingCashflow)
- STATIC_DIR            (optional, default ../client/dist)

Commands: `npm install --omit=dev`, `npm run migrate` (idempotent), `npm start`.
Tests (need a MySQL/MariaDB user that can create databases named wct_test*): `DB_USER=... DB_PASSWORD=... npm test`.
