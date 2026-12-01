import type { Config } from "./config.ts";
import type { Db } from "./db.ts";
import type { Session } from "./session.ts";
import type { Storage } from "./storage.ts";

export interface Deps {
  config: Config;
  db: Db;
  storage: Storage;
}

export interface AppEnv {
  Variables: { session: Session };
}

export interface User {
  id: number;
  email: string;
  display_name: string;
  role: string;
  approved: boolean;
  family_access: boolean;
}
