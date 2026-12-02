import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * The preview panel of this workspace proxies the dev server through a
 * dedicated hostname. Vite 5.4 rejects unknown Host headers, so the exact
 * preview host is allowed here — never a wildcard.
 */
const PREVIEW_HOSTS = [
  '91o3sqrqbv-3000.agent37.app',
  'pv-ecafd0f00ac3-agent37-76c1ed17-a515-4127-997f-26d1daa995da.freebuff.site',
  'sk9zr94rry-3000.agent37.app',
  'pv-ecafd0f00ac3-agent37-f3c6c941-f050-4450-a118-fa650b4dcc2d.freebuff.site',
  '7tb8uye3d0-3000.agent37.app',
  'localhost',
  '127.0.0.1',
];

/** GitHub Pages serves this project from https://mrxennt.github.io/goy-boy/ */
const PAGES_BASE = '/goy-boy/';

/*
 * Every build gets its own id. It is part of the service worker URL, so a
 * deploy that changes the shell installs a worker with a fresh cache instead
 * of keeping the previous one. Timestamp instead of content hash: the id only
 * has to be unique per build, and a timestamp never needs the build output.
 */
const BUILD_ID = Date.now().toString(36);

export default defineConfig(({ mode }) => ({
  // Production builds (and `npm run preview`) use the Pages sub-path, `npm run dev` stays at `/`.
  base: mode === 'production' ? PAGES_BASE : '/',
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: PREVIEW_HOSTS,
  },
  preview: {
    host: '0.0.0.0',
    port: 3400,
    strictPort: true,
    allowedHosts: PREVIEW_HOSTS,
  },
  build: {
    target: 'es2020',
    cssCodeSplit: true,
    chunkSizeWarningLimit: 1200,
    // `docs/` is published by GitHub Pages straight from the main branch.
    outDir: 'docs',
    emptyOutDir: true,
  },
}));
