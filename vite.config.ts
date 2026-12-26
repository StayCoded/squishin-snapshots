import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// Relative asset paths, because GitHub Pages serves the app from /squishin-snapshots/.
export default defineConfig({ base: './', plugins: [react()] });
