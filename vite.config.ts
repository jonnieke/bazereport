import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {existsSync} from 'node:fs';
import {defineConfig} from 'vite';

export default defineConfig(({ command }) => {
  const cloud = command === 'build' || process.env.BAZE_CLOUD_DEV === 'true';
  const seedPath = (privateName: string, emptyName: string) => {
    const privatePath = path.resolve(import.meta.dirname, 'src/data', privateName);
    return !cloud && existsSync(privatePath) ? privatePath : path.resolve(import.meta.dirname, 'src/data', emptyName);
  };
  return {
    plugins: [react(), tailwindcss()],
    define: { __BAZE_CLOUD__: JSON.stringify(cloud) },
    resolve: {
      alias: [
        { find: /^(?:.*\/)?emptyWorkspace\.json$/, replacement: seedPath('settlementSeed.json','emptyWorkspace.json') },
        { find: /^(?:.*\/)?emptyMonths\.json$/, replacement: seedPath('workbookHistoryMonths.json','emptyMonths.json') },
        { find: /^(?:.*\/)?emptyHistory\.json$/, replacement: seedPath('workbookHistory.json','emptyHistory.json') },
        { find:'@', replacement:path.resolve(import.meta.dirname, '.') },
      ],
    },
    build: {
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
              return 'vendor-react';
            }
            if (id.includes('node_modules/@supabase/')) {
              return 'vendor-supabase';
            }
            if (id.includes('node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
