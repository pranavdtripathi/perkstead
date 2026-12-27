import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Separate from vite.config.js so the React Router plugin doesn't load in tests.
// Tests run on in-process Postgres (PGlite). Set TEST_DATABASE_URL to use a real,
// already migrated Postgres database instead. Its tables are emptied by the tests.
const databaseUrl = process.env.TEST_DATABASE_URL;

export default defineConfig({
  resolve: {
    alias: databaseUrl ? [] : [{ find: /^pg$/, replacement: fileURLToPath(new URL("./tests/support/pglite-pg.js", import.meta.url)) }],
  },
  test: {
    include: ["tests/**/*.test.js"],
    environment: "node",
    fileParallelism: !databaseUrl,
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      DATABASE_URL: databaseUrl || "postgresql://pglite/test",
      NODE_ENV: "test",
    },
  },
});
