import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 使用相對路徑 './'，確保本機預覽與 GitHub Pages 子路徑（/trackpainter/）皆可正常載入資源
export default defineConfig({
  base: './',
  plugins: [react()],
});
