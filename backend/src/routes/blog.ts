import { Hono } from "hono";
import { ApiError } from "../errors.ts";
import type { AppEnv, Deps } from "../types.ts";
import { loadSiteSettings } from "./settings.ts";

export interface PostRow {
  id: number;
  slug: string;
  title: string;
  summary: string;
  content: string;
  status: string;
  tags: string[] | null;
  read_time: number;
  author_id: number | null;
  published_at: Date | null;
  board: string | null;
  series_slug: string | null;
  series_title: string | null;
}

export const POST_SELECT = `
  SELECT p.id, p.slug, p.title, p.summary, p.content, p.status, p.tags, p.read_time,
         p.board, p.author_id, p.published_at, s.slug AS series_slug, s.title AS series_title
    FROM blog_posts p LEFT JOIN series s ON s.id = p.series_id`;

export function serializePost(item: PostRow) {
  return {
    slug: item.slug,
    title: item.title,
    summary: item.summary,
    content: item.content,
    published_at: item.published_at?.toISOString() ?? null,
    tags: item.tags ?? [],
    read_time: item.read_time,
    board: item.board,
    series: item.series_slug ? { slug: item.series_slug, title: item.series_title } : null,
  };
}

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const clampInt = (raw: string | undefined, fallback: number, min: number, max: number) => {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ApiError(422, "Invalid pagination parameter.");
  }
  return value;
};

export function blogRoutes({ config, db }: Deps) {
  return new Hono<AppEnv>()
    .get("/api/blog/boards", async (c) => {
      const { rows } = await db.query("SELECT name AS key, COALESCE(title, name) AS name, parent_key AS parent FROM boards ORDER BY COALESCE(title, name), name");
      return c.json({ items: rows });
    })
    .get("/api/blog/posts", async (c) => {
      const limit = clampInt(c.req.query("limit"), 20, 1, 100);
      const offset = clampInt(c.req.query("offset"), 0, 0, Number.MAX_SAFE_INTEGER);
      const board = c.req.query("board");
      const filter = board === undefined ? "" : board === "" ? " AND p.board IS NULL" : " AND p.board = $1";
      const params = board ? [board] : [];
      const where = `WHERE p.status = 'published'${filter}`;
      const total = await db.query<{ total: number }>(`SELECT count(*) AS total FROM blog_posts p ${where}`, params);
      const { rows } = await db.query<PostRow>(
        `${POST_SELECT} ${where} ORDER BY p.id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset],
      );
      return c.json({ items: rows.map(serializePost), total: total.rows[0].total, limit, offset });
    })
    .get("/api/blog/posts/:slug", async (c) => {
      const { rows } = await db.query<PostRow>(`${POST_SELECT} WHERE p.slug = $1 AND p.status = 'published'`, [
        c.req.param("slug"),
      ]);
      if (!rows[0]) throw new ApiError(404, "Post not found.");
      return c.json(serializePost(rows[0]));
    })
    .get("/api/blog/series", async (c) => {
      const { rows } = await db.query<{ slug: string; title: string; description: string; post_count: number }>(
        `SELECT s.slug, s.title, s.description,
                (SELECT count(*) FROM blog_posts p WHERE p.series_id = s.id AND p.status = 'published') AS post_count
           FROM series s ORDER BY s.sort_order ASC, s.id ASC`,
      );
      return c.json({ items: rows });
    })
    .get("/api/blog/tags", async (c) => {
      const { rows } = await db.query<{ tags: string[] | null }>(
        "SELECT tags FROM blog_posts WHERE status = 'published'",
      );
      const counts = new Map<string, number>();
      for (const row of rows) for (const tag of row.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
      const items = [...counts]
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
      return c.json({ items });
    })
    .get("/api/blog/rss.xml", async (c) => {
      const settings = await loadSiteSettings(db);
      const siteName = settings?.site_name ?? config.siteName;
      const { rows } = await db.query<PostRow>(
        `${POST_SELECT} WHERE p.status = 'published' ORDER BY p.id DESC LIMIT 50`,
      );
      const entries = rows.map((item) => {
        const link = `${config.frontendUrl}/blog/post/?slug=${item.slug}`;
        const pubDate = item.published_at?.toUTCString() ?? "";
        return (
          `<item><title>${escapeXml(item.title)}</title><link>${escapeXml(link)}</link>` +
          `<guid>${escapeXml(link)}</guid><description>${escapeXml(item.summary)}</description>` +
          `<pubDate>${pubDate}</pubDate></item>`
        );
      });
      const body =
        `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>` +
        `<title>${escapeXml(siteName)}</title><link>${escapeXml(config.frontendUrl)}</link>` +
        `<description>Tech blog RSS feed</description>${entries.join("")}</channel></rss>`;
      return c.body(body, 200, { "Content-Type": "application/rss+xml" });
    });
}
