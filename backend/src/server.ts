import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { createDb } from "./db.ts";
import { withSsmSecrets } from "./secrets.ts";
import { createStorage } from "./storage.ts";

async function main() {
  const config = loadConfig(await withSsmSecrets(process.env));
  const db = createDb(config);
  const app = createApp({ config, db, storage: createStorage(config) });

  // Lambda Web Functions hand the listen address over as "host:port".
  const [hostname, lambdaPort] = process.env.AWS_LAMBDA_HTTP_ENDPOINT?.split(":") ?? [];
  const port = lambdaPort ? Number(lambdaPort) : config.port;

  const server = serve({ fetch: app.fetch, port, hostname }, (info) => {
    console.log(`listening on ${info.address}:${info.port}`);
  });

  const shutdown = () => {
    server.close(() => void db.end().finally(() => process.exit(0)));
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
