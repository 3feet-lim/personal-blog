import { createApp } from "../src/app.ts";
import { describe, expect, it } from "vitest";
import { estimateReadTime, slugify } from "../src/routes/admin.ts";
import { siteSettingsUpdateIn, userCreateIn } from "../src/schemas.ts";
import { Session } from "../src/session.ts";

describe("slugify", () => {
  it("normalizes ascii titles", () => {
    expect(slugify("  Hello, World! ")).toBe("hello-world");
  });

  it("gives non-ascii titles a unique slug", () => {
    expect(slugify("안녕")).toMatch(/^untitled-[0-9a-f]{8}$/);
    expect(slugify("안녕")).not.toBe(slugify("안녕"));
  });
});

describe("estimateReadTime", () => {
  it("is at least one minute", () => {
    expect(estimateReadTime("short")).toBe(1);
    expect(estimateReadTime("word ".repeat(600))).toBe(3);
  });
});

describe("schemas", () => {
  it("normalizes created user emails", () => {
    expect(userCreateIn.parse({ email: "  A@B.com " }).email).toBe("a@b.com");
    expect(userCreateIn.safeParse({ email: "nope" }).success).toBe(false);
  });

  it("rejects blank site names and non-http urls", () => {
    expect(siteSettingsUpdateIn.safeParse({ site_name: "  " }).success).toBe(false);
    expect(siteSettingsUpdateIn.safeParse({ github_url: "ftp://x" }).success).toBe(false);
    expect(siteSettingsUpdateIn.parse({ github_url: "" })).toEqual({ github_url: "" });
  });
});

describe("Session", () => {
  it("round-trips and ignores garbage", () => {
    const session = new Session({});
    session.set("user_email", "a@b.com");
    expect(Session.parse(session.serialize()!).get("user_email")).toBe("a@b.com");
    expect(Session.parse("%%%").get("user_email")).toBeUndefined();
  });
});

describe("origin verification", () => {
  const deps = (originVerifySecret: string) =>
    ({
      config: { originVerifySecret, corsOrigins: [], sessionSecret: "s", sessionCookieName: "c" },
      db: {},
      storage: {},
    }) as unknown as Parameters<typeof createApp>[0];

  it("rejects requests without the secret except the health check", async () => {
    const app = createApp(deps("shared"));
    expect((await app.request("/health")).status).toBe(200);
    expect((await app.request("/api/settings")).status).toBe(403);
    expect((await app.request("/api/settings", { headers: { "X-Origin-Verify": "wrong" } })).status).toBe(403);
  });

  it("lets every request through when no secret is configured", async () => {
    expect((await createApp(deps("")).request("/nope")).status).toBe(404);
  });
});
