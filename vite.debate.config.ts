import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'server/debateHost.ts',
    outDir: 'dist-debate',
    target: 'node22',
    rollupOptions: { output: { format: 'es', entryFileNames: 'debateHost.mjs' } },
  },
});
