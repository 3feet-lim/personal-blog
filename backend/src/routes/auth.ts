import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import {
  buildGoogleAuthUrl,
  currentUser,
  exchangeGoogleCode,
  findUserByEmail,
  googleConfigured,
  resolveProviderUser,
} from "../auth.ts";
import { ApiError } from "../errors.ts";
import { devLoginIn, parseBody } from "../schemas.ts";
import type { AppEnv, Deps } from "../types.ts";

export function authRoutes(deps: Deps) {
  const { config, db } = deps;

  return new Hono<AppEnv>()
    .get("/api/auth/providers", (c) => {
      const configured = googleConfigured(config);
      return c.json({
        providers: [
          {
            name: config.defaultAuthProvider,
            status: configured ? "configured" : "scaffolded",
            configured,
            login_url: "/api/auth/login/google",
            redirect_uri: config.googleRedirectUri,
          },
        ],
      });
    })
    .get("/api/auth/login/google", (c) => {
      if (!googleConfigured(config)) throw new ApiError(503, "Google OAuth is not configured.");
      const state = randomBytes(24).toString("base64url");
      c.get("session").set("google_oauth_state", state);
      return c.redirect(buildGoogleAuthUrl(config, state));
    })
    .get("/api/auth/callback/google", async (c) => {
      const session = c.get("session");
      const code = c.req.query("code");
      const state = c.req.query("state");
      if (!code || !state || state !== session.get("google_oauth_state")) {
        throw new ApiError(400, "Invalid OAuth callback.");
      }

      const profile = await exchangeGoogleCode(config, code);
      const user = await resolveProviderUser(deps, profile);

      session.set("user_email", user.email);
      session.set("auth_provider", "google");
      session.delete("google_oauth_state");
      return c.redirect(`${config.frontendUrl}${user.role === "admin" ? "/admin" : "/blog"}`, 302);
    })
    .post("/api/auth/dev-login", async (c) => {
      if (!config.enableDemoAuth) throw new ApiError(404, "Not found.");
      const payload = await parseBody(c, devLoginIn);
      const user = await findUserByEmail(db, payload.email);
      if (!user) throw new ApiError(404, "Unknown demo user.");

      c.get("session").set("user_email", user.email);
      c.get("session").set("auth_provider", "dev");
      return c.json({ ok: true, email: user.email });
    })
    .post("/api/auth/logout", (c) => {
      c.get("session").clear();
      return c.json({ ok: true });
    })
    .get("/api/me", async (c) => {
      const user = await currentUser(c, deps);
      if (!user) {
        return c.json({
          user: { email: "anonymous", name: "Anonymous", role: "anonymous", approved: false, familyAccess: false },
        });
      }
      return c.json({
        user: {
          email: user.email,
          name: user.display_name,
          role: user.role,
          approved: user.approved,
          familyAccess: user.family_access,
        },
      });
    });
}
