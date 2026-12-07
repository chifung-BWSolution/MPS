import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: '../public/framer-plugin',
    emptyOutDir: true,
    target: 'es2022',
  },
});
