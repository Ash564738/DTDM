import 'dotenv/config';
import pg from 'pg';

if (process.env.NODE_ENV === 'production') {
  console.error('[reset-db] Refusing to reset a production database.');
  process.exit(1);
}
if (!process.argv.includes('--confirm-reset')) {
  console.error('[reset-db] This permanently deletes EventFlow data, including users, events, tickets, payments, notifications, and profiles.');
  console.error('[reset-db] Re-run with NODE_ENV=development and --confirm-reset only when this is intentional.');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('[reset-db] DATABASE_URL is missing.');
  process.exit(1);
}

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});
try {
  await pool.query('TRUNCATE TABLE public.payment_sessions, public.password_reset_tokens, public.notifications, public.registrations, public.events, public.users RESTART IDENTITY CASCADE');
  console.log('[reset-db] EventFlow database data was deleted. Run npm run dev once, then npm run db:seed -- --confirm-seed if sample data is needed.');
} catch (error) {
  console.error(`[reset-db] ${error.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
