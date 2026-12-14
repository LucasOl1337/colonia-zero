import { defineConfig } from 'vite';

/**
 * Empacota o servidor local do app de PC (desktop/server.ts) num arquivo só para o Node do
 * Electron. Sem plugins: o React e o resto da interface saem do `vite build` normal.
 */
export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'desktop/server.ts',
    outDir: 'dist-desktop',
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      output: {
        format: 'es',
        entryFileNames: 'server.mjs',
      },
    },
  },
});
