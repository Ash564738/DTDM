# Deploy EventFlow on Render

## Current services

- Frontend: `https://dtdm-1-2z61.onrender.com`
- API: `https://dtdm-ky3s.onrender.com`
- API base URL: `https://dtdm-ky3s.onrender.com/api`
- API health endpoint: `https://dtdm-ky3s.onrender.com/health`

The frontend and API are separate Render services. The frontend hostname serves the React application; configure Stripe and API requests against the API hostname, not the frontend hostname.

## Render API service

The API is a Docker Web Service built from the `server` directory with `Dockerfile`. Set `/health` as the health-check path. Configure secrets and environment values in the Render API service:

- `NODE_ENV=production`
- `DATABASE_URL`: the complete Supabase Session Pooler URI
- `DATABASE_SSL=true`
- `JWT_SECRET`: a randomly generated secret with at least 32 bytes
- `CLIENT_URL=https://dtdm-1-2z61.onrender.com`
- `CORS_ORIGINS=https://dtdm-1-2z61.onrender.com`
- `STORAGE_DRIVER=supabase`
- `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE=true`, and `S3_PUBLIC_BASE_URL`
- For email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and `EMAIL_FROM`
- For paid registrations: `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`

Get the database URI from **Supabase Dashboard → Connect → Session pooler**. The API requires a Supabase PostgreSQL host; local PostgreSQL and per-developer databases are not supported. Keep database, storage, SMTP, Stripe, and JWT credentials only in the API service's secret environment settings.

Create the public `eventflow-uploads` bucket in Supabase Storage and enable its S3 protocol. Obtain the endpoint, region, and access keys from **Storage → Configuration → S3**. The public bucket is for event materials intended to be available by object URL; do not store confidential files there.

## Stripe webhook

In **Stripe Dashboard → Developers → Webhooks**, create an endpoint with this URL:

`https://dtdm-ky3s.onrender.com/api/payments/stripe/webhook`

Subscribe it to these events:

- `checkout.session.completed`
- `checkout.session.expired`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`

Copy the endpoint-specific `whsec_...` signing secret into the Render API service as `STRIPE_WEBHOOK_SECRET`. Do not use a Stripe CLI signing secret in Render. For initial verification, use Stripe test-mode keys and a test-mode endpoint; switch to live credentials only after successful test-mode checkout and webhook delivery. The API only finalizes a paid registration when Stripe reports `payment_status=paid`.

For local development, Stripe CLI can forward the same events to the local API:

```powershell
stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed --forward-to http://localhost:5000/api/payments/stripe/webhook
```

Use the CLI-provided signing secret only in the local `server/.env`.

## Render frontend service

The frontend is a Render Static Site built from the `client` directory:

- Build command: `npm ci && npm run build`
- Publish directory: `dist`
- Build environment variable: `VITE_API_BASE_URL=https://dtdm-ky3s.onrender.com/api`
- Rewrite unmatched paths to `/index.html` so direct navigation to React routes works.

If the frontend or API hostname changes, update the frontend build variable, `CLIENT_URL`, and the API `CORS_ORIGINS` value. Rebuild and redeploy the frontend after changing `VITE_API_BASE_URL`.

## Verification

Read-only checks:

- `https://dtdm-ky3s.onrender.com/health` should return a healthy status and report the Supabase database and storage modes.
- `https://dtdm-ky3s.onrender.com/api/events` should return JSON event data.
- A direct frontend path such as `/organizer/events/new` should return the React application rather than a host-level 404.

These checks do not prove authenticated event creation, SMTP delivery, or a completed Stripe payment. Verify those flows separately with authorized test accounts and Stripe test mode. The local `npm run email:check` command verifies SMTP transport credentials but does not send an email or test Render's outbound connectivity.

Never run `npm run db:seed` or `npm run db:reset` against production.
