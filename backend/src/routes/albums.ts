import { Hono } from "hono";
import { currentUser, requireFamilyAccess } from "../auth.ts";
import { ApiError } from "../errors.ts";
import type { AppEnv, Deps } from "../types.ts";

const assetUrl = (assetId: number | null) => (assetId ? `/api/assets/${assetId}/content` : null);

export function albumRoutes(deps: Deps) {
  const { db } = deps;
  const familyUser = async (c: Parameters<typeof currentUser>[0]) =>
    requireFamilyAccess(await currentUser(c, deps));

  return new Hono<AppEnv>()
    .get("/api/albums", async (c) => {
      await familyUser(c);
      const { rows } = await db.query(
        `SELECT a.id, a.slug, a.title, a.description,
                (SELECT count(*) FROM album_items i WHERE i.album_id = a.id) AS item_count
           FROM albums a ORDER BY a.id DESC`,
      );
      return c.json({ items: rows });
    })
    .get("/api/albums/feed/family", async (c) => {
      await familyUser(c);
      const items = await db.query<{
        id: number;
        album_slug: string;
        album_title: string;
        title: string;
        caption: string;
        asset_id: number | null;
        created_at: Date;
      }>(
        `SELECT i.id, a.slug AS album_slug, a.title AS album_title, i.title, i.caption, i.asset_id, i.created_at
           FROM album_items i JOIN albums a ON a.id = i.album_id
          ORDER BY i.created_at DESC`,
      );
      const years = await db.query<{ year: number }>(
        "SELECT DISTINCT extract(year FROM created_at)::int AS year FROM album_items ORDER BY year DESC",
      );
      const family = await db.query<{ total: number }>(
        "SELECT count(*) AS total FROM users WHERE family_access = true AND approved = true",
      );
      return c.json({
        approved_family_count: family.rows[0].total,
        years: years.rows.map((row) => row.year),
        items: items.rows.map((item) => ({
          ...item,
          asset_url: assetUrl(item.asset_id),
          created_at: item.created_at.toISOString(),
        })),
      });
    })
    .get("/api/albums/:slug", async (c) => {
      await familyUser(c);
      const album = await db.query<{ id: number; slug: string; title: string; description: string }>(
        "SELECT id, slug, title, description FROM albums WHERE slug = $1",
        [c.req.param("slug")],
      );
      if (!album.rows[0]) throw new ApiError(404, "Album not found.");
      const items = await db.query<{ id: number; title: string; caption: string; asset_id: number | null }>(
        "SELECT id, title, caption, asset_id FROM album_items WHERE album_id = $1 ORDER BY sort_order ASC",
        [album.rows[0].id],
      );
      const { slug, title, description } = album.rows[0];
      return c.json({
        slug,
        title,
        description,
        items: items.rows.map((item) => ({ ...item, asset_url: assetUrl(item.asset_id) })),
      });
    });
}
