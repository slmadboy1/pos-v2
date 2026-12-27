import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { defineConfig, Plugin } from 'vite';

function safeFirebaseConfigPlugin(): Plugin {
  return {
    name: 'safe-firebase-config',
    enforce: 'pre',
    load(id) {
      if (id.endsWith('firebase-applet-config.json')) {
        try {
          if (fs.existsSync(id)) {
            const content = fs.readFileSync(id, 'utf8').trim();
            if (content.length > 0) {
              JSON.parse(content);
              return null; // File exists and is valid JSON, let Vite load it normally
            }
          }
        } catch {
          // File is empty or contains malformed JSON in CI/CD environment
        }
        return '{}';
      }
      return null;
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [safeFirebaseConfigPlugin(), react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: [
                '**/data/**',
                '**/firebase-applet-config.json',
                '**/firebase-applet-config.json.*.tmp',
              ],
            },
    },
  };
});
