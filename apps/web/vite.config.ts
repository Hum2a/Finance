import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

/**
 * Emits the service worker as an unhashed classic script at /sw.js and stamps
 * its cache version from the build's output names, so each deploy gets a new
 * cache and old ones are cleaned up on activate.
 */
function serviceWorker(): Plugin {
  return {
    name: 'finance-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const worker = bundle['sw.js'];
      if (!worker || worker.type !== 'chunk') return;
      if (/^s*(import|export)s/m.test(worker.code)) this.error('sw.js must not import or export at runtime.');
      const names = Object.keys(bundle).filter((name) => name !== 'sw.js').sort().join('|');
      const version = createHash('sha256').update(names).digest('hex').slice(0, 12);
      worker.code = worker.code.replaceAll('__FINANCE_SW_VERSION__', version);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@finance/shared': fileURLToPath(
        new URL('../../packages/shared/src/index.ts', import.meta.url)
      ),
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        sw: fileURLToPath(new URL('./src/sw/worker.ts', import.meta.url)),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js'),
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (
            /node_modules[\\/](motion|motion-dom|motion-utils|framer-motion)[\\/]/.test(
              id
            )
          )
            return 'motion';
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id))
            return 'react';
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: Number(process.env.FINANCE_E2E_WEB_PORT ?? 5173),
    strictPort: true,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.FINANCE_E2E_API_PORT ?? 8787}`,
        changeOrigin: true,
      },
    },
  },
});
