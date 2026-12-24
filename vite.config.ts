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
  build: {
    // Kichik shrift fayllari CSS ichiga joylanmaydi: ular faqat kerak bo'lganda yuklanadi
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
    // Birinchi ochilishda nima yuklanishini hisoblash uchun (scripts/check-bundle.ts)
    manifest: true,
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
  },
});
