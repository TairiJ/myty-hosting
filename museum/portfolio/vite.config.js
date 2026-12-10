import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: '../public/portfolio',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: { host: '0.0.0.0', port: 5173 },
});
