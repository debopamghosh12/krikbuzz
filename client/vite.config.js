import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Writes a compressed copy next to every script and stylesheet, see
// server/client-files.js. Fonts are compressed already.
const compressAssets = {
  name: 'compress-assets',
  apply: 'build',
  writeBundle({ dir }) {
    const assets = join(dir, 'assets');
    for (const name of readdirSync(assets).filter((file) => /\.(js|css)$/.test(file))) {
      const path = join(assets, name);
      writeFileSync(`${path}.br`, brotliCompressSync(readFileSync(path)));
    }
  },
};

// Loads the font of the score together with the stylesheet, not after it.
const preloadFont = {
  name: 'preload-font',
  transformIndexHtml(html, { bundle = {} }) {
    const font = Object.keys(bundle).find((file) => file.endsWith('.woff2'));
    if (!font) return []; // in development
    const attrs = { rel: 'preload', href: `/${font}`, as: 'font', type: 'font/woff2', crossorigin: true };
    return [{ tag: 'link', attrs, injectTo: 'head' }];
  },
};

// Names the scripts that are only loaded when their page is opened, so that the
// service worker saves them too, see public/sw.js.
const listLazyScripts = {
  name: 'list-lazy-scripts',
  transformIndexHtml(html, { bundle = {} }) {
    const scripts = Object.values(bundle).filter((file) => file.type === 'chunk' && !file.isEntry);
    return scripts
      .filter(({ fileName }) => !html.includes(fileName))
      .map(({ fileName }) => ({ tag: 'meta', attrs: { name: 'saved-script', content: `/${fileName}` }, injectTo: 'head' }));
  },
};

// In development Vite serves the client and forwards API and WebSocket calls
// to Express. In production Express serves everything itself.
export default defineConfig({
  plugins: [react(), compressAssets, preloadFont, listLazyScripts],
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
