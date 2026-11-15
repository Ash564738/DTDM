import 'dotenv/config';
import pg from 'pg';

const { Pool } = pg;
if (!process.env.DATABASE_URL) {
  console.error('[db-check] DATABASE_URL is missing. Copy server/.env.example to server/.env and paste the full current URI from Supabase Dashboard → Connect → Session pooler.');
  process.exit(1);
}

let config;
try { config = new URL(process.env.DATABASE_URL); }
catch { console.error('[db-check] DATABASE_URL is not a valid PostgreSQL URL. Expected postgres://user:password@host:5432/database.'); process.exit(1); }

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  connectionTimeoutMillis: 5000,
  max: 1,
});

try {
  const { rows } = await pool.query('SELECT current_database() AS database, current_user AS user, version() AS version');
  const info = rows[0];
  const tables = await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename");
  const schema = await pool.query(`SELECT to_regclass('public.profiles') IS NOT NULL AS profiles,
    to_regclass('public.event_speakers') IS NOT NULL AS speakers,
    to_regclass('public.event_schedules') IS NOT NULL AS schedules,
    to_regclass('public.users') IS NOT NULL AS users,
    to_regclass('public.eventflow_api_migrations') IS NOT NULL AS migrations`);
  console.log('[db-check] Connection successful');
  console.log(`  host: ${config.hostname}:${config.port || 5432}`);
  console.log(`  database: ${info.database}`);
  console.log(`  user: ${info.user}`);
  console.log(`  PostgreSQL: ${info.version.split(' ').slice(0, 2).join(' ')}`);
  console.log(`  public tables: ${tables.rows.map(row => row.tablename).join(', ') || '(none yet; API startup creates the schema)'}`);
  const documentedSupabaseSchema = schema.rows[0].profiles && schema.rows[0].speakers && schema.rows[0].schedules;
  if (documentedSupabaseSchema) {
    if (!schema.rows[0].migrations) console.log('  schema mode: Supabase schema detected; API startup will apply the compatibility migration.');
    else {
      const applied = await pool.query("SELECT 1 FROM public.eventflow_api_migrations WHERE version='001-supabase-compat'");
      console.log(`  schema mode: Supabase (${applied.rowCount ? 'API migration applied' : 'API migration pending; start the API to apply it'})`);
    }
  } else {
    console.log(`  schema mode: ${schema.rows[0].users ? 'EventFlow local schema' : 'uninitialized PostgreSQL schema'}`);
  }
} catch (error) {
  console.error('[db-check] Connection failed');
  console.error(`  host: ${config.hostname}:${config.port || 5432}`);
  console.error(`  database: ${decodeURIComponent(config.pathname.slice(1)) || '(not specified)'}`);
  console.error(`  code: ${error.code || 'unknown'}`);
  console.error(`  reason: ${error.message || error.cause?.message || `${error.address || config.hostname}:${error.port || config.port || 5432} (${error.syscall || 'connection failed'})`}`);
  if (error.code === 'ECONNREFUSED') console.error('  fix: Check network access to the Supabase Session pooler host and port 5432.');
  else if (error.code === 'ENOTFOUND') console.error('  fix: Check the database hostname in the current Supabase Session pooler URI.');
  else if (error.code === '28P01') console.error('  fix: Check the PostgreSQL username/password copied from Supabase Connect.');
  else if (error.code === '3D000') console.error('  fix: Check the database name in DATABASE_URL.');
  else if (error.code === 'XX000' && /tenant\/user/i.test(error.message || '')) console.error('  fix: In Supabase Dashboard → Connect, copy the entire current Session pooler URI. Do not guess or edit aws-<index>-<region> or the username; pooler indexes vary. Replace only the password placeholder, then retry.');
  else console.error('  fix: Verify the PostgreSQL service is running and DATABASE_URL / DATABASE_SSL match its connection settings.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
