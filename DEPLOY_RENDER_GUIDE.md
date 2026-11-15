# Deploy EventFlow

## API (Render Web Service)

- Root directory: `server`
- Runtime: Docker
- Dockerfile path: `Dockerfile`
- Set `DATABASE_URL` to the full Supabase Session pooler URI from **Supabase Dashboard → Connect**. Do not construct the host or username manually.
- Required environment: `DATABASE_SSL=true`, `JWT_SECRET` (random secret, 32+ bytes), `CORS_ORIGINS` (exact frontend origin, no trailing slash). Set `NODE_ENV=production`.
- Optional: `JWT_EXPIRES_IN=7d`; `DB_POOL_SIZE=10`.
- Health check path: `/health`.
- Set `CLIENT_URL` to the public frontend URL without a trailing slash.
- Do not use `http://localhost:3000` on Render. The API validates this setting in production and will refuse to start if it is missing or points to localhost.
- For password reset and transactional email, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and `EMAIL_FROM`.
- For paid events, set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. The current integration uses Stripe-hosted Checkout, so `STRIPE_PUBLISHABLE_KEY` is not required.
- In Stripe Dashboard, create a webhook endpoint at `https://<render-api-domain>/api/payments/stripe/webhook` and subscribe it to `checkout.session.completed` and `checkout.session.expired`. Copy that endpoint's signing secret into Render as `STRIPE_WEBHOOK_SECRET`. Do not run `stripe listen` in production.
- Configure shared uploads before deployment. Create a public `eventflow-uploads` bucket in Supabase Storage, enable S3 protocol, and set `STORAGE_DRIVER=supabase`. Copy `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY` from **Supabase Storage → Configuration → S3**. Set `S3_BUCKET=eventflow-uploads`, `S3_FORCE_PATH_STYLE=true`, and `S3_PUBLIC_BASE_URL=https://<project-ref>.supabase.co/storage/v1/object/public/eventflow-uploads`. Keep S3 keys server-side; they bypass Storage RLS. The public bucket serves event banners and materials by URL.

The API runs schema initialization at startup. PostgreSQL stores event metadata and file URLs; bytes are in Supabase Storage. Database and Storage data remain in the managed Supabase project. Do not expose database, storage, or JWT credentials in frontend variables. Never run the development seed command against production.

For local development only, Stripe CLI can forward the completed Checkout event:

```powershell
stripe listen --events checkout.session.completed --forward-to http://localhost:5000/api/payments/stripe/webhook
```

Keep that command running while testing locally. It is replaced by the Stripe Dashboard webhook after deployment.

## Client (Render Static Site or Docker Web Service)

For static hosting, use the `client` directory as root, build command `npm ci && npm run build`, publish directory `dist`. Configure `VITE_API_BASE_URL=https://<api-domain>/api` as a build environment variable. Add the client origin to API `CORS_ORIGINS`. Configure SPA rewrites to `/index.html`.

For Docker hosting, use `client/Dockerfile`; provide `VITE_API_BASE_URL` at image build time. The client is a separate service from the API.

## Local full stack

Copy `server/.env.example` to `server/.env`, set the current Supabase URI and `JWT_SECRET`, then run `docker compose up --build` from repository root. The client is at `http://localhost:3000`, API at `http://localhost:5000`, and both use the shared Supabase database.
