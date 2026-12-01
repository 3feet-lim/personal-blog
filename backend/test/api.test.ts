import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { createDb, type Db } from "../src/db.ts";
import type { Storage } from "../src/storage.ts";

const databaseUrl = process.env.TEST_DATABASE_URL;

class MemoryStorage implements Storage {
  objects = new Map<string, { content: Uint8Array; contentType: string }>();
  async ensureBucket() {}
  async upload(key: string, content: Uint8Array, contentType: string) {
    this.objects.set(key, { content, contentType });
  }
  async download(key: string) {
    return this.objects.get(key)!.content;
  }
}

describe.skipIf(!databaseUrl)("api", () => {
  let db: Db;
  let app: ReturnType<typeof createApp>;
  const storage = new MemoryStorage();
  let cookie = "";

  const call = (path: string, init: RequestInit = {}) =>
    app.request(path, { ...init, headers: { ...(init.headers as object), cookie } });
  const json = (body: unknown): RequestInit => ({
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });

  beforeAll(async () => {
    const config = loadConfig({
      DATABASE_URL: databaseUrl,
      DB_SCHEMA: "blog_test",
      S3_BUCKET: "test",
      ENABLE_DEMO_AUTH: "true",
      SESSION_SECRET: "test-secret",
    });
    db = createDb(config);
    await db.query("DROP SCHEMA IF EXISTS blog_test CASCADE");
    await db.query("CREATE SCHEMA blog_test");
    const { execFileSync } = await import("node:child_process");
    execFileSync("node", ["--experimental-strip-types", "src/scripts/migrate.ts"], {
      env: { ...process.env, DATABASE_URL: databaseUrl, DB_SCHEMA: "blog_test" },
      stdio: "inherit",
    });
    await db.query(
      `INSERT INTO blog_test.users (email, display_name, role, approved, family_access) VALUES
        ('admin@example.com', 'Admin', 'admin', true, true),
        ('writer@example.com', 'Writer', 'maintainer', true, false),
        ('viewer@example.com', 'Viewer', 'viewer', true, false)`,
    );
    app = createApp({ config, db, storage });
  });

  afterAll(async () => {
    await db.query("DROP SCHEMA IF EXISTS blog_test CASCADE");
    await db.end();
  });

  const login = async (email: string) => {
    cookie = "";
    const response = await call("/api/auth/dev-login", json({ email }));
    expect(response.status).toBe(200);
    cookie = response.headers.get("set-cookie")!.split(";")[0];
  };

  it("serves health and seeded settings", async () => {
    expect((await call("/health")).status).toBe(200);
    expect(await (await call("/api/settings")).json()).toMatchObject({ site_name: "BigJade's Notes" });
  });

  it("reports anonymous until logged in, and clears on logout", async () => {
    expect((await (await call("/api/me")).json()).user.role).toBe("anonymous");
    await login("admin@example.com");
    expect((await (await call("/api/me")).json()).user).toMatchObject({ email: "admin@example.com", familyAccess: true });
    const out = await call("/api/auth/logout", { method: "POST" });
    expect(out.headers.get("set-cookie")).toContain("personal_blog_session=;");
    cookie = "";
    expect((await (await call("/api/me")).json()).user.role).toBe("anonymous");
  });

  it("rejects a tampered session cookie", async () => {
    await login("admin@example.com");
    cookie = cookie.slice(0, -3) + "AAA";
    expect((await (await call("/api/me")).json()).user.role).toBe("anonymous");
  });

  it("enforces roles on admin routes", async () => {
    cookie = "";
    expect((await call("/api/admin/users")).status).toBe(401);
    await login("viewer@example.com");
    expect((await call("/api/admin/users")).status).toBe(403);
    await login("writer@example.com");
    expect((await call("/api/admin/users")).status).toBe(403);
    expect((await call("/api/admin/blog/posts")).status).toBe(200);
  });

  it("creates, edits, lists and deletes posts with ownership rules", async () => {
    await login("writer@example.com");
    const series = await call("/api/admin/series", json({ title: "Intro" }));
    expect(series.status).toBe(201);
    const created = await (
      await call("/api/admin/blog/posts", json({ title: "T", summary: "S", content: "word ".repeat(450), tags: ["a", "b"], series_slug: "intro" }))
    ).json();
    expect(created.slug).toBe(String(created.id));

    const post = await (await call(`/api/blog/posts/${created.slug}`)).json();
    expect(post).toMatchObject({ read_time: 2, tags: ["a", "b"], series: { slug: "intro", title: "Intro" } });

    const edited = await call(`/api/admin/blog/posts/${created.id}`, { ...json({ title: "T2", status: "draft", series_slug: null }), method: "PUT" });
    expect(await edited.json()).toMatchObject({ title: "T2", status: "draft", published_at: null, series: null });
    expect((await call(`/api/blog/posts/${created.slug}`)).status).toBe(404);

    await login("admin@example.com");
    const conflict = await call("/api/admin/blog/posts", json({ title: "x", summary: "x", content: "x", slug: created.slug }));
    expect(conflict.status).toBe(409);
    const invalid = await call(`/api/admin/blog/posts/${created.id}`, { ...json({ status: "bogus" }), method: "PATCH" });
    expect(invalid.status).toBe(422);

    await login("writer@example.com");
    const other = await (await call("/api/admin/blog/posts", json({ title: "x", summary: "x", content: "x" }))).json();
    await login("viewer@example.com");
    expect((await call(`/api/admin/blog/posts/${other.id}`, { method: "DELETE" })).status).toBe(403);
    await login("admin@example.com");
    expect((await call(`/api/admin/blog/posts/${other.id}`, { method: "DELETE" })).status).toBe(200);

    const tags = await (await call("/api/blog/tags")).json();
    expect(tags.items).toEqual([]);
    const rss = await call("/api/blog/rss.xml");
    expect(rss.headers.get("content-type")).toContain("application/rss+xml");
  });

  it("uploads an album image and serves it only to family", async () => {
    await login("admin@example.com");
    const album = await (await call("/api/admin/albums", json({ title: "Trip" }))).json();
    expect(album.slug).toMatch(/^trip$/);

    const form = new FormData();
    form.set("file", new File([new Uint8Array([1, 2, 3])], "a.PNG", { type: "image/png" }));
    form.set("caption", "hello");
    const uploaded = await (await call(`/api/admin/albums/${album.id}/items/upload`, { method: "POST", body: form })).json();
    expect(uploaded.object_key).toMatch(/^album\/private\/trip\/[0-9a-f]{32}\.png$/);

    const detail = await (await call("/api/albums/trip")).json();
    expect(detail.items[0]).toMatchObject({ caption: "hello", asset_url: `/api/assets/${uploaded.asset_id}/content` });
    const feed = await (await call("/api/albums/feed/family")).json();
    expect(feed).toMatchObject({ approved_family_count: 1, years: [new Date().getFullYear()] });
    expect((await (await call("/api/albums")).json()).items[0].item_count).toBe(1);

    const asset = await call(`/api/assets/${uploaded.asset_id}/content`);
    expect(asset.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await asset.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));

    await login("viewer@example.com");
    expect((await call(`/api/assets/${uploaded.asset_id}/content`)).status).toBe(403);
    cookie = "";
    expect((await call("/api/albums")).status).toBe(401);
  });

  it("manages users and settings as admin", async () => {
    await login("admin@example.com");
    const created = await call("/api/admin/users", json({ email: "New@Example.com", family_access: true }));
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ email: "new@example.com", role: "viewer", approved: true });
    expect((await call("/api/admin/users", json({ email: "new@example.com" }))).status).toBe(409);

    const patched = await call("/api/admin/users/3", { ...json({ role: "maintainer" }), method: "PATCH" });
    expect(await patched.json()).toMatchObject({ id: 3, role: "maintainer", approved: true });

    const settings = await call("/api/admin/settings", { ...json({ site_name: " New ", github_url: "" }), method: "PATCH" });
    expect(await settings.json()).toMatchObject({ site_name: "New", github_url: "" });
    expect((await call("/api/admin/settings", { ...json({ site_name: "" }), method: "PATCH" })).status).toBe(422);
  });

  it("returns json for unknown routes", async () => {
    const response = await call("/nope");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ detail: "Not Found" });
  });
});
