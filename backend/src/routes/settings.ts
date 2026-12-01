import { Hono } from "hono";
import type { Queryable } from "../db.ts";
import { ApiError } from "../errors.ts";
import type { AppEnv, Deps } from "../types.ts";

export const SITE_SETTINGS_SINGLETON_ID = 1;

export interface SiteSettings {
  site_name: string;
  site_subtitle: string;
  footer_text: string;
  github_url: string;
  mastodon_url: string;
}

export async function loadSiteSettings(db: Queryable): Promise<SiteSettings | null> {
  const { rows } = await db.query<SiteSettings>(
    "SELECT site_name, site_subtitle, footer_text, github_url, mastodon_url FROM site_settings WHERE id = $1",
    [SITE_SETTINGS_SINGLETON_ID],
  );
  return rows[0] ?? null;
}

export function settingsRoutes({ db }: Deps) {
  return new Hono<AppEnv>().get("/api/settings", async (c) => {
    const settings = await loadSiteSettings(db);
    if (!settings) throw new ApiError(500, "Site settings are not initialized.");
    return c.json(settings);
  });
}
