// Passenger (cPanel Node.js) loads the startup file with require(); the app is
// an ES module, so this tiny CommonJS shim loads it with import() instead.
import('./src/index.js').catch((err) => {
  console.error(err);
  process.exit(1);
});
