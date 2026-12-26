import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

// Два входа: главное окно (index.html) и Dynamic Island (island.html)
export default defineConfig({
  plugins: [react()],
  // Tauri подгружает ассеты с относительного пути в прод-сборке
  base: './', // относительные ассеты: Tauri, Electron и костыльный Hopify.exe грузят всё с диска
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        island: resolve(__dirname, 'island.html'),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    host: '0.0.0.0',
    allowedHosts: true,
    // dev-прокси для музыкального API (обходим CORS в локальной разработке)
    proxy: {
      '/api-music': {
        target: 'https://zade-music-api-dun.vercel.app',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api-music/, ''),
      },
    },
  },
});
