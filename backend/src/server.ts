import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { createDb } from "./db.ts";
import { createStorage } from "./storage.ts";

const config = loadConfig();
const db = createDb(config);
const app = createApp({ config, db, storage: createStorage(config) });

const server = serve({ fetch: app.fetch, port: config.port }, ({ port }) => {
  console.log(`listening on ${port}`);
});

const shutdown = () => {
  server.close(() => void db.end().finally(() => process.exit(0)));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
