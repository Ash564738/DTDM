# EventFlow — Event Management System

A full stack event platform. React/Vite client, Express API, and PostgreSQL persistence. Local development can optionally load clearly labeled seed accounts and events; seed data is disabled in production.

## Features

- Email/password registration and sign-in, bcrypt password hashing, JWT sessions, attendee/organizer role checks.
- Public event discovery, category/search filtering, event details, organizer-owned event creation/editing/publishing/cancellation.
- Transactional ticket reservations with capacity locking, attendee ticket list, cancellation and seat restoration.
- Any signed-in account can book a published event hosted by someone else; organizers cannot book their own event. Organizer accounts can still book other organizers' events.
- Unique ticket codes and server-generated QR images, organizer attendee list, check-in, CSV export and revenue/attendance dashboard.
- PostgreSQL-backed persistence, Docker Compose for local use, containerized API suitable for Render or another cloud platform.
- Persistent in-app notifications for ticket confirmation, new bookings, and cancellations; users can mark one or all as read. SMTP delivers password-reset and transactional booking emails when configured.
- Authenticated event banner uploads with file type verification and an 8 MB limit. Shared team/cloud uploads can use Supabase Storage's S3-compatible endpoint, AWS S3, or R2.
- Event materials can include public PDF, DOCX, PPTX, XLSX, and ZIP attachments (20 MB each), stored in the same object storage.

The main project contains 8 functional areas (excluding sign-in and registration): event management, event discovery, ticket booking/cancellation, QR tickets, attendee management/export, check-in, organizer reporting, and notifications. Paid event registration is supported through Stripe Checkout when the server-side Stripe secrets are configured. The API never marks an unpaid paid booking as confirmed revenue.

## Team development with Supabase

Requirements: Node.js 20+, npm, and the team's Supabase project. The project uses Supabase PostgreSQL as the shared database; there is no local PostgreSQL container in the default setup.

Copy `server/.env.example` to `server/.env`. In the Supabase dashboard, open **Connect → Session pooler** and copy the complete URI into `DATABASE_URL` without composing the hostname or username by hand. Set `DATABASE_SSL=true` and replace `JWT_SECRET` with a random value of at least 32 characters. In **Storage**, create the public `eventflow-uploads` bucket, enable the S3 protocol, and fill in the endpoint, region, and server-only S3 credentials from **Storage → Configuration → S3**. Keep `.env` private and share secrets only through a secure channel. On first API startup, the versioned migration creates the API-compatible schema while preserving existing records.

From terminal 1, run:

```powershell
cd server
npm install # first run only
npm run db:check
npm run dev
```

After the API has started and applied its schema, seed the shared team database when sample accounts/events are needed:

```powershell
cd server
npm run db:seed -- --confirm-seed
```

This idempotently creates 1 organizer, 2 attendees, 5 upcoming events, 3 sample registrations, and attendee notifications. It generates five distinct SVG banners and uploads them to configured object storage; without object storage, the seed records contain data-URI images. The five seeded events all belong to `EventFlow Sample Organizer` (`seed-organizer@eventflow.local`). The attendee and guest accounts own their tickets; registrations are never attached to an unrelated organizer. Credentials for all three are `ChangeMe123!`:

| Account | Email | Role | Password |
| --- | --- | --- | --- |
| Sample organizer | `seed-organizer@eventflow.local` | Organizer, owns the five sample events | `ChangeMe123!` |
| Sample attendee | `seed-attendee@eventflow.local` | Attendee, owns two sample tickets | `ChangeMe123!` |
| Sample guest | `seed-guest@eventflow.local` | Attendee, owns one sample ticket | `ChangeMe123!` |

Seed accounts are shared with everyone connected to this development project. Keep them out of production. The seed command requires `NODE_ENV=development` and the explicit `--confirm-seed` flag; do not run it against production.

In terminal 2, start the client:

```powershell
cd client
npm ci # first run only
npm run dev
```

Open `http://localhost:3000`. Vite forwards `/api` and `/health` requests to the API on port `5000`; restart Vite after changing `vite.config.ts`. The API health endpoint is `http://localhost:5000/health`. Each teammate runs an API connected to the same Supabase database, or the team can deploy one shared API and set `VITE_API_BASE_URL` to that API.

### Connect this API to the Supabase PostgreSQL schema

The API connects to the supplied Supabase PostgreSQL schema using its database pooler URI. Keep the password only in this ignored local `.env` file or in the cloud provider's secret environment settings. From `server/`, run `npm run db:check`, then `npm run dev`; startup logs report `databaseMode: "supabase"` and `/health` includes the selected mode. Account profile fields, avatars, password changes, and reset tokens are persisted in the same PostgreSQL database used by the API.

Rotate any previously shared database password in Supabase and update the local `.env` plus every deployed backend secret before sharing the project further; do not commit either connection URI.

When the API first sees the supplied Supabase schema, it applies the tracked, transactional migrations in `server/migrations/`. They preserve existing profile, event, speaker, schedule, and registration rows and IDs; add API-owned credentials, notifications, and event attachments; and make `profiles` compatible with the app's existing bcrypt/JWT authentication. Credential hashes and notifications have row-level security enabled and are unavailable to Supabase's public API roles. Existing Supabase Auth password hashes are checked on the first API login and copied into the app credential table after successful verification. New accounts are created by the EventFlow API and do not create Supabase Auth users. The API uses application-level authorization over its direct PostgreSQL connection; Supabase client-side RLS policies are not the authorization layer for these API requests.

The API seed command supports the Supabase schema and writes sample data only when run explicitly in development mode with `--confirm-seed`. If a Supabase Auth profile has no password hash (for example, an OAuth-only account), set a password for it through Supabase Auth first; then the API can verify and bridge that password at the first EventFlow sign-in.

PostgreSQL stores app records, file metadata, and public object URLs. Supabase Storage stores uploaded bytes; its object metadata is also managed by Supabase in PostgreSQL. This shared cloud storage makes files available to every teammate and keeps them across deployments. Uploaded banners, avatars, and attachments use the shared bucket when `STORAGE_DRIVER=supabase` is configured. Ready-made and fallback banners are generated SVG data URIs stored with the event record. The public bucket makes uploaded event banners and attached event materials available to visitors by URL; keep private or sensitive files out of it. Never put Storage keys in client variables.

After filling the Storage settings in `server/.env`, verify the credentials, upload, and public URL before starting the API:

```powershell
npm run storage:check
```

### Configure Stripe paid bookings

Paid bookings use Stripe Checkout. The API does not create a registration or reduce event capacity when the checkout session is created. The registration is created after a verified webhook or a direct Stripe status reconciliation confirms payment.

1. Create or sign in to a Stripe account and open **Developers → API keys**. Copy the **Secret key** into `server/.env` as `STRIPE_SECRET_KEY`. Never put this value in `client/.env`.
2. Set `CLIENT_URL=http://localhost:3000` for local development. For deployment, use the public frontend origin without a trailing slash.
3. Start the API and client. In a separate terminal, install the Stripe CLI, sign in with `stripe login`, and forward the events used by the API:

```powershell
stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed --forward-to http://localhost:5000/api/payments/stripe/webhook
```

Copy the `whsec_...` value printed by the CLI into `STRIPE_WEBHOOK_SECRET` in `server/.env`, then restart the API. The CLI should remain running to test webhook delivery; direct status reconciliation also completes a paid local Checkout session if the webhook is unavailable. Delayed payment methods are finalized only when Stripe reports the session as paid.
4. Create an event with a price greater than zero and complete Checkout using Stripe test cards. For example, `4242 4242 4242 4242`, any future expiry date, and any three-digit CVC. Do not use real card details in test mode.
5. After payment, Stripe returns to `/payment/success`. The page checks the API until the payment becomes `paid`; if Stripe reports success but the page remains pending, check the API log and Stripe CLI webhook delivery log rather than paying again.

The Stripe CLI is only a local-development forwarder. It is not required after deployment. The current Render API is `https://dtdm-ky3s.onrender.com`; configure the Stripe Dashboard endpoint as `https://dtdm-ky3s.onrender.com/api/payments/stripe/webhook` and subscribe to `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, and `checkout.session.async_payment_failed`. Copy the endpoint's signing secret to the Render API service as `STRIPE_WEBHOOK_SECRET`. Stripe then calls the API directly; no local terminal or `stripe listen` process is involved. Use separate Stripe test and live keys. A paid booking that cannot obtain seats at webhook time is marked failed and the API attempts a Stripe refund.

The current integration redirects users to Stripe-hosted Checkout. The API requires `STRIPE_SECRET_KEY` for Checkout and reconciliation, plus `STRIPE_WEBHOOK_SECRET` for verified webhook delivery. A Stripe publishable key is not used by this flow and must not be substituted for the secret key.

To verify SMTP credentials without sending an email, run:

```powershell
npm run email:check
```

`email:check` verifies SMTP credentials without sending an email. Email delivery uses SMTP configured with `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and `EMAIL_FROM`. Render Free web services block outbound SMTP ports 25, 465, and 587; this SMTP-only implementation therefore requires local execution or a hosting plan/provider that permits outbound SMTP.

To clear the shared development database before reseeding, use the explicit destructive command:

```powershell
$env:NODE_ENV="development"
npm run db:reset -- --confirm-reset
npm run dev
npm run db:seed -- --confirm-seed
```

This removes EventFlow users, profiles, events, registrations, payment sessions, reset tokens, and notifications. It does not delete Supabase Auth identities or Storage objects.

To copy existing local uploads and seeded data-URI banners into the shared bucket, keep those files in `server/uploads`, configure Storage first, then run from `server/`:

```powershell
npm run storage:migrate -- --confirm-storage-migration
```

This updates existing event banner and attachment URLs in PostgreSQL after uploading the file objects. It can be rerun safely; objects are written to the same keys. Local files are left in place until you choose to remove them. After migrating the earlier sample banners, future `npm run db:seed -- --confirm-seed` runs upload the seed banners directly to Supabase Storage.

To run the API and client in containers while both use the shared Supabase database, first create `server/.env` as above, then run this from repository root:

```powershell
docker compose up --build
```

This starts the client at `http://localhost:3000` and API at `http://localhost:5000`; PostgreSQL remains hosted by Supabase.

### Local connection troubleshooting

- `DATABASE_URL is missing`: create `server/.env` from `server/.env.example`.
- `ECONNREFUSED`: check that the network can reach the Supabase pooler host and that the copied URI uses port `5432` for Session pooler.
- `XX000 (ENOTFOUND) tenant/user ... not found`: copy a fresh full URI from **Supabase Dashboard → Connect → Session pooler**. Do not guess or edit the `aws-<index>-<region>` host or `postgres.<project-ref>` username; the pooler index varies by project. Replace only the password placeholder.
- `28P01`: the database password is rejected. Reset it in Supabase, percent-encode reserved characters in the URI, and update local/cloud environment settings.
- `3D000`: the database name in `DATABASE_URL` does not exist.
- API returns a 500: compare the response `requestId` with the API terminal log. Development responses include a safe error code/message; credentials are never logged.
- Browser requests show `localhost:3000/api`: that is expected in Vite development after the proxy change; Vite forwards it to port `5000`. Restart `npm run dev` in `client` after changing the Vite config. In production, set build variable `VITE_API_BASE_URL` to the deployed API URL ending in `/api`.

## API

All application routes are under `/api`; `/health` checks database connectivity.

- `POST /auth/register`, `POST /auth/login`, `GET/PATCH /auth/me`, `PATCH /auth/me/password`, `POST /auth/forgot-password`, `POST /auth/reset-password`
- `POST /payments/stripe/webhook`, `GET /payments/:id`
- `GET /events`, `GET /events/:id`, organizer `POST /events`, `PUT /events/:id`, `POST /events/:id/cancel`, `DELETE /events/:id` (permanent deletion only when there are no registrations)
- `POST /uploads/avatar` and `DELETE /auth/me/avatar`
- organizer `POST /uploads` with multipart form field `file` (JPG, PNG, WEBP, or AVIF; max 8 MB)
- organizer `POST /uploads/attachments` with multipart form field `file` (PDF, DOCX, PPTX, XLSX, or ZIP; max 20 MB)
- attendee `POST /events/:id/register`, `GET /registrations/my`, `GET /registrations/:id/qr`, `DELETE /registrations/:id`
- organizer `GET /events/:id/registrations` (append `?format=csv` for CSV), `PATCH /registrations/:id/check-in`, `GET /organizer/stats`
- `GET /notifications`, `PATCH /notifications/read-all`, `PATCH /notifications/:id/read`

Protected routes require `Authorization: Bearer <token>`. Registration fields: `attendeeName`, `attendeeEmail`, `attendeePhone`, `ticketCount`, optional `notes`. Event write payload follows the client `EventItem` fields except generated `id`, `createdAt`, and organizer identity.

## Tests

Run the focused API tests with `cd server; npm test`. The current Node.js test covers Stripe Checkout paid-status gating. Validate the client with `cd client; npm run build` and `npm run lint`; the project does not yet have a comprehensive automated regression or browser end-to-end suite.

## Cloud deployment

The application is currently deployed on Render. The frontend is `https://dtdm-1-2z61.onrender.com` and the API is `https://dtdm-ky3s.onrender.com`; the API base used by the client is `https://dtdm-ky3s.onrender.com/api`. The API health check reports the configured Supabase database and storage modes. Keep these origins in sync with the Render service settings if either service URL changes.

To reproduce the deployment, run `server/` as a Docker web service with `/health` as the health-check path. Set `NODE_ENV=production`, the Supabase Session Pooler `DATABASE_URL`, `DATABASE_SSL=true`, a random `JWT_SECRET` of at least 32 bytes, `CLIENT_URL=https://dtdm-1-2z61.onrender.com`, and `CORS_ORIGINS=https://dtdm-1-2z61.onrender.com`. Set `STORAGE_DRIVER=supabase` and the S3-compatible Supabase Storage variables listed above. For email, configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, and `EMAIL_FROM` on a host that permits outbound SMTP connections. Render Free web services block outbound SMTP ports, so password-reset and transactional email require local execution or a hosting plan/provider that permits SMTP. For paid events, configure the Stripe test or live secret key and the signing secret for the deployed webhook endpoint. Never reuse a local Stripe CLI webhook secret in Render.

Deploy `client/` as a Render Static Site with root `client`, build command `npm ci && npm run build`, publish directory `dist`, and build variable `VITE_API_BASE_URL=https://dtdm-ky3s.onrender.com/api`. Configure the static site to rewrite unknown routes to `/index.html`. Never place database URLs, storage keys, Stripe secrets, SMTP passwords, or JWT secrets in client variables.

After a configuration change, verify the Render API health endpoint and public events endpoint, then test authenticated event creation, SMTP delivery, and a Stripe test-mode booking using authorized test accounts. The health endpoint confirms database connectivity but does not confirm email delivery or a successful Stripe transaction. Do not use real card details for test-mode verification.
