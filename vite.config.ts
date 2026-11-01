import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { defineConfig, Plugin } from 'vite';

const fallbackFirebaseConfig = {
  projectId: "collective-brace-9lcf1",
  appId: "1:179875612824:web:63c70bc4ea9ae8ad4368ed",
  apiKey: "AIzaSyAdi0qhxArJ0F5SJ12Y_-fUbcB6aDE9SZI",
  authDomain: "collective-brace-9lcf1.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-textileposaccoun-1490c59a-7db4-4f69-aced-689ac66a4f93",
  storageBucket: "collective-brace-9lcf1.firebasestorage.app",
  messagingSenderId: "179875612824",
  measurementId: "",
  oAuthClientId: "179875612824-uislhibduj3nju3e6bjljsell0mgnm7j.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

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
        return JSON.stringify(fallbackFirebaseConfig, null, 2);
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
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
