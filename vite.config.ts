import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, Plugin } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Watches schemas/v1/*.json during Vite dev mode and regenerates TypeScript
 * types and bundled schemas automatically on edits.
 */
function boppSchemaWatchPlugin(): Plugin {
  return {
    name: 'bopp-schema-watch',
    handleHotUpdate({ file }) {
      if (file.includes('/schemas/v1/')) {
        try {
          console.log(`[Vite Watch] Schema updated: ${file}. Regenerating types...`);
          execFileSync(process.execPath, [path.resolve(__dirname, 'scripts/generate_types.mjs')], {
            stdio: 'inherit',
          });
        } catch (err) {
          console.error('[Vite Watch] Error regenerating BOPP schema types:', err);
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [boppSchemaWatchPlugin(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
