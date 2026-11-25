import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Reads the app's .env.local (one folder up) but only exposes EXPO_PUBLIC_* values,
// so SUPABASE_DB_URL and other private values never reach the browser.
export default defineConfig({
  plugins: [react()],
  envDir: '..',
  envPrefix: 'EXPO_PUBLIC_',
  server: { port: 5174 },
});
