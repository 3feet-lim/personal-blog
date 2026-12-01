import { z } from "zod";

const schemaName = /^[a-z_][a-z0-9_]*$/;

const schema = z.object({
  APP_NAME: z.string().default("personal-blog-backend"),
  SITE_NAME: z.string().default("BigJade's Notes"),
  PORT: z.coerce.number().default(8000),
  FRONTEND_URL: z.string().default("http://localhost:3000"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),

  DATABASE_URL: z.string().default(""),
  DSQL_ENDPOINT: z.string().default(""),
  DSQL_REGION: z.string().default(""),
  DSQL_USER: z.string().default("admin"),
  DB_SCHEMA: z.string().regex(schemaName).default("blog"),

  DEFAULT_AUTH_PROVIDER: z.string().default("google"),
  SESSION_SECRET: z.string().default("change-me-in-production"),
  SESSION_COOKIE_NAME: z.string().default("personal_blog_session"),
  SESSION_HTTPS_ONLY: z.stringbool().default(false),
  ENABLE_DEMO_AUTH: z.stringbool().default(false),
  GOOGLE_CLIENT_ID: z.string().default(""),
  GOOGLE_CLIENT_SECRET: z.string().default(""),
  GOOGLE_REDIRECT_URI: z.string().default("http://localhost:8000/api/auth/callback/google"),
  BOOTSTRAP_ADMIN_EMAILS: z.string().default(""),
  ORIGIN_VERIFY_SECRET: z.string().default(""),

  S3_ENDPOINT_URL: z.string().default(""),
  S3_BUCKET: z.string().min(1),
  S3_REGION: z.string().default("us-east-1"),
  AWS_ACCESS_KEY_ID: z.string().default(""),
  AWS_SECRET_ACCESS_KEY: z.string().default(""),
});

export interface Config {
  siteName: string;
  port: number;
  frontendUrl: string;
  corsOrigins: string[];
  databaseUrl: string;
  dsqlEndpoint: string;
  dsqlRegion: string;
  dsqlUser: string;
  dbSchema: string;
  defaultAuthProvider: string;
  sessionSecret: string;
  sessionCookieName: string;
  sessionHttpsOnly: boolean;
  enableDemoAuth: boolean;
  googleClientId: string;
  googleClientSecret: string;
  googleRedirectUri: string;
  bootstrapAdminEmails: Set<string>;
  originVerifySecret: string;
  s3EndpointUrl: string;
  s3Bucket: string;
  s3Region: string;
  awsAccessKeyId: string;
  awsSecretAccessKey: string;
}

const split = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = schema.parse(env);
  if (e.DSQL_ENDPOINT) {
    if (!e.DSQL_REGION) throw new Error("DSQL_REGION is required when DSQL_ENDPOINT is set.");
  } else if (!e.DATABASE_URL) {
    throw new Error("Either DATABASE_URL or DSQL_ENDPOINT must be set.");
  }
  return {
    siteName: e.SITE_NAME,
    port: e.PORT,
    frontendUrl: e.FRONTEND_URL,
    corsOrigins: split(e.CORS_ORIGINS),
    databaseUrl: e.DATABASE_URL,
    dsqlEndpoint: e.DSQL_ENDPOINT,
    dsqlRegion: e.DSQL_REGION,
    dsqlUser: e.DSQL_USER,
    dbSchema: e.DB_SCHEMA,
    defaultAuthProvider: e.DEFAULT_AUTH_PROVIDER,
    sessionSecret: e.SESSION_SECRET,
    sessionCookieName: e.SESSION_COOKIE_NAME,
    sessionHttpsOnly: e.SESSION_HTTPS_ONLY,
    enableDemoAuth: e.ENABLE_DEMO_AUTH,
    googleClientId: e.GOOGLE_CLIENT_ID,
    googleClientSecret: e.GOOGLE_CLIENT_SECRET,
    googleRedirectUri: e.GOOGLE_REDIRECT_URI,
    bootstrapAdminEmails: new Set(split(e.BOOTSTRAP_ADMIN_EMAILS).map((email) => email.toLowerCase())),
    originVerifySecret: e.ORIGIN_VERIFY_SECRET,
    s3EndpointUrl: e.S3_ENDPOINT_URL,
    s3Bucket: e.S3_BUCKET,
    s3Region: e.S3_REGION,
    awsAccessKeyId: e.AWS_ACCESS_KEY_ID,
    awsSecretAccessKey: e.AWS_SECRET_ACCESS_KEY,
  };
}
