import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig({
  // Sayt kodi .env dan hech narsa olmaydi. Aks holda .env dagi NODE_ENV=development build'ga ham o'tib,
  // React'ning sekin varianti va demo kirish tugmasi productionga chiqib ketadi.
  envDir: false,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
  },
});
