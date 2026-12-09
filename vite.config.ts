import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import viteTsconfigPaths from 'vite-tsconfig-paths';
import svgrPlugin from 'vite-plugin-svgr';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');

  return {
    define: {
      // Mock process.env for compatibility
      'process.env': {
        NODE_ENV: process.env.NODE_ENV || 'development', // Use Node's process.env as fallback
      },
      global: {},
    },
    resolve: {
      alias: {
        buffer: 'buffer',
        stream: 'stream-browserify',
        util: 'util',
        crypto: 'crypto-browserify',
      },
    },
    plugins: [
      react(),
      viteTsconfigPaths(),
      svgrPlugin(),
      nodePolyfills({
        globals: {
          Buffer: true,
          global: true,
          process: true,
        },
        protocolImports: true,
        include: ['buffer', 'crypto', 'stream', 'util'],
      }),
    ],
    optimizeDeps: {
      include: ['buffer', 'crypto-browserify', 'stream-browserify'],
      esbuildOptions: {
        target: 'esnext',
        define: {
          global: 'globalThis',
        },
        supported: {
          bigint: true,
        },
      },
    },
    // FaithNet Home registers http://localhost:4173/ for local sign-in. There is no wallet backend to proxy.
    server: { host: '127.0.0.1', port: 4173, strictPort: true },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
    build: {
      outDir: 'dist', // Output directory for the build
      chunkSizeWarningLimit: 2000, // in kilobytes
      sourcemap: true,
      rollupOptions: {
        external: ['fs', 'path', 'os'],
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom'],
          },
        },
      },
    },
    base: '/',
  };
});
