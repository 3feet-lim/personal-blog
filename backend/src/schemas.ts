import type { Context } from "hono";
import { z } from "zod";
import { ApiError } from "./errors.ts";

const status = z.enum(["draft", "published"], { error: "status must be 'draft' or 'published'." });
const role = z.enum(["admin", "maintainer", "viewer"], {
  error: "role must be 'admin', 'maintainer', or 'viewer'.",
});
const httpUrl = z
  .string()
  .trim()
  .refine((value) => value === "" || /^https?:\/\//.test(value), "URL must start with http:// or https://.");

export const devLoginIn = z.object({ email: z.string() });

const boardName = z.string().trim().min(1).max(64);
export const boardCreateIn = z.object({ name: boardName, parent: boardName.nullish() });

export const blogPostCreateIn = z.object({
  title: z.string(),
  summary: z.string(),
  content: z.string(),
  slug: z.string().nullish(),
  status: status.default("published"),
  tags: z.array(z.string()).default([]),
  board: boardCreateIn.shape.name.nullish(),
  series_slug: z.string().nullish(),
});

export const blogPostStatusIn = z.object({ status });

export const blogPostEditIn = z.object({
  title: z.string().optional(),
  summary: z.string().optional(),
  content: z.string().optional(),
  status: status.optional(),
  tags: z.array(z.string()).optional(),
  board: boardCreateIn.shape.name.nullish(),
  series_slug: z.string().nullish(),
});

export const albumCreateIn = z.object({
  title: z.string(),
  description: z.string().default(""),
  slug: z.string().nullish(),
});

export const seriesCreateIn = z.object({
  title: z.string(),
  description: z.string().default(""),
  slug: z.string().nullish(),
  sort_order: z.number().int().default(0),
});

export const userUpdateIn = z.object({
  role: role.optional(),
  approved: z.boolean().optional(),
  family_access: z.boolean().optional(),
});

export const userCreateIn = z.object({
  email: z
    .string()
    .transform((value) => value.trim().toLowerCase())
    .refine((value) => value.includes("@") && !value.startsWith("@") && !value.endsWith("@"), "Invalid email address."),
  display_name: z.string().nullish(),
  role: role.default("viewer"),
  family_access: z.boolean().default(false),
});

export const siteSettingsUpdateIn = z.object({
  site_name: z.string().trim().min(1, "site_name must not be empty.").optional(),
  site_subtitle: z.string().trim().optional(),
  footer_text: z.string().trim().optional(),
  github_url: httpUrl.optional(),
  mastodon_url: httpUrl.optional(),
});

export async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  const json = await c.req.json().catch(() => {
    throw new ApiError(422, "Invalid JSON body.");
  });
  const result = schema.safeParse(json);
  if (!result.success) throw new ApiError(422, result.error.issues.map((issue) => issue.message).join("; "));
  return result.data;
}
