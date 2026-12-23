import { createHash, randomUUID } from "node:crypto";
import type { Context } from "hono";
import { Hono } from "hono";
import { currentUser, requireAdmin, requireWriter, USER_COLUMNS } from "../auth.ts";
import type { Queryable } from "../db.ts";
import { ApiError } from "../errors.ts";
import {
  albumCreateIn,
  boardCreateIn,
  blogPostCreateIn,
  blogPostEditIn,
  blogPostStatusIn,
  parseBody,
  seriesCreateIn,
  siteSettingsUpdateIn,
  userCreateIn,
  userUpdateIn,
} from "../schemas.ts";
import type { AppEnv, Deps, User } from "../types.ts";
import { POST_SELECT, serializePost, type PostRow } from "./blog.ts";
import { loadSiteSettings, SITE_SETTINGS_SINGLETON_ID } from "./settings.ts";

const WORDS_PER_MINUTE = 200;

export function slugify(value: string): string {
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  // Titles with no ASCII alphanumeric characters (e.g. Korean-only titles)
  // would all collapse to the same slug, so a short random suffix keeps them unique.
  return normalized || `untitled-${randomUUID().replaceAll("-", "").slice(0, 8)}`;
}

export function estimateReadTime(content: string): number {
  const words = content.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

const publishedAtFor = (status: string, current: Date | null) =>
  status === "published" ? (current ?? new Date()) : null;

const notFound = (what: string) => new ApiError(404, `${what} not found.`);

export function adminRoutes(deps: Deps) {
  const { db, storage } = deps;
  const user = (c: Context<AppEnv>) => currentUser(c, deps);

  async function checkBoard(tx: Queryable, board?: string | null) {
    if (board && !(await tx.query("SELECT 1 FROM boards WHERE name = $1", [board])).rows.length) throw notFound("Board");
  }

  async function findSeriesId(tx: Queryable, slug: string): Promise<number> {
    const { rows } = await tx.query<{ id: number }>("SELECT id FROM series WHERE slug = $1", [slug]);
    if (!rows[0]) throw notFound("Series");
    return rows[0].id;
  }

  async function loadManageablePost(writer: User, postId: number): Promise<PostRow> {
    const { rows } = await db.query<PostRow>(`${POST_SELECT} WHERE p.id = $1`, [postId]);
    if (!rows[0]) throw notFound("Post");
    if (writer.role !== "admin" && rows[0].author_id !== writer.id) {
      throw new ApiError(403, "You can only manage your own posts.");
    }
    return rows[0];
  }

  const postId = (c: Context<AppEnv>) => {
    const id = Number(c.req.param("post_id"));
    if (!Number.isSafeInteger(id)) throw new ApiError(422, "Invalid post id.");
    return id;
  };

  return new Hono<AppEnv>()
    .post("/api/admin/boards", async (c) => {
      requireAdmin(await user(c));
      const { name, parent = null } = await parseBody(c, boardCreateIn);
      if (!parent && ["전체 글", "미분류"].includes(name)) throw new ApiError(422, "기본 게시판 이름입니다.");
      await checkBoard(db, parent);
      const key = parent ? createHash("sha256").update(JSON.stringify([parent, name])).digest("hex") : name;
      const result = await db.query("INSERT INTO boards (name, title, parent_key) VALUES ($1, $2, $3) ON CONFLICT (name) DO NOTHING RETURNING name", [key, name, parent]);
      if (!result.rows.length) throw new ApiError(409, "이미 있는 게시판입니다.");
      return c.json({ key, name, parent }, 201);
    })
    .get("/api/admin/users", async (c) => {
      requireAdmin(await user(c));
      const { rows } = await db.query(`SELECT ${USER_COLUMNS} FROM users ORDER BY id ASC`);
      return c.json({ items: rows });
    })
    .post("/api/admin/users", async (c) => {
      requireAdmin(await user(c));
      const payload = await parseBody(c, userCreateIn);

      const existing = await db.query("SELECT 1 FROM users WHERE email = $1", [payload.email]);
      if (existing.rows.length > 0) throw new ApiError(409, "User with this email already exists.");

      const { rows } = await db.query<User>(
        `INSERT INTO users (email, display_name, role, approved, family_access)
         VALUES ($1, $2, $3, true, $4) RETURNING ${USER_COLUMNS}`,
        [payload.email, payload.display_name || payload.email.split("@")[0], payload.role, payload.family_access],
      );
      return c.json(rows[0], 201);
    })
    .patch("/api/admin/users/:user_id", async (c) => {
      requireAdmin(await user(c));
      const id = Number(c.req.param("user_id"));
      if (!Number.isSafeInteger(id)) throw new ApiError(422, "Invalid user id.");
      const payload = await parseBody(c, userUpdateIn);

      const { rows } = await db.query<User>(
        `UPDATE users SET role = COALESCE($2, role), approved = COALESCE($3, approved),
                family_access = COALESCE($4, family_access)
          WHERE id = $1 RETURNING id, email, role, approved, family_access`,
        [id, payload.role ?? null, payload.approved ?? null, payload.family_access ?? null],
      );
      if (!rows[0]) throw notFound("User");
      return c.json(rows[0]);
    })
    .get("/api/admin/blog/posts", async (c) => {
      const writer = requireWriter(await user(c));
      // Maintainers see every published post plus their own drafts, never
      // someone else's unpublished work.
      const { rows } = await db.query<PostRow>(
        `${POST_SELECT}
          WHERE $1::boolean OR p.status = 'published' OR p.author_id = $2
          ORDER BY p.id DESC`,
        [writer.role === "admin", writer.id],
      );
      return c.json({
        items: rows.map((item) => ({
          ...serializePost(item),
          id: item.id,
          status: item.status,
          editable: writer.role === "admin" || item.author_id === writer.id,
        })),
      });
    })
    .post("/api/admin/blog/posts", async (c) => {
      const writer = requireWriter(await user(c));
      const payload = await parseBody(c, blogPostCreateIn);

      const created = await db.transaction(async (tx) => {
        const explicitSlug = payload.slug || null;
        if (explicitSlug) {
          const taken = await tx.query("SELECT 1 FROM blog_posts WHERE slug = $1", [explicitSlug]);
          if (taken.rows.length > 0) throw new ApiError(409, "Slug already exists.");
        }
        await checkBoard(tx, payload.board);
        const seriesId = payload.series_slug ? await findSeriesId(tx, payload.series_slug) : null;

        const inserted = await tx.query<{ id: number }>(
          `INSERT INTO blog_posts (slug, title, summary, content, status, tags, read_time, series_id, author_id, published_at, board)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11) RETURNING id`,
          [
            explicitSlug ?? `__pending-${randomUUID()}`,
            payload.title,
            payload.summary,
            payload.content,
            payload.status,
            JSON.stringify(payload.tags),
            estimateReadTime(payload.content),
            seriesId,
            writer.id,
            publishedAtFor(payload.status, null),
            payload.board ?? null,
          ],
        );
        const id = inserted.rows[0].id;
        if (explicitSlug) return { id, slug: explicitSlug };

        // The slug is the post number: always unique, no title collisions.
        await tx.query("UPDATE blog_posts SET slug = $2 WHERE id = $1", [id, String(id)]);
        return { id, slug: String(id) };
      });
      return c.json({ ...created, status: payload.status });
    })
    .get("/api/admin/blog/posts/:post_id", async (c) => {
      const writer = requireWriter(await user(c));
      const post = await loadManageablePost(writer, postId(c));
      return c.json({ ...serializePost(post), id: post.id, status: post.status, editable: true });
    })
    .patch("/api/admin/blog/posts/:post_id", async (c) => {
      const writer = requireWriter(await user(c));
      const payload = await parseBody(c, blogPostStatusIn);
      const post = await loadManageablePost(writer, postId(c));

      await db.query("UPDATE blog_posts SET status = $2, published_at = $3 WHERE id = $1", [
        post.id,
        payload.status,
        publishedAtFor(payload.status, post.published_at),
      ]);
      const updated = await loadManageablePost(writer, post.id);
      return c.json({ ...serializePost(updated), id: updated.id, status: updated.status });
    })
    .put("/api/admin/blog/posts/:post_id", async (c) => {
      const writer = requireWriter(await user(c));
      const payload = await parseBody(c, blogPostEditIn);
      const post = await loadManageablePost(writer, postId(c));

      const sets: string[] = [];
      const params: unknown[] = [post.id];
      const assign = (column: string, value: unknown, cast = "") => {
        params.push(value);
        sets.push(`${column} = $${params.length}${cast}`);
      };

      if (payload.board !== undefined) {
        await checkBoard(db, payload.board);
        assign("board", payload.board);
      }
      if ("series_slug" in payload) {
        assign("series_id", payload.series_slug ? await findSeriesId(db, payload.series_slug) : null);
      }
      if (payload.title !== undefined) assign("title", payload.title);
      if (payload.summary !== undefined) assign("summary", payload.summary);
      if (payload.content !== undefined) {
        assign("content", payload.content);
        assign("read_time", estimateReadTime(payload.content));
      }
      if (payload.tags !== undefined) assign("tags", JSON.stringify(payload.tags), "::jsonb");
      if (payload.status !== undefined && payload.status !== post.status) {
        assign("status", payload.status);
        assign("published_at", publishedAtFor(payload.status, post.published_at));
      }

      if (sets.length > 0) await db.query(`UPDATE blog_posts SET ${sets.join(", ")} WHERE id = $1`, params);
      const updated = await loadManageablePost(writer, post.id);
      return c.json({ ...serializePost(updated), id: updated.id, status: updated.status });
    })
    .delete("/api/admin/blog/posts/:post_id", async (c) => {
      const writer = requireWriter(await user(c));
      const post = await loadManageablePost(writer, postId(c));
      await db.query("DELETE FROM blog_posts WHERE id = $1", [post.id]);
      return c.json({ ok: true, id: post.id });
    })
    .post("/api/admin/series", async (c) => {
      requireWriter(await user(c));
      const payload = await parseBody(c, seriesCreateIn);
      const slug = payload.slug || slugify(payload.title);

      const existing = await db.query("SELECT 1 FROM series WHERE slug = $1", [slug]);
      if (existing.rows.length > 0) throw new ApiError(409, "Slug already exists.");

      const { rows } = await db.query<{ id: number; slug: string; title: string }>(
        `INSERT INTO series (slug, title, description, sort_order) VALUES ($1, $2, $3, $4)
         RETURNING id, slug, title`,
        [slug, payload.title, payload.description, payload.sort_order],
      );
      return c.json(rows[0], 201);
    })
    .post("/api/admin/albums", async (c) => {
      const admin = requireAdmin(await user(c));
      const payload = await parseBody(c, albumCreateIn);
      const slug = payload.slug || slugify(payload.title);

      const existing = await db.query("SELECT 1 FROM albums WHERE slug = $1", [slug]);
      if (existing.rows.length > 0) throw new ApiError(409, "Slug already exists.");

      const { rows } = await db.query<{ id: number; slug: string }>(
        `INSERT INTO albums (slug, title, description, visibility, created_by)
         VALUES ($1, $2, $3, 'private', $4) RETURNING id, slug`,
        [slug, payload.title, payload.description, admin.id],
      );
      return c.json(rows[0]);
    })
    .post("/api/admin/albums/:album_id/items/upload", async (c) => {
      requireAdmin(await user(c));
      const albumId = Number(c.req.param("album_id"));
      if (!Number.isSafeInteger(albumId)) throw new ApiError(422, "Invalid album id.");

      const form = await c.req.parseBody();
      const file = form.file;
      if (!(file instanceof File)) throw new ApiError(422, "file is required.");
      const title = typeof form.title === "string" ? form.title : "";
      const caption = typeof form.caption === "string" ? form.caption : "";

      const album = await db.query<{ id: number; slug: string }>("SELECT id, slug FROM albums WHERE id = $1", [albumId]);
      if (!album.rows[0]) throw notFound("Album");

      const contentType = file.type || "application/octet-stream";
      if (!contentType.startsWith("image/")) throw new ApiError(400, "Only image uploads are supported.");
      const content = new Uint8Array(await file.arrayBuffer());
      if (content.length === 0) throw new ApiError(400, "Empty upload.");

      const extension = (file.name || "upload.bin").split(".").pop()!.toLowerCase();
      const objectKey = `album/private/${album.rows[0].slug}/${randomUUID().replaceAll("-", "")}.${extension}`;
      await storage.ensureBucket();
      await storage.upload(objectKey, content, contentType);

      const result = await db.transaction(async (tx) => {
        const asset = await tx.query<{ id: number }>(
          `INSERT INTO assets (object_key, mime_type, size_bytes, visibility)
           VALUES ($1, $2, $3, 'private') RETURNING id`,
          [objectKey, contentType, content.length],
        );
        const item = await tx.query<{ id: number }>(
          `INSERT INTO album_items (album_id, asset_id, title, caption, sort_order)
           VALUES ($1, $2, $3, $4,
                   COALESCE((SELECT max(sort_order) FROM album_items WHERE album_id = $1), 0) + 1)
           RETURNING id`,
          [album.rows[0].id, asset.rows[0].id, title, caption],
        );
        return { asset_id: asset.rows[0].id, item_id: item.rows[0].id };
      });
      return c.json({ album_id: album.rows[0].id, item_id: result.item_id, asset_id: result.asset_id, object_key: objectKey });
    })
    .patch("/api/admin/settings", async (c) => {
      requireAdmin(await user(c));
      const payload = await parseBody(c, siteSettingsUpdateIn);

      const sets: string[] = [];
      const params: unknown[] = [SITE_SETTINGS_SINGLETON_ID];
      for (const [column, value] of Object.entries(payload)) {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      }
      if (!(await loadSiteSettings(db))) throw new ApiError(500, "Site settings are not initialized.");
      if (sets.length > 0) {
        await db.query(`UPDATE site_settings SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`, params);
      }
      return c.json(await loadSiteSettings(db));
    });
}
