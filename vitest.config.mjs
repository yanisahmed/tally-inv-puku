import { fileURLToPath } from 'node:url';

/**
 * Plain JS Vitest config.
 *
 * A `.ts` config forces Vite to bundle the config file through rolldown's
 * native binding, which is unavailable on this platform/Node combination.
 * Keeping the config as `.mjs` avoids the native bundler path entirely.
 */
const vitestConfig = {
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // The `server-only` marker throws outside the react-server condition.
      // Tests import server modules on purpose, so it is aliased to its empty
      // entry here.
      'server-only': fileURLToPath(
        new URL('./node_modules/server-only/empty.js', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/tests/**/*.test.ts'],
    exclude: ['src/tests/e2e/**', 'node_modules/**'],
    setupFiles: ['./src/tests/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/lib/**/*.ts', 'src/server/**/*.ts'],
    },
    testTimeout: 20_000,
  },
};

export default vitestConfig;
