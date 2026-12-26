import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Writes a compressed copy next to every asset, see server/client-files.js.
const compressAssets = {
  name: 'compress-assets',
  apply: 'build',
  writeBundle({ dir }) {
    const assets = join(dir, 'assets');
    for (const name of readdirSync(assets)) {
      const path = join(assets, name);
      writeFileSync(`${path}.br`, brotliCompressSync(readFileSync(path)));
    }
  },
};

// In development Vite serves the client and forwards API and WebSocket calls
// to Express. In production Express serves everything itself.
export default defineConfig({
  plugins: [react(), compressAssets],
  // Puts the 7 KB font inside the stylesheet, so the score never changes shape.
  build: { assetsInlineLimit: 8_000 },
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
