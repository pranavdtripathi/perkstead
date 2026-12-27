// Test-only stand-in for `pg`: a Pool backed by in-process Postgres (PGlite), so
// `pnpm test` needs no database server. vitest.config.js aliases `pg` to this file
// unless TEST_DATABASE_URL is set.
//
// PGlite has a single connection, so checkouts queue behind each other. That keeps
// transactions isolated, but it can't show lock contention: CI also runs the suite
// on a real Postgres server.
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

const require = createRequire(import.meta.url);
const pg = require("pg");
const { prepareValue } = require("pg/lib/utils");

const MIGRATIONS = fileURLToPath(new URL("../../prisma/migrations", import.meta.url));

async function createDatabase() {
  const db = await PGlite.create();
  const folders = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory());
  for (const name of folders.map((d) => d.name).sort()) {
    await db.exec(readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8"));
  }
  return db;
}

// Values travel as text in both directions, exactly as node-postgres sends them.
const passThrough = new Proxy({}, { get: () => (value) => value, has: () => true });

async function run(db, config, values) {
  const query = typeof config === "string" ? { text: config, values } : { ...config, values: config.values ?? values };
  const res = await db.query(query.text, (query.values || []).map((v) => prepareValue(v)), {
    rowMode: "array",
    parsers: passThrough,
    serializers: passThrough,
  });
  const types = query.types || pg.types;
  const parsers = res.fields.map((f) => types.getTypeParser(f.dataTypeID, "text"));
  const rows = res.rows.map((row) => row.map((v, i) => (v === null ? null : parsers[i](v))));
  return {
    fields: res.fields,
    rowCount: res.affectedRows || rows.length,
    rows: query.rowMode === "array" ? rows : rows.map((r) => Object.fromEntries(res.fields.map((f, i) => [f.name, r[i]]))),
  };
}

class PglitePool extends pg.Pool {
  #db = createDatabase();
  #tail = Promise.resolve();

  async connect() {
    let release;
    const previous = this.#tail;
    this.#tail = new Promise((resolve) => (release = resolve));
    await previous;
    const db = await this.#db;
    return { query: (config, values) => run(db, config, values), release: () => release(), on() {}, once() {}, removeListener() {} };
  }

  async query(config, values) {
    const client = await this.connect();
    try {
      return await client.query(config, values);
    } finally {
      client.release();
    }
  }

  async end() {
    await (await this.#db).close();
  }
}

export default { ...pg, Pool: PglitePool };
