import type { Context } from "hono";
import type { Config } from "./config.ts";
import type { Queryable } from "./db.ts";
import { ApiError } from "./errors.ts";
import type { AppEnv, Deps, User } from "./types.ts";

export const USER_COLUMNS = "id, email, display_name, role, approved, family_access";

export interface ProviderProfile {
  provider: string;
  subject: string;
  email: string;
  displayName: string;
}

export async function findUserByEmail(db: Queryable, email: string): Promise<User | null> {
  const { rows } = await db.query<User>(`SELECT ${USER_COLUMNS} FROM users WHERE email = $1`, [email]);
  return rows[0] ?? null;
}

export async function currentUser(c: Context<AppEnv>, { config, db }: Deps): Promise<User | null> {
  const demoUser = config.enableDemoAuth ? c.req.header("x-demo-user") : undefined;
  const email = c.get("session").get("user_email") || demoUser;
  return email ? findUserByEmail(db, email) : null;
}

export function googleConfigured(config: Config): boolean {
  return Boolean(config.googleClientId && config.googleClientSecret && config.googleRedirectUri);
}

export function buildGoogleAuthUrl(config: Config, state: string): string {
  const query = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: config.googleRedirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "offline",
    prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${query}`;
}

interface GoogleUserInfo {
  sub: string;
  email: string;
  email_verified?: boolean;
  name?: string;
}

async function fetchJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`Google request failed: ${response.status}`);
  return (await response.json()) as T;
}

export async function exchangeGoogleCode(config: Config, code: string): Promise<ProviderProfile> {
  const token = await fetchJson<{ access_token: string }>("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: config.googleRedirectUri,
      grant_type: "authorization_code",
    }),
  });
  const info = await fetchJson<GoogleUserInfo>("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });

  // Only trust an email Google has verified; it decides which account is used.
  if (info.email_verified !== true) {
    throw new ApiError(403, "Google account email is not verified.");
  }
  return {
    provider: "google",
    subject: info.sub,
    email: info.email,
    displayName: info.name || info.email.split("@")[0],
  };
}

export async function resolveProviderUser({ config, db }: Deps, profile: ProviderProfile): Promise<User> {
  return db.transaction(async (tx) => {
    const identity = await tx.query<User>(
      `SELECT u.id, u.email, u.display_name, u.role, u.approved, u.family_access
         FROM auth_identities i JOIN users u ON u.id = i.user_id
        WHERE i.provider = $1 AND i.provider_user_id = $2`,
      [profile.provider, profile.subject],
    );
    if (identity.rows[0]) return identity.rows[0];

    let user = await findUserByEmail(tx, profile.email);
    if (!user && config.bootstrapAdminEmails.has(profile.email.toLowerCase())) {
      const created = await tx.query<User>(
        `INSERT INTO users (email, display_name, role, approved, family_access)
         VALUES ($1, $2, 'admin', true, true) RETURNING ${USER_COLUMNS}`,
        [profile.email, profile.displayName],
      );
      user = created.rows[0];
    }
    if (!user?.approved) throw new ApiError(403, "This account is not pre-approved.");

    await tx.query(
      `INSERT INTO auth_identities (user_id, provider, provider_user_id, provider_email)
       VALUES ($1, $2, $3, $4)`,
      [user.id, profile.provider, profile.subject, profile.email],
    );
    return user;
  });
}

function requireUser(user: User | null): User {
  if (!user) throw new ApiError(401, "Authentication required.");
  return user;
}

export function requireFamilyAccess(user: User | null): User {
  const current = requireUser(user);
  if (!current.approved || !(current.family_access || current.role === "admin")) {
    throw new ApiError(403, "Family access required.");
  }
  return current;
}

export function requireAdmin(user: User | null): User {
  const current = requireUser(user);
  if (current.role !== "admin") throw new ApiError(403, "Admin access required.");
  return current;
}

// `admin` keeps full access; `maintainer` is content-only (no users/settings).
const WRITER_ROLES = new Set(["admin", "maintainer"]);

export function requireWriter(user: User | null): User {
  const current = requireUser(user);
  if (!current.approved || !WRITER_ROLES.has(current.role)) throw new ApiError(403, "Writer access required.");
  return current;
}
