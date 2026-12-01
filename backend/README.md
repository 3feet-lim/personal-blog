# Backend

Node.js (Hono, TypeScript) backend for the personal blog project. Stateless process; schema changes are SQL files in `migrations/`.

## Responsibilities

- public tech blog APIs
- protected family album APIs
- admin-only user management APIs
- Google OAuth login plus an optional local demo login
- S3-compatible storage (local MinIO / production AWS S3)

## Environment variables

- `DATABASE_URL`: PostgreSQL 16 connection string. Ignored when `DSQL_ENDPOINT` is set.
- `DSQL_ENDPOINT`, `DSQL_REGION`, `DSQL_USER`: Aurora DSQL with IAM token authentication.
- `DB_SCHEMA`: schema name, default `blog`
- `CORS_ORIGINS`: comma-separated list of allowed origins
- `S3_ENDPOINT_URL`: set for local MinIO, leave empty in production to target real AWS S3
- `S3_BUCKET`, `S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `SESSION_SECRET`
- `BOOTSTRAP_ADMIN_EMAILS`: comma-separated emails that become admins on first Google login
- `ENABLE_DEMO_AUTH`: must be `true` to allow `X-Demo-User` / `/api/auth/dev-login`. Defaults to `false`; never enable in production.

## Commands

```bash
npm run dev        # watch mode on port 8000
npm run typecheck
npm test           # set TEST_DATABASE_URL to include the API tests
npm run migrate    # apply migrations/*.sql
npm run seed       # local sample data (never run automatically)
```

Migrations are applied explicitly; the API process never creates or alters schema on startup. Applied files are recorded in `schema_migrations`.

## Health check

```bash
curl http://localhost:8000/health
```

## Demo identity header (local only)

When `ENABLE_DEMO_AUTH=true`, requests may simulate an authenticated identity with the `X-Demo-User` header.
