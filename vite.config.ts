/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// Version shown in "About": the one of package.json (also Tauri's).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// Tauri expects a fixed port; TAURI_DEV_HOST is for development over the network.
const host = process.env.TAURI_DEV_HOST;

// Modules the backend engines (`tauri.ts`, `demo.ts`) depend on. They must stay out of the
// common "app" chunk: `lib/backend/index.ts` loads the engines through an `await import`;
// if an engine depended on the chunk waiting for it, both would wait for each other and the
// UI would never start (checked by scripts/check-bundle.mjs).
const ENGINE_DEPENDENCIES =
  /[\\/]src[\\/](lib[\\/](backend[\\/](?!index\.ts)|types\.ts)|i18n[\\/]errors\.ts)/;

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**', '**/target/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    target: 'es2022',
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
    rolldownOptions: {
      output: {
        // Lazy views (`React.lazy`): without grouping, every icon or shared module becomes a
        // small file and start-up loads dozens of them.
        codeSplitting: {
          groups: [
            // Types and constants of the contract, shared by the engines and the views.
            { name: 'contract', test: /[\\/]src[\\/]lib[\\/]types\.ts/, priority: 3 },
            // xterm.js stays with the lazy terminal view, out of the start-up chunks.
            { name: 'vendor', test: /node_modules[\\/](?!@xterm[\\/])/, priority: 2 },
            {
              name: 'app',
              test: (id: string) => /[\\/]src[\\/]/.test(id) && !ENGINE_DEPENDENCIES.test(id),
              minShareCount: 2,
              priority: 1,
            },
          ],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    // Palettes read by lib/themes.test.ts (contrast); other styles are ignored.
    css: { include: /themes\.css/ },
  },
});
