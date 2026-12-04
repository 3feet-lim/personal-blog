import { DsqlSigner } from "@aws-sdk/dsql-signer";
import pg from "pg";
import type { Config } from "./config.ts";

const DSQL_PORT = 5432;
const DSQL_DATABASE = "postgres";
const DSQL_TOKEN_TTL_SECONDS = 900;
// DSQL closes every connection after one hour, so recycle well before that.
const DSQL_MAX_LIFETIME_SECONDS = 1800;
const POOL_MAX = 5;

const INT8_OID = 20;
pg.types.setTypeParser(INT8_OID, Number);

export type Queryable = Pick<pg.Pool, "query">;

export interface Db extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  end(): Promise<void>;
}

export function createPool(config: Config): pg.Pool {
  const pool = config.dsqlEndpoint ? dsqlPool(config) : new pg.Pool({ connectionString: config.databaseUrl, max: POOL_MAX });
  pool.on("connect", (client) => {
    client.query(`SET search_path TO ${config.dbSchema}`).catch((error) => console.error("search_path", error));
  });
  return pool;
}

function dsqlPool(config: Config): pg.Pool {
  const signer = new DsqlSigner({
    hostname: config.dsqlEndpoint,
    region: config.dsqlRegion,
    expiresIn: DSQL_TOKEN_TTL_SECONDS,
  });
  const getToken = () =>
    config.dsqlUser === "admin"
      ? signer.getDbConnectAdminAuthToken()
      : signer.getDbConnectAuthToken();

  return new pg.Pool({
    host: config.dsqlEndpoint,
    port: DSQL_PORT,
    database: DSQL_DATABASE,
    user: config.dsqlUser,
    password: getToken,
    ssl: true,
    max: POOL_MAX,
    maxLifetimeSeconds: DSQL_MAX_LIFETIME_SECONDS,
  });
}

export function createDb(config: Config): Db {
  const pool = createPool(config);
  return {
    query: pool.query.bind(pool) as pg.Pool["query"],
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
    end: () => pool.end(),
  };
}
