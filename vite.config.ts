import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { aiProxyPlugin } from './server/aiProxyPlugin';

export default defineConfig({
  plugins: [react(), aiProxyPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5178,
  },
  preview: {
    host: '127.0.0.1',
    port: 5178,
  },
});
