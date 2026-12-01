import type { MiddlewareHandler } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import type { Config } from "./config.ts";

const SESSION_MAX_AGE_SECONDS = 14 * 24 * 60 * 60;

export interface SessionData {
  user_email?: string;
  auth_provider?: string;
  google_oauth_state?: string;
}

export class Session {
  private data: SessionData;
  dirty = false;

  constructor(data: SessionData) {
    this.data = data;
  }

  get<K extends keyof SessionData>(key: K): SessionData[K] {
    return this.data[key];
  }

  set<K extends keyof SessionData>(key: K, value: NonNullable<SessionData[K]>): void {
    this.data[key] = value;
    this.dirty = true;
  }

  delete(key: keyof SessionData): void {
    delete this.data[key];
    this.dirty = true;
  }

  clear(): void {
    this.data = {};
    this.dirty = true;
  }

  serialize(): string | null {
    return Object.keys(this.data).length === 0 ? null : Buffer.from(JSON.stringify(this.data)).toString("base64url");
  }

  static parse(raw: string | false | undefined): Session {
    if (!raw) return new Session({});
    try {
      const parsed: unknown = JSON.parse(Buffer.from(raw, "base64url").toString());
      return new Session(parsed && typeof parsed === "object" ? (parsed as SessionData) : {});
    } catch {
      return new Session({});
    }
  }
}

export function sessionMiddleware(config: Config): MiddlewareHandler<{ Variables: { session: Session } }> {
  return async (c, next) => {
    const raw = await getSignedCookie(c, config.sessionSecret, config.sessionCookieName);
    const session = Session.parse(raw);
    c.set("session", session);
    await next();
    if (!session.dirty) return;

    const value = session.serialize();
    const options = { path: "/", httpOnly: true, sameSite: "Lax", secure: config.sessionHttpsOnly } as const;
    if (value === null) {
      deleteCookie(c, config.sessionCookieName, options);
    } else {
      await setSignedCookie(c, config.sessionCookieName, value, config.sessionSecret, {
        ...options,
        maxAge: SESSION_MAX_AGE_SECONDS,
      });
    }
  };
}
