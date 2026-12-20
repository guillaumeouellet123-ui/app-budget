import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
export default defineConfig({
  base: '/app-budget/',
  plugins: [preact()],
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version + '-' + new Date().toISOString().slice(0, 10)) },
  build: { outDir: 'docs', emptyOutDir: true, target: 'safari16' },
  test: { environment: 'node' },
} as any);
