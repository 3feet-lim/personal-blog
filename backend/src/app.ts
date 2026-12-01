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

export function createApp(deps: Deps) {
  const app = new Hono<AppEnv>();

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
