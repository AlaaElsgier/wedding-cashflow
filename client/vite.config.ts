import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

// The app is served from manassat.co/weddingCashflow/
export default defineConfig({
  base: '/weddingCashflow/',
  plugins: [react(), {
    // give every build its own service-worker cache name so old files are removed on update
    name: 'sw-build-id',
    closeBundle() {
      const f = 'dist/sw.js';
      if (existsSync(f)) writeFileSync(f, readFileSync(f, 'utf8').replace('__BUILD__', Date.now().toString(36)));
    },
  }],
  build: { outDir: 'dist', sourcemap: false },
});
