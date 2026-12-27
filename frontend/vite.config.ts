import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as { version: string };

export default defineConfig({
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(version) },
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5206,
    proxy: { '/api': { target: 'http://127.0.0.1:3106', changeOrigin: true } },
  },
});
