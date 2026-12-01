import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../config.ts";
import { createPool } from "../db.ts";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../migrations/", import.meta.url));
const LEGACY_BASELINE = "0001_initial.sql";

const config = loadConfig({ ...process.env, S3_BUCKET: process.env.S3_BUCKET ?? "unused" });
const pool = createPool(config);

// DSQL runs one DDL statement per transaction and only knows CREATE INDEX ASYNC,
// so each statement is sent on its own and the index syntax follows the target.
const toStatements = (sql: string) =>
  sql
    .split(/;\s*\n/)
    .map((statement) => statement.trim().replace(/;$/, ""))
    .filter(Boolean)
    .map((statement) => (config.dsqlEndpoint ? statement : statement.replace("INDEX ASYNC", "INDEX")));

try {
  await pool.query(`CREATE SCHEMA IF NOT EXISTS ${config.dbSchema}`);
  await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (name varchar(255) PRIMARY KEY)");

  const applied = new Set((await pool.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
  const legacy = await pool.query("SELECT to_regclass('alembic_version') AS found");
  if (applied.size === 0 && legacy.rows[0].found) {
    await pool.query("INSERT INTO schema_migrations (name) VALUES ($1)", [LEGACY_BASELINE]);
    applied.add(LEGACY_BASELINE);
  }

  const files = (await readdir(MIGRATIONS_DIR)).filter((name) => name.endsWith(".sql")).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    for (const statement of toStatements(await readFile(MIGRATIONS_DIR + file, "utf8"))) {
      await pool.query(statement);
    }
    await pool.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
    console.log(`applied ${file}`);
  }
} finally {
  await pool.end();
}
