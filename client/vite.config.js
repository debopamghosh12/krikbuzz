import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development Vite serves the client and forwards API and WebSocket calls
// to Express. In production Express serves everything itself.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
