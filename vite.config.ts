import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

/** Сервис-воркер с полным списком файлов сборки: игра открывается без сети с первого визита */
function serviceWorker(): Plugin {
  return {
    name: 'lamcash-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const files = ['./', './index.html', ...Object.keys(bundle).filter((f) => f !== 'index.html').map((f) => './' + f), './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon.svg'];
      const version = createHash('sha1').update(files.join('|')).digest('hex').slice(0, 10);
      const src = readFileSync('pwa/sw.template.js', 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify(files));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), serviceWorker()],
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 },
  test: { globals: true, environment: 'node' },
} as any);
