import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { recognizePlugin } from './server/plugin';
import { sharePlugin } from './server/sharePlugin';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Load every variable from .env (not only VITE_*); used server-side only.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), recognizePlugin(() => env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY), sharePlugin()],
  };
});
