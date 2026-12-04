import { loadConfig } from "../config.ts";
import { createDb } from "../db.ts";
import { createStorage } from "../storage.ts";

const SEED_ASSET_KEY = "album/private/family-trip-1.jpg";
const SEED_ASSET_MIME = "image/png";
const SEED_ASSET_BYTES = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010804000000b51c0c02" +
    "0000000b49444154789c63fcff1f0003030200efb267990000000049454e44ae426082",
  "hex",
);

const config = loadConfig();
const db = createDb(config);
const storage = createStorage(config);

try {
  await storage.ensureBucket();
  await storage.upload(SEED_ASSET_KEY, SEED_ASSET_BYTES, SEED_ASSET_MIME);

  await db.transaction(async (tx) => {
    const existing = await tx.query("SELECT 1 FROM users WHERE email = 'admin@example.com'");
    if (existing.rows.length > 0) return;

    const users = await tx.query<{ id: number }>(
      `INSERT INTO users (email, display_name, role, approved, family_access) VALUES
         ('admin@example.com', 'Admin User', 'admin', true, true),
         ('family@example.com', 'Family Member', 'viewer', true, true),
         ('guest@example.com', 'Guest User', 'viewer', false, false)
       RETURNING id`,
    );
    const [admin, family] = users.rows;
    await tx.query(
      `INSERT INTO auth_identities (user_id, provider, provider_user_id, provider_email) VALUES
         ($1, 'google', 'admin', 'admin@example.com'), ($2, 'google', 'family', 'family@example.com')`,
      [admin.id, family.id],
    );
    await tx.query(
      `INSERT INTO blog_posts (slug, title, summary, content, status, author_id, published_at)
       VALUES ('bootstrapping-personal-blog', 'Bootstrapping the Personal Blog',
               'Why the MVP keeps public blog and private album boundaries explicit.',
               E'# Bootstrapping\n\nThis post is seeded by the seed script.', 'published', $1, now())`,
      [admin.id],
    );
    const asset = await tx.query<{ id: number }>(
      `INSERT INTO assets (object_key, mime_type, size_bytes, visibility)
       VALUES ($1, $2, $3, 'private') RETURNING id`,
      [SEED_ASSET_KEY, SEED_ASSET_MIME, SEED_ASSET_BYTES.length],
    );
    const album = await tx.query<{ id: number }>(
      `INSERT INTO albums (slug, title, description, visibility, created_by)
       VALUES ('family-trip', 'Family Trip', '승인된 사용자만 볼 수 있는 샘플 앨범입니다.', 'private', $1)
       RETURNING id`,
      [admin.id],
    );
    await tx.query(
      `INSERT INTO album_items (album_id, asset_id, caption, sort_order) VALUES ($1, $2, '첫 번째 샘플 이미지', 1)`,
      [album.rows[0].id, asset.rows[0].id],
    );
  });
  console.log("Seed data applied.");
} finally {
  await db.end();
}
