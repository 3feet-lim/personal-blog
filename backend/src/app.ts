import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { ApiError } from "./errors.ts";
import { adminRoutes } from "./routes/admin.ts";
import { albumRoutes } from "./routes/albums.ts";
import { assetRoutes } from "./routes/assets.ts";
import { authRoutes } from "./routes/auth.ts";
import { blogRoutes } from "./routes/blog.ts";
import { health } from "./routes/health.ts";
import { settingsRoutes } from "./routes/settings.ts";
import { sessionMiddleware } from "./session.ts";
import type { AppEnv, Deps } from "./types.ts";

export const ORIGIN_VERIFY_HEADER = "x-origin-verify";

function matches(actual: string | undefined, expected: string): boolean {
  const a = Buffer.from(actual ?? "");
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>();

  // The endpoint is public, so only requests that carry the secret CloudFront adds are served.
  const { originVerifySecret } = deps.config;
  if (originVerifySecret) {
    app.use(async (c, next) => {
      if (c.req.path === "/health" || matches(c.req.header(ORIGIN_VERIFY_HEADER), originVerifySecret)) {
        return next();
      }
      return c.json({ detail: "Forbidden" }, 403);
    });
  }

  app.use(
    cors({
      origin: deps.config.corsOrigins,
      credentials: true,
      allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    }),
  );
  app.use(sessionMiddleware(deps.config));

  app.route("/", health);
  app.route("/", authRoutes(deps));
  app.route("/", blogRoutes(deps));
  app.route("/", albumRoutes(deps));
  app.route("/", assetRoutes(deps));
  app.route("/", settingsRoutes(deps));
  app.route("/", adminRoutes(deps));

  app.notFound((c) => c.json({ detail: "Not Found" }, 404));
  app.onError((error, c) => {
    if (error instanceof ApiError) return c.json({ detail: error.message }, error.status);
    console.error(error);
    return c.json({ detail: "Internal Server Error" }, 500);
  });

  return app;
}
