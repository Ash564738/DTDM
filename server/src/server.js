import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import QRCode from 'qrcode';
import rateLimit from 'express-rate-limit';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join, dirname, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import multer from 'multer';
import nodemailer from 'nodemailer';
import Stripe from 'stripe';
import { createStorage } from './storage.js';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import { isStripeSessionPaid } from './stripe-payment.js';

const { Pool } = pg;
let databaseMode = 'eventflow';
const required = ['DATABASE_URL', 'JWT_SECRET'];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`[startup] ${key} is missing. Copy server/.env.example to server/.env, then add the current Supabase Session pooler URI. Run npm run db:check before npm run dev.`);
    process.exit(1);
  }
}
let databaseUrl;
try {
  databaseUrl = new URL(process.env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) throw new Error('Unsupported protocol');
} catch {
  console.error('[startup] DATABASE_URL is not a valid PostgreSQL URL. Expected postgres://user:password@host:5432/database.');
  process.exit(1);
}
if (!databaseUrl.hostname.endsWith('.supabase.co') && !databaseUrl.hostname.endsWith('.pooler.supabase.com')) {
  console.error('[startup] DATABASE_URL must point to the shared Supabase PostgreSQL instance; local or non-Supabase databases are not supported.');
  process.exit(1);
}
const databaseAddress = `${databaseUrl.hostname}:${databaseUrl.port || 5432}/${databaseUrl.pathname.slice(1)}`;
if (process.env.NODE_ENV === 'production' && process.env.JWT_SECRET.length < 32) {
  console.error('[startup] JWT_SECRET must contain at least 32 characters in production.');
  process.exit(1);
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined, max: Number(process.env.DB_POOL_SIZE || 10), idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000 });
pool.on('error', error => console.error(JSON.stringify({ level: 'error', component: 'postgres-pool', code: error.code || 'unknown', message: error.message })));
const app = express();
const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const fail = (status, message) => Object.assign(new Error(message),{status});
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY) : null;
const clientUrl = (process.env.CLIENT_URL || 'http://localhost:3000').replace(/\/$/,'');
if (process.env.NODE_ENV === 'production') {
 try {
  const parsedClientUrl = new URL(clientUrl);
  if (!['http:', 'https:'].includes(parsedClientUrl.protocol) || /localhost|127\.0\.0\.1/.test(parsedClientUrl.hostname)) throw new Error();
 } catch {
  console.error('[startup] CLIENT_URL must be the public frontend URL in production.');
  process.exit(1);
 }
}
const resendApiKey=process.env.RESEND_API_KEY;
const emailProvider=process.env.EMAIL_PROVIDER||(resendApiKey?'resend':'smtp');
if(!['smtp','resend'].includes(emailProvider)){console.error('[startup] EMAIL_PROVIDER must be smtp or resend.');process.exit(1);}
const mailTransport = emailProvider==='smtp'&&process.env.SMTP_HOST ? nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||587),secure:process.env.SMTP_SECURE==='true',auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD}:undefined,connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000}) : null;
const mailFrom = process.env.EMAIL_FROM || process.env.SMTP_USER;
const emailConfigured=Boolean(mailFrom&&(emailProvider==='resend'?resendApiKey:mailTransport));
async function sendEmail({to,subject,text,html}){
 if(!emailConfigured){console.warn(JSON.stringify({level:'warn',component:'email',message:'Email delivery is not configured; email was not sent',to,subject,provider:emailProvider}));return false;}
 if(emailProvider==='resend'){
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${resendApiKey}`,'Content-Type':'application/json'},body:JSON.stringify({from:mailFrom,to:[to],subject,text,html}),signal:AbortSignal.timeout(10000)});
  if(!response.ok){
   let detail='';
   try{const body=await response.json();detail=typeof body.message==='string'?body.message:'';}catch{}
   throw new Error(`Resend API rejected email (HTTP ${response.status})${detail?`: ${detail}`:''}`);
  }
  return true;
 }
 await mailTransport.sendMail({from:mailFrom,to,subject,text,html});
 return true;
}
const storageDriver=process.env.STORAGE_DRIVER||(process.env.DATABASE_URL?.includes('supabase')?'supabase':'local');
const uploadDirectory=resolve(process.env.UPLOAD_DIR||'uploads');
let objectStorage=null;
if(!['local','s3','supabase'].includes(storageDriver)){console.error('[startup] STORAGE_DRIVER must be supabase (recommended), s3, or local.');process.exit(1);}
if(storageDriver==='supabase'||storageDriver==='s3'){
 try{objectStorage=createStorage({required:storageDriver==='s3'||process.env.NODE_ENV==='production'});if(!objectStorage)console.warn('[startup] Supabase Storage is not configured; event browsing works, but uploads return 503 until the Storage credentials are added to server/.env.');}catch(error){console.error(`[startup] ${error.message}`);process.exit(1);}
}
if(process.env.NODE_ENV==='production'&&storageDriver==='local'&&process.env.ALLOW_LOCAL_UPLOADS!=='true'){console.error('[startup] Production file storage must use Supabase Storage (STORAGE_DRIVER=supabase) or an explicitly configured S3 bucket.');process.exit(1);}
const imageUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:8*1024*1024,files:1},fileFilter:(req,file,cb)=>['image/jpeg','image/png','image/webp','image/avif'].includes(file.mimetype)?cb(null,true):cb(Object.assign(new Error('Only JPG, PNG, WEBP, and AVIF images are allowed.'),{status:400}))});
const allowedAttachmentTypes={'.pdf':'application/pdf','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.zip':'application/zip'};
const attachmentUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:20*1024*1024,files:1},fileFilter:(req,file,cb)=>allowedAttachmentTypes[extname(file.originalname).toLowerCase()]?cb(null,true):cb(Object.assign(new Error('Allowed attachments: PDF, DOCX, PPTX, XLSX, or ZIP.'),{status:400}))});
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many authentication attempts. Try again later.' } });
app.disable('x-powered-by');
app.use((req,res,next)=>{req.requestId=req.headers['x-request-id']?.toString().slice(0,100)||randomUUID();res.setHeader('X-Request-ID',req.requestId);const started=Date.now();res.on('finish',()=>console.log(JSON.stringify({level:'info',requestId:req.requestId,method:req.method,path:req.originalUrl,status:res.statusCode,durationMs:Date.now()-started})));next();});
app.use(helmet());
const origins = (process.env.CORS_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean);
app.use(cors({ origin(origin, cb) { if (!origin || origins.includes('*') || origins.includes(origin)) return cb(null, true); cb(new Error('Origin not allowed by CORS')); } }));
app.post('/api/payments/stripe/webhook', express.raw({ type: 'application/json' }), asyncRoute(async(req,res)=>{
 if(!stripe||!process.env.STRIPE_WEBHOOK_SECRET)throw fail(503,'Stripe payments are not configured on the server.');
 let event;
 try { event=stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET); } catch { throw fail(400,'Invalid Stripe webhook signature.'); }
 if(event.type==='checkout.session.completed'||event.type==='checkout.session.async_payment_succeeded'){
  const session=event.data.object;
  const paymentId=session.metadata?.paymentId;
  if(paymentId&&isStripeSessionPaid(session))await completeStripePayment(paymentId,session.id);
 }else if(event.type==='checkout.session.expired'){
  const session=event.data.object;
  await pool.query("UPDATE payment_sessions SET status='expired' WHERE stripe_session_id=$1 AND status='pending'",[session.id]);
 }else if(event.type==='checkout.session.async_payment_failed'){
  const session=event.data.object;
  await pool.query("UPDATE payment_sessions SET status='failed' WHERE stripe_session_id=$1 AND status='pending'",[session.id]);
 }
 res.json({received:true});
}));
app.use(express.json({ limit: '1mb' }));
app.use('/api',(req,res,next)=>{res.setHeader('Cache-Control','no-store');next();});
if(storageDriver==='local')app.use('/uploads',(req,res,next)=>{res.setHeader('Cross-Origin-Resource-Policy','cross-origin');next();},express.static(uploadDirectory,{maxAge:'7d',immutable:true,fallthrough:false}));

const userSelect = `id,name,email,role,avatar,avatar_key,email_verified_at,organization`;
const eventFields = ['title','slug','shortDescription','description','category','bannerUrl','locationType','venueName','address','onlineLink','startDate','endDate','ticketPrice','currency','totalSeats','status','tags','speakers','schedule'];
const toUser = r => ({ id:r.id, name:r.name, email:r.email, role:r.role, avatar:r.avatar || undefined, organization:r.organization || undefined, emailVerified: Boolean(r.email_verified_at) });
function asJsonArray(value){if(Array.isArray(value))return value;if(typeof value==='string'){try{return asJsonArray(JSON.parse(value));}catch{return [];}}if(value&&typeof value==='object'){if(Array.isArray(value.items))return value.items;const keys=Object.keys(value);if(keys.length&&keys.every(key=>/^\d+$/.test(key)))return keys.sort((a,b)=>Number(a)-Number(b)).map(key=>value[key]);if('name'in value||'time'in value||'title'in value)return [value];}return [];}
const toEvent = r => ({ id:r.id, title:r.title, slug:r.slug, shortDescription:r.short_description, description:r.description, category:r.category, bannerUrl:r.banner_url, organizerId:r.organizer_id, organizerName:r.organizer_name, organizerEmail:r.organizer_email, locationType:r.location_type, venueName:r.venue_name || undefined, address:r.address || undefined, onlineLink:r.online_link || undefined, startDate:r.start_date, endDate:r.end_date, ticketPrice:Number(r.ticket_price), currency:r.currency, totalSeats:r.total_seats, availableSeats:r.available_seats, status:r.status, tags:r.tags || [], speakers:asJsonArray(r.speakers), schedule:asJsonArray(r.schedule), attachments:asJsonArray(r.attachments), createdAt:r.created_at });
const toReg = r => ({ id:r.id, ticketCode:r.ticket_code, eventId:r.event_id, eventTitle:r.event_title, eventBanner:r.event_banner, eventDate:r.event_date, eventLocation:r.event_location, userId:r.user_id, attendeeName:r.attendee_name, attendeeEmail:r.attendee_email, attendeePhone:r.attendee_phone, ticketCount:r.ticket_count, totalAmount:Number(r.total_amount), currency:r.currency, status:r.status, paymentStatus:r.payment_status, isCheckedIn:r.is_checked_in, registeredAt:r.registered_at, notes:r.notes || undefined });
const localEventSql = `SELECT e.*, u.name organizer_name, u.email organizer_email FROM events e JOIN users u ON u.id=e.organizer_id`;
const supabaseEventSql = `SELECT e.*,u.name organizer_name,u.email organizer_email,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'role',s.role,'company',s.company,'avatar',s.avatar_url) ORDER BY s.display_order,s.id) FROM event_speakers s WHERE s.event_id=e.id),'[]'::jsonb) speakers,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('time',a.time_slot,'title',a.title,'description',a.description) ORDER BY a.display_order,a.id) FROM event_schedules a WHERE a.event_id=e.id),'[]'::jsonb) schedule
 FROM events e JOIN users u ON u.id=e.organizer_id`;
const eventSql = () => databaseMode === 'supabase' ? supabaseEventSql : localEventSql;
const regSql = `SELECT r.*,e.title event_title,e.banner_url event_banner,e.start_date event_date, CASE WHEN e.location_type='venue' THEN COALESCE(e.venue_name,e.address,'Venue') ELSE 'Online Event' END event_location FROM registrations r JOIN events e ON e.id=r.event_id`;

async function initDb() {
 const discovery=await pool.query(`SELECT to_regclass('public.profiles') IS NOT NULL AS has_profiles,to_regclass('public.event_speakers') IS NOT NULL AS has_speakers,to_regclass('public.event_schedules') IS NOT NULL AS has_schedules,to_regclass('public.users') IS NOT NULL AS has_users`);
 const schema=discovery.rows[0];
 if(schema.has_profiles&&schema.has_speakers&&schema.has_schedules){
  databaseMode='supabase';
  const migrationClient=await pool.connect();
  try{
   await migrationClient.query('BEGIN');
   await migrationClient.query('CREATE TABLE IF NOT EXISTS public.eventflow_api_migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())');
   for(const version of ['001-supabase-compat','002-lock-private-tables','003-account-lifecycle','004-stripe-checkout']){
    const applied=await migrationClient.query('SELECT 1 FROM public.eventflow_api_migrations WHERE version=$1',[version]);
    if(applied.rowCount)continue;
    const migrationPath=resolve(dirname(fileURLToPath(import.meta.url)),`../migrations/${version}.sql`);
    await migrationClient.query(await readFile(migrationPath,'utf8'));
    await migrationClient.query('INSERT INTO public.eventflow_api_migrations(version) VALUES($1)',[version]);
   }
   await migrationClient.query('COMMIT');
   return;
  }catch(error){await migrationClient.query('ROLLBACK');throw error;}finally{migrationClient.release();}
 }
 databaseMode='eventflow';
 await pool.query(` CREATE TABLE IF NOT EXISTS users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, email text NOT NULL UNIQUE, password_hash text NOT NULL, role text NOT NULL CHECK(role IN ('attendee','organizer')), avatar text, avatar_key text, email_verified_at timestamptz, organization text, created_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, slug text NOT NULL UNIQUE, short_description text NOT NULL, description text NOT NULL, category text NOT NULL, banner_url text NOT NULL, organizer_id uuid NOT NULL REFERENCES users(id), location_type text NOT NULL CHECK(location_type IN ('venue','online')), venue_name text, address text, online_link text, start_date timestamptz NOT NULL, end_date timestamptz NOT NULL, ticket_price numeric(12,2) NOT NULL DEFAULT 0 CHECK(ticket_price>=0), currency text NOT NULL DEFAULT 'USD', total_seats integer NOT NULL CHECK(total_seats>0), available_seats integer NOT NULL CHECK(available_seats>=0), status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','completed','cancelled')), tags text[] NOT NULL DEFAULT '{}', speakers jsonb NOT NULL DEFAULT '[]', schedule jsonb NOT NULL DEFAULT '[]', attachments jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now(), CHECK(end_date>start_date), CHECK(available_seats<=total_seats));
 ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_key text;
 ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
 ALTER TABLE events ADD COLUMN IF NOT EXISTS attachments jsonb NOT NULL DEFAULT '[]';
 CREATE INDEX IF NOT EXISTS events_public_idx ON events(status,start_date); CREATE INDEX IF NOT EXISTS events_organizer_idx ON events(organizer_id);
 CREATE TABLE IF NOT EXISTS registrations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ticket_code text NOT NULL UNIQUE, event_id uuid NOT NULL REFERENCES events(id), user_id uuid NOT NULL REFERENCES users(id), attendee_name text NOT NULL, attendee_email text NOT NULL, attendee_phone text NOT NULL DEFAULT '', ticket_count integer NOT NULL CHECK(ticket_count>0), total_amount numeric(12,2) NOT NULL, currency text NOT NULL, status text NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed','cancelled')), payment_status text NOT NULL DEFAULT 'not_required' CHECK(payment_status IN ('not_required','pending','paid','failed','refunded')), is_checked_in boolean NOT NULL DEFAULT false, registered_at timestamptz NOT NULL DEFAULT now(), notes text); CREATE INDEX IF NOT EXISTS registrations_user_idx ON registrations(user_id,registered_at DESC); CREATE INDEX IF NOT EXISTS registrations_event_idx ON registrations(event_id);
 ALTER TABLE registrations ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'not_required';
 CREATE TABLE IF NOT EXISTS password_reset_tokens (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS payment_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stripe_session_id text NOT NULL UNIQUE, event_id uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, attendee_name text NOT NULL, attendee_email text NOT NULL, attendee_phone text NOT NULL DEFAULT '', ticket_count integer NOT NULL CHECK(ticket_count>0), notes text, total_amount numeric(12,2) NOT NULL, currency text NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','expired','failed')), registration_id uuid, created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz);
 CREATE TABLE IF NOT EXISTS notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, type text NOT NULL, title text NOT NULL, message text NOT NULL, entity_type text, entity_id uuid, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()); CREATE INDEX IF NOT EXISTS notifications_inbox_idx ON notifications(user_id,created_at DESC);`);
 const legacy=await pool.query("SELECT id,speakers,schedule FROM events WHERE jsonb_typeof(speakers)<>'array' OR jsonb_typeof(schedule)<>'array'");
 for(const row of legacy.rows)await pool.query('UPDATE events SET speakers=$1::jsonb,schedule=$2::jsonb WHERE id=$3',[JSON.stringify(asJsonArray(row.speakers)),JSON.stringify(asJsonArray(row.schedule)),row.id]);
}
function auth(req,res,next) { const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,''); if(!token) return next(fail(401,'Authentication required')); try { req.user=jwt.verify(token,process.env.JWT_SECRET); next(); } catch { next(fail(401,'Session expired; sign in again')); } }
function optionalAuth(req,res,next) { const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,''); if(token){try{req.user=jwt.verify(token,process.env.JWT_SECRET);}catch{}} next(); }
const role = r => (req,res,next) => req.user?.role===r ? next() : next(fail(403,'Insufficient permissions'));
const attachmentSchema=z.object({name:z.string().min(1).max(180),url:z.string().url(),key:z.string().min(1).max(500),size:z.number().int().positive().max(20*1024*1024),mimeType:z.string().min(3).max(120)});
const eventSchema=z.object({title:z.string().trim().min(3).max(160),slug:z.string().trim().min(3).max(180).optional(),shortDescription:z.string().trim().min(5).max(300),description:z.string().trim().min(10).max(20000),category:z.string().min(1).max(80),bannerUrl:z.string().url().optional(),locationType:z.enum(['venue','online']),venueName:z.string().max(200).optional().nullable(),address:z.string().max(500).optional().nullable(),onlineLink:z.string().url().optional().or(z.literal('')).nullable(),startDate:z.coerce.date(),endDate:z.coerce.date(),ticketPrice:z.coerce.number().min(0),currency:z.string().length(3).default('USD'),totalSeats:z.coerce.number().int().min(1).max(1000000),status:z.enum(['draft','published','completed','cancelled']).default('draft'),tags:z.array(z.string().max(60)).default([]),speakers:z.array(z.any()).default([]),schedule:z.array(z.any()).default([]),attachments:z.array(attachmentSchema).max(20).default([])}).refine(x=>x.endDate>x.startDate,{message:'End date must be after start date'});
function slugify(s){return s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,170)||randomUUID();}
function defaultBannerUrl(category,title='EventFlow Event'){
 const palette={Technology:['#312e81','#4f46e5'], 'Music & Concerts':['#7c2d12','#ea580c'], 'Business & Networking':['#164e63','#0891b2'], 'Workshops & Education':['#14532d','#16a34a'], 'Sports & Fitness':['#713f12','#ca8a04'], 'Arts & Culture':['#581c87','#c026d3']};
 const [from,to]=palette[category]||['#334155','#6366f1'];
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 500"><defs><linearGradient id="g" x1="0" x2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="1200" height="500" fill="url(#g)"/><circle cx="1020" cy="80" r="220" fill="white" opacity=".12"/><circle cx="180" cy="470" r="260" fill="white" opacity=".08"/><text x="70" y="270" fill="white" font-family="Arial,sans-serif" font-size="54" font-weight="700">${String(title).replace(/[&<>"]/g,'').slice(0,34)}</text><text x="72" y="330" fill="white" opacity=".8" font-family="Arial,sans-serif" font-size="24">EventFlow · ${category}</text></svg>`;
 return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
async function expireEvents(){await pool.query("UPDATE events SET status='completed' WHERE status='published' AND end_date<=now()");}
async function saveEventProgram(client,eventId,speakers,schedule){
 if(databaseMode!=='supabase')return;
 await client.query('DELETE FROM event_speakers WHERE event_id=$1',[eventId]);
 await client.query('DELETE FROM event_schedules WHERE event_id=$1',[eventId]);
 for(const [index,speaker] of speakers.entries()){
  if(!speaker.name?.trim())continue;
  const id=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(speaker.id||'')?speaker.id:null;
  await client.query('INSERT INTO event_speakers(id,event_id,name,role,company,avatar_url,display_order) VALUES(COALESCE($1::uuid,gen_random_uuid()),$2,$3,$4,$5,$6,$7)',[id,eventId,speaker.name.trim(),speaker.role||'',speaker.company||'',speaker.avatar||'',index]);
 }
 for(const [index,item] of schedule.entries()){
  if(!item.title?.trim())continue;
  await client.query('INSERT INTO event_schedules(event_id,time_slot,title,description,display_order) VALUES($1,$2,$3,$4,$5)',[eventId,String(item.time||''),item.title.trim(),item.description||null,index]);
 }
}
async function addNotification(client,userId,type,title,message,entityType,entityId){await client.query('INSERT INTO notifications(user_id,type,title,message,entity_type,entity_id) VALUES($1,$2,$3,$4,$5,$6)',[userId,type,title,message,entityType,entityId]);}
async function removeEventObjects(event){
 if(!objectStorage)return;
 const attachments=asJsonArray(event.attachments);
 const publicPrefix=process.env.S3_PUBLIC_BASE_URL?.replace(/\/$/,'');
 const bannerKey=publicPrefix&&event.banner_url?.startsWith(`${publicPrefix}/`) ? event.banner_url.slice(publicPrefix.length+1).split('/').map(decodeURIComponent).join('/') : null;
 const keys=[bannerKey,...attachments.map(item=>item.key)].filter(Boolean);
 for(const key of keys){try{await objectStorage.remove(key);}catch(error){console.error(JSON.stringify({level:'warn',component:'storage',message:'Unable to remove event object',key,error:error.message}));}}
}
async function completeStripePayment(paymentId,stripeSessionId){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const payment=(await client.query('SELECT * FROM payment_sessions WHERE id=$1 AND stripe_session_id=$2 FOR UPDATE',[paymentId,stripeSessionId])).rows[0];
  if(!payment||payment.status==='paid'){await client.query('COMMIT');return;}
  const event=(await client.query("SELECT * FROM events WHERE id=$1 AND status='published' FOR UPDATE",[payment.event_id])).rows[0];
  if(!event||new Date(event.end_date)<=new Date()||event.available_seats<payment.ticket_count){
   await client.query("UPDATE payment_sessions SET status='failed' WHERE id=$1",[payment.id]);
   await client.query('COMMIT');
    if(stripe&&stripeSessionId){const stripeSession=await stripe.checkout.sessions.retrieve(stripeSessionId);if(typeof stripeSession.payment_intent==='string')await stripe.refunds.create({payment_intent:stripeSession.payment_intent}).catch(error=>console.error(JSON.stringify({level:'error',component:'stripe',message:'Unable to refund unavailable booking',error:error.message})));}
   return;
  }
  const code=`EF-${randomBytes(12).toString('hex').toUpperCase()}`;
  const registration=(await client.query(`INSERT INTO registrations(ticket_code,event_id,user_id,attendee_name,attendee_email,attendee_phone,ticket_count,total_amount,currency,payment_status,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'paid',$10) RETURNING *`,[code,event.id,payment.user_id,payment.attendee_name,payment.attendee_email,payment.attendee_phone,payment.ticket_count,payment.total_amount,payment.currency,payment.notes])).rows[0];
  await client.query('UPDATE events SET available_seats=available_seats-$1 WHERE id=$2',[payment.ticket_count,event.id]);
  await client.query("UPDATE payment_sessions SET status='paid',registration_id=$1,completed_at=now() WHERE id=$2",[registration.id,payment.id]);
  await addNotification(client,payment.user_id,'registration_confirmed','Registration confirmed',`Your paid registration for ${event.title} is confirmed.`,'registration',registration.id);
  await addNotification(client,event.organizer_id,'new_registration','New registration',`${payment.attendee_name} booked ${payment.ticket_count} paid ticket(s) for ${event.title}.`,'event',event.id);
  await client.query('COMMIT');
  void sendEmail({to:payment.attendee_email,subject:`Registration confirmed: ${event.title}`,text:`Your paid registration for ${event.title} is confirmed. Ticket code: ${code}`,html:`<p>Your paid registration for <strong>${event.title}</strong> is confirmed.</p><p>Ticket code: <strong>${code}</strong></p>`}).catch(error=>console.error(JSON.stringify({level:'warn',component:'email',message:'Unable to send paid registration email',error:error.message})));
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
const uploadLimiter=rateLimit({windowMs:60*60*1000,limit:30,standardHeaders:'draft-7',legacyHeaders:false,message:{error:'Upload limit reached. Try again later.'}});
app.get('/health',asyncRoute(async(req,res)=>{const {rows}=await pool.query('SELECT current_database() AS database');res.json({status:'ok',database:'connected',databaseName:rows[0].database,databaseMode,storageMode:storageDriver,storageConfigured:storageDriver==='local'||Boolean(objectStorage)});}));
app.post('/api/uploads',auth,role('organizer'),uploadLimiter,imageUpload.single('file'),asyncRoute(async(req,res)=>{
 if(!req.file)throw fail(400,'Choose an image file to upload.');
 const detected=await fileTypeFromBuffer(req.file.buffer);
 if(!detected||!['image/jpeg','image/png','image/webp','image/avif'].includes(detected.mime))throw fail(415,'The uploaded file is not a supported image.');
 const extensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif'};
 const extension=extensions[detected.mime];
 const key=`events/${req.user.sub}/${randomUUID()}.${extension}`;
 let url;
 if(storageDriver==='supabase'&&!objectStorage)throw fail(503,'Supabase Storage is not configured. Add the S3 endpoint, region, bucket, and server keys from Supabase Storage to server/.env, then restart the API.');
 if(objectStorage){
   url=await objectStorage.put(key,req.file.buffer,detected.mime);
 }else{
   const filePath=join(uploadDirectory,key);
   await mkdir(dirname(filePath),{recursive:true});
   await writeFile(filePath,req.file.buffer,{flag:'wx'});
   const apiBase=(process.env.PUBLIC_API_URL||`http://localhost:${process.env.PORT||5000}`).replace(/\/$/,'');
   url=`${apiBase}/uploads/${key}`;
 }
 res.status(201).json({url,key,size:req.file.size,mimeType:detected.mime});
}));
app.post('/api/uploads/attachments',auth,role('organizer'),uploadLimiter,attachmentUpload.single('file'),asyncRoute(async(req,res)=>{
 if(!req.file)throw fail(400,'Choose a document to upload.');
 const extension=extname(req.file.originalname).toLowerCase();
 const detected=await fileTypeFromBuffer(req.file.buffer);
 const valid=detected?.mime===allowedAttachmentTypes[extension];
 if(!valid)throw fail(415,'The file content does not match a supported PDF, Office document, or ZIP attachment.');
 const safeName=basename(req.file.originalname).replace(/[^a-zA-Z0-9._-]/g,'-').slice(-120)||`attachment${extension}`;
 const mimeType=allowedAttachmentTypes[extension];
 const key=`event-attachments/${req.user.sub}/${randomUUID()}-${safeName}`;
 let url;
 if(storageDriver==='supabase'&&!objectStorage)throw fail(503,'Supabase Storage is not configured. Add the S3 endpoint, region, bucket, and server keys from Supabase Storage to server/.env, then restart the API.');
 if(objectStorage){
  url=await objectStorage.put(key,req.file.buffer,mimeType);
 }else{
  const filePath=join(uploadDirectory,key);await mkdir(dirname(filePath),{recursive:true});await writeFile(filePath,req.file.buffer,{flag:'wx'});
  const apiBase=(process.env.PUBLIC_API_URL||`http://localhost:${process.env.PORT||5000}`).replace(/\/$/,'');url=`${apiBase}/uploads/${key}`;
 }
 res.status(201).json({name:basename(req.file.originalname),url,key,size:req.file.size,mimeType});
}));
app.post('/api/uploads/avatar',auth,uploadLimiter,imageUpload.single('file'),asyncRoute(async(req,res)=>{
 if(!req.file)throw fail(400,'Choose an avatar image to upload.');
 const detected=await fileTypeFromBuffer(req.file.buffer);
 if(!detected||!['image/jpeg','image/png','image/webp','image/avif'].includes(detected.mime))throw fail(415,'The uploaded file is not a supported image.');
 const extension={ 'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif' }[detected.mime];
 const key=`avatars/${req.user.sub}/${randomUUID()}.${extension}`;
 if(storageDriver==='supabase'&&!objectStorage)throw fail(503,'Supabase Storage is not configured.');
 const url=objectStorage?await objectStorage.put(key,req.file.buffer,detected.mime):null;
 if(!url)throw fail(503,'Avatar storage is not configured.');
 const current=(await pool.query('SELECT avatar_key FROM users WHERE id=$1',[req.user.sub])).rows[0];
 await pool.query('UPDATE users SET avatar=$1,avatar_key=$2 WHERE id=$3',[url,key,req.user.sub]);
 if(databaseMode==='supabase')await pool.query('UPDATE profiles SET avatar_url=$1 WHERE id=$2',[url,req.user.sub]);
 if(current?.avatar_key)await objectStorage.remove(current.avatar_key).catch(error=>console.error(JSON.stringify({level:'warn',component:'storage',message:'Unable to remove previous avatar',error:error.message})));
 res.status(201).json({avatar:url});
}));
app.get('/api/notifications',auth,asyncRoute(async(req,res)=>{const {rows}=await pool.query(`SELECT id,type,title,message,entity_type AS "entityType",entity_id AS "entityId",read_at AS "readAt",created_at AS "createdAt" FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`,[req.user.sub]);const unreadCount=rows.filter(row=>!row.readAt).length;res.json({items:rows,unreadCount});}));
app.patch('/api/notifications/read-all',auth,asyncRoute(async(req,res)=>{const {rowCount}=await pool.query('UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL',[req.user.sub]);res.json({updated:rowCount});}));
app.patch('/api/notifications/:id/read',auth,asyncRoute(async(req,res)=>{const {rows}=await pool.query('UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND user_id=$2 RETURNING id,read_at AS "readAt"',[req.params.id,req.user.sub]);if(!rows[0])throw fail(404,'Notification not found');res.json(rows[0]);}));
app.post('/api/auth/register',authLimiter,asyncRoute(async(req,res)=>{const p=z.object({name:z.string().trim().min(2).max(120),email:z.string().email().max(254),password:z.string().min(8).max(128),role:z.enum(['attendee','organizer']),organization:z.string().max(160).optional()}).parse(req.body);const hash=await bcrypt.hash(p.password,12);let result;if(databaseMode==='supabase'){const client=await pool.connect();try{await client.query('BEGIN');const {rows}=await client.query(`INSERT INTO users(name,email,password_hash,role,organization,email_verified_at) VALUES($1,lower($2),$3,$4,$5,now()) RETURNING ${userSelect}`,[p.name,p.email,hash,p.role,p.organization||null]);result=rows[0];await client.query('INSERT INTO profiles(id,email,name,role,organization) VALUES($1,$2,$3,$4::user_role,$5)',[result.id,result.email,result.name,result.role,result.organization]);await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}else{const {rows}=await pool.query(`INSERT INTO users(name,email,password_hash,role,organization,email_verified_at) VALUES($1,lower($2),$3,$4,$5,now()) RETURNING ${userSelect}`,[p.name,p.email,hash,p.role,p.organization||null]);result=rows[0];}const user=toUser(result);res.status(201).json({user,token:jwt.sign({sub:user.id,id:user.id,role:user.role},process.env.JWT_SECRET,{expiresIn:process.env.JWT_EXPIRES_IN||'7d'})});}));
app.post('/api/auth/login',authLimiter,asyncRoute(async(req,res)=>{const p=z.object({email:z.string().email(),password:z.string().min(1)}).parse(req.body);const {rows}=await pool.query(`SELECT ${userSelect},password_hash FROM users WHERE email=lower($1)`,[p.email]);const account=rows[0];let valid=Boolean(account?.password_hash&&await bcrypt.compare(p.password,account.password_hash));if(account&&!valid&&databaseMode==='supabase'){const authUser=await pool.query('SELECT encrypted_password FROM auth.users WHERE id=$1',[account.id]);if(authUser.rows[0]?.encrypted_password&&await bcrypt.compare(p.password,authUser.rows[0].encrypted_password)){const hash=await bcrypt.hash(p.password,12);await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2 AND password_hash IS NULL',[hash,account.id]);account.password_hash=hash;valid=true;}}if(!account||!valid)throw fail(401,'Invalid email or password');const user=toUser(account);res.json({user,token:jwt.sign({sub:user.id,id:user.id,role:user.role},process.env.JWT_SECRET,{expiresIn:process.env.JWT_EXPIRES_IN||'7d'})});}));
app.get('/api/auth/me',auth,asyncRoute(async(req,res)=>{const {rows}=await pool.query(`SELECT ${userSelect} FROM users WHERE id=$1`,[req.user.sub]);if(!rows[0])throw fail(401,'Account no longer exists');res.json(toUser(rows[0]));}));
app.patch('/api/auth/me',auth,asyncRoute(async(req,res)=>{const p=z.object({name:z.string().trim().min(2).max(120).optional(),organization:z.string().trim().max(160).nullable().optional()}).parse(req.body);const {rows}=await pool.query(`UPDATE users SET name=COALESCE($1,name),organization=$2 WHERE id=$3 RETURNING ${userSelect}`,[p.name||null,p.organization??null,req.user.sub]);if(!rows[0])throw fail(404,'Account not found');if(databaseMode==='supabase')await pool.query('UPDATE profiles SET name=$1,organization=$2 WHERE id=$3',[rows[0].name,rows[0].organization,req.user.sub]);res.json(toUser(rows[0]));}));
app.patch('/api/auth/me/password',auth,authLimiter,asyncRoute(async(req,res)=>{const p=z.object({currentPassword:z.string().min(1),newPassword:z.string().min(8).max(128)}).parse(req.body);const account=(await pool.query('SELECT password_hash FROM users WHERE id=$1',[req.user.sub])).rows[0];if(!account?.password_hash||!(await bcrypt.compare(p.currentPassword,account.password_hash)))throw fail(400,'Current password is incorrect.');const hash=await bcrypt.hash(p.newPassword,12);await pool.query('UPDATE users SET password_hash=$1 WHERE id=$2',[hash,req.user.sub]);res.status(204).end();}));
app.delete('/api/auth/me/avatar',auth,asyncRoute(async(req,res)=>{const current=(await pool.query('SELECT avatar_key FROM users WHERE id=$1',[req.user.sub])).rows[0];await pool.query('UPDATE users SET avatar=NULL,avatar_key=NULL WHERE id=$1',[req.user.sub]);if(databaseMode==='supabase')await pool.query('UPDATE profiles SET avatar_url=NULL WHERE id=$1',[req.user.sub]);if(current?.avatar_key&&objectStorage)await objectStorage.remove(current.avatar_key).catch(error=>console.error(JSON.stringify({level:'warn',component:'storage',message:'Unable to remove avatar',error:error.message})));res.status(204).end();}));
app.post('/api/auth/forgot-password',authLimiter,asyncRoute(async(req,res)=>{
 const p=z.object({email:z.string().email()}).parse(req.body);
 if(!emailConfigured)throw fail(503,'Password reset email is not configured on the server.');
 const account=(await pool.query('SELECT id,email,name FROM users WHERE email=lower($1)',[p.email])).rows[0];
 if(account){
  const raw=randomBytes(32).toString('hex');
  const hash=createHash('sha256').update(raw).digest('hex');
  await pool.query(`INSERT INTO password_reset_tokens(user_id,token_hash,expires_at) VALUES($1,$2,now()+interval '30 minutes')`,[account.id,hash]);
  const link=`${clientUrl}/reset-password?token=${raw}`;
  try{
   await sendEmail({to:account.email,subject:'Reset your EventFlow password',text:`Hello ${account.name}, use this link within 30 minutes to reset your password: ${link}`,html:`<p>Hello ${account.name},</p><p><a href="${link}">Reset your EventFlow password</a>. This link expires in 30 minutes.</p>`});
   await pool.query('UPDATE password_reset_tokens SET used_at=now() WHERE user_id=$1 AND token_hash<>$2 AND used_at IS NULL',[account.id,hash]);
   console.info(JSON.stringify({level:'info',component:'email',message:'Password reset email accepted by provider',provider:emailProvider,requestId:req.requestId}));
  }catch(error){await pool.query('UPDATE password_reset_tokens SET used_at=now() WHERE token_hash=$1',[hash]);console.error(JSON.stringify({level:'error',component:'email',message:'Unable to send password reset email',provider:emailProvider,requestId:req.requestId,error:error.message}));}
 }
 res.status(202).json({message:'If an account exists for this email, reset instructions have been requested. Check your inbox and spam folder.'});
}));
app.post('/api/auth/reset-password',authLimiter,asyncRoute(async(req,res)=>{const p=z.object({token:z.string().min(20),newPassword:z.string().min(8).max(128)}).parse(req.body);const hash=createHash('sha256').update(p.token).digest('hex');const account=(await pool.query('SELECT user_id FROM password_reset_tokens WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now()',[hash])).rows[0];if(!account)throw fail(400,'This password reset link is invalid or expired.');const passwordHash=await bcrypt.hash(p.newPassword,12);const client=await pool.connect();try{await client.query('BEGIN');await client.query('UPDATE users SET password_hash=$1 WHERE id=$2',[passwordHash,account.user_id]);await client.query('UPDATE password_reset_tokens SET used_at=now() WHERE token_hash=$1',[hash]);await client.query('COMMIT');}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}res.status(204).end();}));
app.get('/api/events',optionalAuth,asyncRoute(async(req,res)=>{await expireEvents();const vals=[],where=[],requestedStatus=String(req.query.status||'');const validStatus=['draft','published','completed','cancelled'].includes(requestedStatus)?requestedStatus:null; if(req.query.mine==='true'){if(req.user?.role!=='organizer')throw fail(403,'Organizer account required');where.push(`e.organizer_id=$${vals.push(req.user.sub)}`);if(validStatus)where.push(`e.status=$${vals.push(validStatus)}`);}else if(validStatus&&validStatus!=='published'){if(req.user?.role!=='organizer')throw fail(403,'Organizer account required');where.push(`e.organizer_id=$${vals.push(req.user.sub)} AND e.status=$${vals.push(validStatus)}`);}else if(req.user?.role==='organizer')where.push(`(e.status='published' OR e.organizer_id=$${vals.push(req.user.sub)})`);else where.push(`e.status='published'`); if(req.query.category&&req.query.category!=='All')where.push(`e.category=$${vals.push(String(req.query.category))}`);if(req.query.search){const s=`%${String(req.query.search).trim()}%`;const n=vals.push(s);where.push(`(e.title ILIKE $${n} OR e.description ILIKE $${n} OR e.short_description ILIKE $${n} OR $${n}=ANY(e.tags))`);}const {rows}=await pool.query(`${eventSql()} WHERE ${where.join(' AND ')} ORDER BY e.start_date ASC`,vals);res.json(rows.map(toEvent));}));
app.get('/api/events/:id',optionalAuth,asyncRoute(async(req,res)=>{await expireEvents();const {rows}=await pool.query(`${eventSql()} WHERE (e.id::text=$1 OR e.slug=$1) AND (e.status='published' OR e.organizer_id=$2)`,[req.params.id,req.user?.sub||null]);if(!rows[0])throw fail(404,'Event not found');res.json(toEvent(rows[0]));}));
async function insertEvent(client,data,userId){
 const d=eventSchema.parse(data);const slugBase=slugify(d.slug||d.title);let slug=slugBase;
 for(let i=0;;i++){const {rowCount}=await client.query('SELECT 1 FROM events WHERE slug=$1',[slug]);if(!rowCount)break;slug=`${slugBase}-${i+2}`;}
 const values=[d.title,slug,d.shortDescription,d.description,d.category,d.bannerUrl||defaultBannerUrl(d.category,d.title),userId,d.locationType,d.venueName||null,d.address||null,d.locationType==='online'?(d.onlineLink||null):null,d.startDate,d.endDate,d.ticketPrice,d.currency.toUpperCase(),d.totalSeats,d.status,d.tags,JSON.stringify(d.speakers),JSON.stringify(d.schedule),JSON.stringify(d.attachments)];
 const sql=databaseMode==='supabase'
  ? `INSERT INTO events(title,slug,short_description,description,category,banner_url,organizer_id,location_type,venue_name,address,online_link,start_date,end_date,ticket_price,currency,total_seats,available_seats,status,tags,attachments) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16,$17,$18,$19) RETURNING id`
  : `INSERT INTO events(title,slug,short_description,description,category,banner_url,organizer_id,location_type,venue_name,address,online_link,start_date,end_date,ticket_price,currency,total_seats,available_seats,status,tags,speakers,schedule,attachments) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16,$17,$18,$19,$20,$21) RETURNING id`;
 const params=databaseMode==='supabase'?[...values.slice(0,18),values[20]]:values;
 const {rows}=await client.query(sql,params);await saveEventProgram(client,rows[0].id,d.speakers,d.schedule);return rows[0].id;
}
app.post('/api/events',auth,role('organizer'),asyncRoute(async(req,res)=>{const client=await pool.connect();try{await client.query('BEGIN');const id=await insertEvent(client,req.body,req.user.sub);await client.query('COMMIT');const {rows}=await pool.query(`${eventSql()} WHERE e.id=$1`,[id]);res.status(201).json(toEvent(rows[0]));}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}}));
app.put('/api/events/:id',auth,role('organizer'),asyncRoute(async(req,res)=>{const client=await pool.connect();try{await client.query('BEGIN');const old=(await client.query(`${eventSql()} WHERE e.id=$1 AND e.organizer_id=$2 FOR UPDATE OF e`,[req.params.id,req.user.sub])).rows[0];if(!old)throw fail(404,'Event not found');if(old.status==='cancelled')throw fail(409,'Cancelled events cannot be edited. Create a new event instead.');const sold=old.total_seats-old.available_seats;const merged={title:old.title,slug:old.slug,shortDescription:old.short_description,description:old.description,category:old.category,bannerUrl:old.banner_url,locationType:old.location_type,venueName:old.venue_name,address:old.address,onlineLink:old.online_link,startDate:old.start_date,endDate:old.end_date,ticketPrice:old.ticket_price,currency:old.currency,totalSeats:old.total_seats,status:old.status,tags:old.tags,speakers:asJsonArray(old.speakers),schedule:asJsonArray(old.schedule),attachments:asJsonArray(old.attachments),...req.body};const d=eventSchema.parse(merged);if(d.totalSeats<sold)throw fail(409,'Capacity cannot be lower than already sold tickets');const slug=slugify(d.slug);const params=[d.title,slug,d.shortDescription,d.description,d.category,d.bannerUrl,d.locationType,d.venueName||null,d.address||null,d.locationType==='online'?(d.onlineLink||null):null,d.startDate,d.endDate,d.ticketPrice,d.currency.toUpperCase(),d.totalSeats,sold,d.status,d.tags,JSON.stringify(d.attachments),req.params.id];await client.query(`UPDATE events SET title=$1,slug=$2,short_description=$3,description=$4,category=$5,banner_url=$6,location_type=$7,venue_name=$8,address=$9,online_link=$10,start_date=$11,end_date=$12,ticket_price=$13,currency=$14,total_seats=$15,available_seats=$15::integer-$16::integer,status=$17,tags=$18,attachments=$19 WHERE id=$20`,params);if(databaseMode==='supabase')await saveEventProgram(client,req.params.id,d.speakers,d.schedule);else await client.query('UPDATE events SET speakers=$1,schedule=$2 WHERE id=$3',[JSON.stringify(d.speakers),JSON.stringify(d.schedule),req.params.id]);await client.query('COMMIT');const {rows}=await pool.query(`${eventSql()} WHERE e.id=$1`,[req.params.id]);res.json(toEvent(rows[0]));}catch(e){await client.query('ROLLBACK');throw e;}finally{client.release();}}));
app.post('/api/events/:id/cancel',auth,role('organizer'),asyncRoute(async(req,res)=>{const client=await pool.connect();try{await client.query('BEGIN');const event=(await client.query('SELECT id,title,status FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE',[req.params.id,req.user.sub])).rows[0];if(!event)throw fail(404,'Event not found');if(event.status==='completed')throw fail(409,'Completed events cannot be cancelled.');if(event.status!=='cancelled'){await client.query(`INSERT INTO notifications(user_id,type,title,message,entity_type,entity_id) SELECT user_id,'event_cancelled','Event cancelled',$1,'event',$2 FROM registrations WHERE event_id=$2 AND status='confirmed'`,[`This event has been cancelled by its organizer: ${event.title}.`,event.id]);await client.query("UPDATE events SET status='cancelled',available_seats=total_seats WHERE id=$1",[event.id]);await client.query("UPDATE registrations SET status='cancelled',is_checked_in=false WHERE event_id=$1 AND status='confirmed'",[event.id]);}await client.query('COMMIT');res.status(204).end();}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}));
app.delete('/api/events/:id',auth,role('organizer'),asyncRoute(async(req,res)=>{const client=await pool.connect();let event;try{await client.query('BEGIN');event=(await client.query('SELECT id,status,banner_url,attachments FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE',[req.params.id,req.user.sub])).rows[0];if(!event)throw fail(404,'Event not found');const registrations=(await client.query('SELECT COUNT(*)::int AS count FROM registrations WHERE event_id=$1',[event.id])).rows[0].count;if(registrations>0)throw fail(409,'This event has registrations and cannot be permanently deleted. Cancel it instead.');await client.query('DELETE FROM events WHERE id=$1',[event.id]);await client.query('COMMIT');await removeEventObjects(event);res.status(204).end();}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}}));
app.post('/api/events/:id/register',auth,asyncRoute(async(req,res)=>{
 const p=z.object({attendeeName:z.string().trim().min(2).max(120),attendeeEmail:z.string().email(),attendeePhone:z.string().trim().max(40).default(''),ticketCount:z.coerce.number().int().min(1).max(20),notes:z.string().max(1000).optional()}).parse(req.body);
 const event=(await pool.query("SELECT * FROM events WHERE id=$1 AND status='published'",[req.params.id])).rows[0];
 if(!event)throw fail(404,'Event unavailable');
 if(new Date(event.end_date)<=new Date()){await pool.query("UPDATE events SET status='completed' WHERE id=$1",[req.params.id]);throw fail(409,'This event has already ended.');}
 if(event.organizer_id===req.user.sub)throw fail(403,'You cannot book your own event. Organizer accounts can book events hosted by other organizers.');
 if(event.available_seats<p.ticketCount)throw fail(409,'Not enough tickets available');
 const totalAmount=Number(event.ticket_price)*p.ticketCount;
 if(totalAmount>0){
  if(!stripe)throw fail(503,'Stripe is not configured. Add STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET to server/.env before accepting paid bookings.');
  const paymentId=randomUUID();
  const session=await stripe.checkout.sessions.create({
   mode:'payment',
   line_items:[{price_data:{currency:String(event.currency).toLowerCase(),product_data:{name:event.title,description:event.short_description},unit_amount:Math.round(Number(event.ticket_price)*100)},quantity:p.ticketCount}],
   customer_email:p.attendeeEmail,
   metadata:{paymentId,eventId:event.id,userId:req.user.sub},
   success_url:`${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
   cancel_url:`${clientUrl}/events/${event.id}?payment=cancelled`,
  });
  if(!session.url)throw fail(502,'Stripe did not return a checkout URL.');
  await pool.query(`INSERT INTO payment_sessions(id,stripe_session_id,event_id,user_id,attendee_name,attendee_email,attendee_phone,ticket_count,notes,total_amount,currency) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[paymentId,session.id,event.id,req.user.sub,p.attendeeName,p.attendeeEmail,p.attendeePhone,p.ticketCount,p.notes||null,totalAmount,event.currency]);
  return res.status(201).json({checkoutUrl:session.url,paymentSessionId:paymentId});
 }
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const locked=(await client.query(`SELECT * FROM events WHERE id=$1 AND status='published' FOR UPDATE`,[req.params.id])).rows[0];
  if(!locked)throw fail(404,'Event unavailable');
  if(locked.available_seats<p.ticketCount)throw fail(409,'Not enough tickets available');
  const code=`EF-${randomBytes(12).toString('hex').toUpperCase()}`;
  const registration=(await client.query(`INSERT INTO registrations(ticket_code,event_id,user_id,attendee_name,attendee_email,attendee_phone,ticket_count,total_amount,currency,payment_status,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'not_required',$10) RETURNING *`,[code,locked.id,req.user.sub,p.attendeeName,p.attendeeEmail,p.attendeePhone,p.ticketCount,0,locked.currency,p.notes||null])).rows[0];
  await client.query('UPDATE events SET available_seats=available_seats-$1 WHERE id=$2',[p.ticketCount,locked.id]);
  await addNotification(client,req.user.sub,'registration_confirmed','Registration confirmed',`Your registration for ${locked.title} is confirmed.`,'registration',registration.id);
  await addNotification(client,locked.organizer_id,'new_registration','New registration',`${p.attendeeName} booked ${p.ticketCount} ticket(s) for ${locked.title}.`,'event',locked.id);
  await client.query('COMMIT');
  void sendEmail({to:p.attendeeEmail,subject:`Registration confirmed: ${locked.title}`,text:`Your registration for ${locked.title} is confirmed. Ticket code: ${code}`,html:`<p>Your registration for <strong>${locked.title}</strong> is confirmed.</p><p>Ticket code: <strong>${code}</strong></p>`}).catch(error=>console.error(JSON.stringify({level:'warn',component:'email',message:'Unable to send registration email',error:error.message})));
  const result=await pool.query(`${regSql} WHERE r.id=$1`,[registration.id]);
  res.status(201).json(toReg(result.rows[0]));
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));
async function syncStripePayment(payment){
if (!stripe || payment.status !== 'pending') return;
const session = await stripe.checkout.sessions.retrieve(payment.stripe_session_id);
if (session.status === 'expired') {
 await pool.query("UPDATE payment_sessions SET status='expired' WHERE id=$1 AND status='pending'",[payment.id]);
} else if (session.payment_status === 'paid') {
 await completeStripePayment(payment.id,payment.stripe_session_id);
}
}
app.get('/api/payments/:id',auth,asyncRoute(async(req,res)=>{
let {rows}=await pool.query('SELECT id,status,registration_id,stripe_session_id FROM payment_sessions WHERE (id::text=$1 OR stripe_session_id=$1) AND user_id=$2',[req.params.id,req.user.sub]);
if(!rows[0])throw fail(404,'Payment session not found');
if(rows[0].status==='pending'&&stripe){await syncStripePayment(rows[0]);({rows}=await pool.query('SELECT id,status,registration_id,stripe_session_id FROM payment_sessions WHERE id=$1 AND user_id=$2',[rows[0].id,req.user.sub]));}
const payment=rows[0];
res.json({id:payment.id,status:payment.status,registration_id:payment.registration_id});
}));
app.get('/api/registrations/my',auth,asyncRoute(async(req,res)=>{const {rows}=await pool.query(`${regSql} WHERE r.user_id=$1 ORDER BY r.registered_at DESC`,[req.user.sub]);res.json(rows.map(toReg));}));
app.get('/api/registrations/:id/qr',auth,asyncRoute(async(req,res)=>{const {rows}=await pool.query(`${regSql} WHERE r.id=$1 AND (r.user_id=$2 OR EXISTS(SELECT 1 FROM events e WHERE e.id=r.event_id AND e.organizer_id=$2))`,[req.params.id,req.user.sub]);if(!rows[0])throw fail(404,'Ticket not found');res.json({ticketCode:rows[0].ticket_code,qrDataUrl:await QRCode.toDataURL(rows[0].ticket_code)});}));
app.delete('/api/registrations/:id',auth,asyncRoute(async(req,res)=>{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const registration=(await client.query('SELECT r.*,e.organizer_id,e.title AS event_title FROM registrations r JOIN events e ON e.id=r.event_id WHERE r.id=$1 AND r.user_id=$2 FOR UPDATE OF r',[req.params.id,req.user.sub])).rows[0];
  if(!registration)throw fail(404,'Ticket not found');
  if(registration.status==='confirmed'){
   if(registration.is_checked_in)throw fail(409,'Checked-in tickets cannot be cancelled');
   await client.query("UPDATE registrations SET status='cancelled' WHERE id=$1",[registration.id]);
   await client.query('UPDATE events SET available_seats=LEAST(total_seats,available_seats+$1) WHERE id=$2',[registration.ticket_count,registration.event_id]);
   await addNotification(client,registration.user_id,'registration_cancelled','Ticket cancelled',`Your registration for ${registration.event_title} was cancelled.`,'event',registration.event_id);
   await addNotification(client,registration.organizer_id,'registration_cancelled','Registration cancelled',`${registration.attendee_name} cancelled a booking for ${registration.event_title}.`,'event',registration.event_id);
  }
  await client.query('COMMIT');
  if(registration.status==='confirmed')void sendEmail({to:registration.attendee_email,subject:`Registration cancelled: ${registration.event_title}`,text:`Your registration for ${registration.event_title} has been cancelled.`,html:`<p>Your registration for <strong>${registration.event_title}</strong> has been cancelled.</p>`}).catch(error=>console.error(JSON.stringify({level:'warn',component:'email',message:'Unable to send cancellation email',error:error.message})));
  res.status(204).end();
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}));app.get('/api/events/:id/registrations',auth,role('organizer'),asyncRoute(async(req,res)=>{const owns=await pool.query('SELECT 1 FROM events WHERE id=$1 AND organizer_id=$2',[req.params.id,req.user.sub]);if(!owns.rowCount)throw fail(404,'Event not found');const {rows}=await pool.query(`${regSql} WHERE r.event_id=$1 ORDER BY r.registered_at DESC`,[req.params.id]);if(req.query.format==='csv'){const esc=v=>`"${String(v??'').replaceAll('"','""')}"`;const cols=['ticketCode','attendeeName','attendeeEmail','attendeePhone','ticketCount','totalAmount','status','isCheckedIn','registeredAt'];const csv=[cols.join(','),...rows.map(x=>{const r=toReg(x);return cols.map(k=>esc(r[k])).join(',')})].join('\r\n');res.setHeader('Content-Type','text/csv; charset=utf-8');res.setHeader('Content-Disposition',`attachment; filename="event-${req.params.id}-attendees.csv"`);return res.send('\uFEFF'+csv);}res.json(rows.map(toReg));}));
app.patch('/api/registrations/:id/check-in',auth,role('organizer'),asyncRoute(async(req,res)=>{
 const existing=await pool.query(`SELECT r.status,e.status AS event_status FROM registrations r JOIN events e ON e.id=r.event_id WHERE r.id=$1 AND e.organizer_id=$2`,[req.params.id,req.user.sub]);
 if(!existing.rows[0])throw fail(404,'Registration not found for an event you organize');
 if(existing.rows[0].event_status==='cancelled')throw fail(409,'Cancelled events cannot check in attendees');
 if(existing.rows[0].status==='cancelled')throw fail(409,'Cancelled tickets cannot be checked in');
 const {rows}=await pool.query(`UPDATE registrations r SET is_checked_in=NOT r.is_checked_in FROM events e WHERE r.id=$1 AND e.id=r.event_id AND e.organizer_id=$2 AND r.status='confirmed' RETURNING r.id`,[req.params.id,req.user.sub]);
 if(!rows[0])throw fail(409,'This registration changed before check-in. Refresh the attendee list and retry.');
 const full=(await pool.query(`${regSql} WHERE r.id=$1`,[rows[0].id])).rows[0];
 res.json(toReg(full));
}));app.get('/api/organizer/stats',auth,role('organizer'),asyncRoute(async(req,res)=>{const {rows}=await pool.query(`SELECT COUNT(DISTINCT e.id)::int total_events,COUNT(DISTINCT e.id) FILTER(WHERE e.status='published')::int active_events,COALESCE(SUM(r.ticket_count) FILTER(WHERE r.status='confirmed'),0)::int total_registrations,COALESCE(SUM(r.total_amount) FILTER(WHERE r.status='confirmed'),0)::numeric total_revenue FROM events e LEFT JOIN registrations r ON r.event_id=e.id WHERE e.organizer_id=$1`,[req.user.sub]);const x=rows[0];res.json({totalEvents:x.total_events,activeEvents:x.active_events,totalRegistrations:x.total_registrations,totalRevenue:Number(x.total_revenue)});}));
app.use('/api',(req,res)=>res.status(404).json({error:`API route not found: ${req.method} ${req.originalUrl}`,requestId:req.requestId}));
app.use((err,req,res,next)=>{
  if(err instanceof z.ZodError){const details=err.issues.map(i=>({field:i.path.join('.'),message:i.message}));console.error(JSON.stringify({level:'warn',component:'validation',requestId:req.requestId,method:req.method,path:req.originalUrl,details}));return res.status(400).json({error:'Validation failed',details,requestId:req.requestId});}
  if(err instanceof multer.MulterError){const status=err.code==='LIMIT_FILE_SIZE'?413:400;const isAttachment=req.originalUrl.startsWith('/api/uploads/attachments');const message=err.code==='LIMIT_FILE_SIZE'?(isAttachment?'Attachments must be 20 MB or smaller.':'Image must be 8 MB or smaller.'):`Upload failed: ${err.message}`;console.error(JSON.stringify({level:'warn',component:'upload',requestId:req.requestId,code:err.code,message}));return res.status(status).json({error:message,requestId:req.requestId});}
  if(err.code==='23505') return res.status(409).json({error:'An account or event with these details already exists',requestId:req.requestId});
  if(err.code==='23503') return res.status(409).json({error:'This record is still in use',requestId:req.requestId});
  const corsError=err.message==='Origin not allowed by CORS';
  const status=err.status||(corsError?403:500);
  const diagnostic={level:status>=500?'error':'warn',requestId:req.requestId,method:req.method,path:req.originalUrl,status,code:err.code||undefined,message:err.message};
  if(status>=500&&process.env.NODE_ENV!=='production')diagnostic.stack=err.stack;
  console.error(JSON.stringify(diagnostic));
  const response={error:status===500?'Internal server error':err.message,requestId:req.requestId};
  if(status===500&&process.env.NODE_ENV!=='production')response.debug={code:err.code||'unknown',message:err.message};
  res.status(status).json(response);
});

const port=Number(process.env.PORT||5000);
async function start() {
  console.log(JSON.stringify({level:'info',component:'startup',message:'Connecting to PostgreSQL',address:databaseAddress,ssl:process.env.DATABASE_SSL==='true'}));
  try {
    await pool.query('SELECT 1');
    console.log(JSON.stringify({level:'info',component:'postgres',message:'Database connection established',address:databaseAddress}));
    await initDb();
    console.log(JSON.stringify({level:'info',component:'postgres',message:'Database schema is ready',databaseMode,storageMode:storageDriver,storageConfigured:storageDriver==='local'||Boolean(objectStorage)}));
  } catch (error) {
    const hints={ECONNREFUSED:'Check network access to the Supabase Session pooler host and port 5432.',ENOTFOUND:'Check the database host in the current Supabase Session pooler URI.','28P01':'Check the PostgreSQL username and password copied from Supabase Connect.','3D000':'Check the database name in DATABASE_URL.',SELF_SIGNED_CERT_IN_CHAIN:'Check DATABASE_SSL and the database provider TLS instructions.'};
    const code=String(error.code||'unknown');
    const poolerTenantError=code==='XX000'&&/tenant\/user/i.test(error.message||'');
    console.error(JSON.stringify({level:'fatal',component:'postgres-startup',address:databaseAddress,code,message:error.message||error.cause?.message||`${databaseAddress} (connection failed)`,hint:poolerTenantError?'Copy the full current Session pooler URI from Supabase Dashboard → Connect. Do not guess/edit the aws-<index>-<region> pooler host or username; pooler indexes vary by project.':hints[code]||'Verify DATABASE_URL, database availability, network access, and DATABASE_SSL.'}));
    process.exit(1);
  }
  const server=app.listen(port,'0.0.0.0',()=>console.log(JSON.stringify({level:'info',component:'http',message:'API listening',port,healthUrl:`http://localhost:${port}/health`})));
  server.on('error',error=>{console.error(JSON.stringify({level:'fatal',component:'http',code:error.code||'unknown',message:error.message,hint:error.code==='EADDRINUSE'?`Port ${port} is already in use. Change PORT or stop the other process.`:'Check server port and permissions.'}));process.exit(1);});
  const shutdown=signal=>{console.log(JSON.stringify({level:'info',component:'shutdown',signal,message:'Closing HTTP server and PostgreSQL pool'}));server.close(()=>pool.end().then(()=>process.exit(0)));setTimeout(()=>process.exit(1),10000).unref();};
  process.on('SIGINT',()=>shutdown('SIGINT'));
  process.on('SIGTERM',()=>shutdown('SIGTERM'));
}
start();