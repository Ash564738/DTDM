import 'dotenv/config';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { createStorage } from './storage.js';

// Đăng nhập bằng một trong các tài khoản mẫu sau; cả ba dùng mật khẩu ChangeMe123!:
// - Organizer: seed-organizer@eventflow.local
// - Attendee: seed-attendee@eventflow.local
// - Attendee: seed-guest@eventflow.local

if (process.env.NODE_ENV !== 'development') {
  console.error('[seed] Refusing to seed unless NODE_ENV=development. Set it only in a local development environment.');
  process.exit(1);
}
if (!process.argv.includes('--confirm-seed')) {
  console.error('[seed] This writes local sample accounts, events, and registrations. Re-run with --confirm-seed to proceed.');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('[seed] DATABASE_URL is missing. Configure server/.env first.');
  process.exit(1);
}
const { Pool } = pg;
const pool = new Pool({ connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_SSL==='true'?{rejectUnauthorized:false}:undefined });
const password='ChangeMe123!';
const storageDriver=process.env.STORAGE_DRIVER||(process.env.DATABASE_URL.includes('supabase')?'supabase':'local');
const objectStorage=['supabase','s3'].includes(storageDriver)?createStorage():null;
const escapeXml=value=>String(value).replace(/[<>&"']/g,char=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[char]));
const dateInDays=(days,hour=9)=>{const date=new Date();date.setUTCDate(date.getUTCDate()+days);date.setUTCHours(hour,0,0,0);return date;};
const eventSeeds=[
 {slug:'saigon-typescript-community-night',title:'Saigon TypeScript Community Night',category:'Technology',price:0,currency:'VND',seats:120,days:14,venue:'Dreamplex Coworking',address:'21 Nguyen Trung Ngan, District 1, Ho Chi Minh City',summary:'A practical evening for TypeScript developers to share patterns and lessons from production.',description:'A community-led evening for frontend and backend engineers. The program includes short technical talks, a typed API design exercise, and open discussion with local practitioners.',tags:['TypeScript','JavaScript','Community'],speakers:[{id:'seed-spk-1',name:'Minh Tran',role:'Staff Software Engineer',company:'Saigon Web Community',avatar:''}],schedule:[{time:'09:00 AM',title:'Doors open and welcome',description:'Check-in and meet other attendees.'},{time:'10:00 AM',title:'Safer APIs with TypeScript',description:'Designing runtime validation and useful type boundaries.'},{time:'11:30 AM',title:'Community discussion',description:'Questions, networking, and next meetup planning.'}]},
 {slug:'product-design-sprint-workshop',title:'Product Design Sprint Workshop',category:'Workshops & Education',price:220000,currency:'VND',seats:36,days:21,venue:'The Sentry C',address:'15 Le Thanh Ton, District 1, Ho Chi Minh City',summary:'A guided, hands-on workshop to move a product problem from research to a testable prototype.',description:'Work in small teams through a focused product design sprint. Bring a laptop; all exercises and workshop materials are included in the registration.',tags:['Product Design','Workshop','Prototyping'],speakers:[{id:'seed-spk-2',name:'Linh Pham',role:'Product Design Lead',company:'Independent Product Studio',avatar:''}],schedule:[{time:'09:00 AM',title:'Problem framing',description:'Agree on a user problem and a measurable outcome.'},{time:'10:30 AM',title:'Sketch and decide',description:'Generate alternatives and select a direction as a team.'},{time:'01:00 PM',title:'Prototype and test',description:'Build a low-fidelity prototype and gather peer feedback.'}]},
 {slug:'independent-music-makers-session',title:'Independent Music Makers Session',category:'Music & Concerts',price:150000,currency:'VND',seats:90,days:28,hour:18,venue:'Saigon Outcast',address:'188/1 Nguyen Van Huong, Thao Dien, Ho Chi Minh City',summary:'An intimate live set featuring independent artists and a short conversation about making music locally.',description:'A small-capacity live music evening with three local acts, accessible seating, and a relaxed audience Q&A after the performances.',tags:['Independent Music','Live','Local Artists'],speakers:[],schedule:[{time:'06:00 PM',title:'Doors open',description:'Venue opens and attendee check-in begins.'},{time:'07:00 PM',title:'Live sets',description:'Performances from local independent artists.'},{time:'09:00 PM',title:'Artist conversation',description:'A moderated conversation and audience questions.'}]},
 {slug:'saigon-startup-operators-breakfast',title:'Saigon Startup Operators Breakfast',category:'Business & Networking',price:85000,currency:'VND',seats:48,days:35,hour:8,venue:'The Workshop Coffee',address:'27 Ngo Duc Ke, District 1, Ho Chi Minh City',summary:'A small-group breakfast for startup operators to compare practical lessons on hiring and execution.',description:'A facilitated peer discussion for founders and early-stage operators. The ticket includes breakfast and access to the complete morning program.',tags:['Startups','Operations','Networking'],speakers:[{id:'seed-spk-3',name:'An Nguyen',role:'Founder and Operator',company:'Local Product Company',avatar:''}],schedule:[{time:'08:00 AM',title:'Breakfast and introductions',description:'Meet participants and share current operating challenges.'},{time:'09:00 AM',title:'Roundtable discussion',description:'Small-group conversation on hiring, focus, and execution.'},{time:'10:30 AM',title:'Open networking',description:'Continue conversations and exchange contact details.'}]},
 {slug:'community-career-portfolio-clinic',title:'Community Career and Portfolio Clinic',category:'Arts & Culture',price:0,currency:'VND',seats:60,days:42,venue:'Youth Cultural House',address:'4 Pham Ngoc Thach, District 1, Ho Chi Minh City',summary:'Volunteer mentors offer short portfolio reviews and practical career feedback for early-career creatives.',description:'Bring a portfolio or project link for a focused review with volunteer mentors. Sessions are first-come, first-served; all attendee places are free.',tags:['Career','Portfolio','Mentoring'],speakers:[],schedule:[{time:'09:00 AM',title:'Welcome and session sign-up',description:'Choose a mentor and reserve a short review slot.'},{time:'10:00 AM',title:'Portfolio clinic',description:'Small-group and one-to-one feedback sessions.'},{time:'12:00 PM',title:'Wrap-up',description:'Share resources and next steps.'}]},
];

function bannerSvg(title,category,index){
 const themes=[
  {a:'#101a46',b:'#6246e5',accent:'#80f1df',art:'<circle cx="965" cy="300" r="155" fill="none" stroke="#80f1df" stroke-width="2" opacity=".8"/><circle cx="965" cy="300" r="112" fill="none" stroke="#fff" stroke-width="1" opacity=".45"/><path d="M810 300h310M965 145v310M855 190l220 220M1075 190 855 410" stroke="#fff" stroke-width="2" opacity=".5"/><circle cx="965" cy="300" r="12" fill="#80f1df"/>'},
  {a:'#063b3c',b:'#12a987',accent:'#e9edb4',art:'<path d="M775 435c100-290 210-290 310 0M825 435c70-205 140-205 210 0M880 435c35-100 70-100 105 0" fill="none" stroke="#e9edb4" stroke-width="4" opacity=".8"/><circle cx="930" cy="170" r="8" fill="#fff"/><circle cx="1050" cy="235" r="5" fill="#fff"/>'},
  {a:'#50152d',b:'#df5d47',accent:'#ffd59e',art:'<path d="M805 155v230c0 52 40 85 90 85s90-33 90-85V155M895 155v230c0 52 40 85 90 85s90-33 90-85V155" fill="none" stroke="#ffd59e" stroke-width="12" stroke-linecap="round"/><path d="M805 205h180M895 265h180" stroke="#fff" stroke-width="3" opacity=".5"/>'},
  {a:'#183658',b:'#317a9b',accent:'#f6ca76',art:'<circle cx="955" cy="285" r="145" fill="none" stroke="#f6ca76" stroke-width="3"/><path d="M955 140v290M810 285h290M853 183l204 204M1057 183 853 387" stroke="#fff" stroke-width="2" opacity=".45"/><circle cx="955" cy="285" r="56" fill="#f6ca76" opacity=".9"/><circle cx="955" cy="285" r="22" fill="#183658"/>'},
  {a:'#3c2167',b:'#ad4f96',accent:'#ffd8b4',art:'<path d="M830 390c0-84 55-139 125-139s125 55 125 139M860 390v-25c0-65 40-105 95-105s95 40 95 105v25" fill="none" stroke="#ffd8b4" stroke-width="4"/><circle cx="955" cy="190" r="78" fill="none" stroke="#fff" stroke-width="2" opacity=".6"/><path d="M805 425h300" stroke="#fff" stroke-width="2" opacity=".5"/>'},
 ];
 const theme=themes[index%themes.length];
 return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600" viewBox="0 0 1200 600"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${theme.a}"/><stop offset="1" stop-color="${theme.b}"/></linearGradient><linearGradient id="shine" x1="0" x2="1"><stop stop-color="#fff" stop-opacity=".08"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect width="1200" height="600" fill="url(#bg)"/><path d="M0 0h760L420 600H0z" fill="url(#shine)"/><path d="M0 525c225-90 390-95 600 0s390 90 600 0v75H0z" fill="#080d20" opacity=".16"/><g>${theme.art}</g><rect x="78" y="92" width="8" height="416" rx="4" fill="${theme.accent}"/><text x="118" y="168" fill="${theme.accent}" font-family="Arial,sans-serif" font-size="21" font-weight="700" letter-spacing="5">EVENTFLOW  /  ${escapeXml(category.toUpperCase())}</text><text x="118" y="275" fill="#fff" font-family="Arial,sans-serif" font-size="57" font-weight="700">${escapeXml(title.length>31?title.slice(0,31):title)}</text>${title.length>31?`<text x="118" y="342" fill="#fff" font-family="Arial,sans-serif" font-size="48" font-weight="700">${escapeXml(title.slice(31,62))}</text>`:''}<text x="118" y="435" fill="#fff" font-family="Arial,sans-serif" font-size="19" letter-spacing="3" opacity=".78">MEET • LEARN • CONNECT</text><circle cx="1120" cy="80" r="4" fill="${theme.accent}"/><circle cx="1100" cy="80" r="4" fill="#fff" opacity=".65"/><circle cx="1080" cy="80" r="4" fill="#fff" opacity=".35"/></svg>`;
}

async function run(){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const schema=await client.query("SELECT to_regclass('public.users') users,to_regclass('public.events') events,to_regclass('public.registrations') registrations,to_regclass('public.notifications') notifications");
  if(Object.values(schema.rows[0]).some(value=>!value))throw new Error('Schema tables are missing. Start the API once with npm run dev, then run the seed command again.');
  const normalized=await client.query("SELECT to_regclass('public.profiles') profiles,to_regclass('public.event_speakers') speakers,to_regclass('public.event_schedules') schedules");
  const supabaseMode=Object.values(normalized.rows[0]).every(Boolean);
  if(supabaseMode){const migration=await client.query("SELECT 1 FROM public.eventflow_api_migrations WHERE version='001-supabase-compat'");if(!migration.rowCount)throw new Error('Supabase compatibility migration is missing. Start the API once with npm run dev, then retry.');}
  const passwordHash=await bcrypt.hash(password,12);
  const accounts=[['seed-organizer@eventflow.local','EventFlow Sample Organizer','organizer','EventFlow Community'],['seed-attendee@eventflow.local','EventFlow Sample Attendee','attendee',null],['seed-guest@eventflow.local','EventFlow Sample Guest','attendee',null]];
  const users={};
  for(const [email,name,role,organization] of accounts){const row=(await client.query(`INSERT INTO users(name,email,password_hash,role,organization) VALUES($1,$2,$3,$4,$5) ON CONFLICT(email) DO UPDATE SET name=EXCLUDED.name,password_hash=EXCLUDED.password_hash,role=EXCLUDED.role,organization=EXCLUDED.organization RETURNING id,email,name,role,avatar,organization`,[name,email,passwordHash,role,organization])).rows[0];users[email]=row.id;if(supabaseMode)await client.query(`INSERT INTO profiles(id,email,name,role,organization) VALUES($1,$2,$3,$4::user_role,$5) ON CONFLICT(id) DO UPDATE SET email=EXCLUDED.email,name=EXCLUDED.name,role=EXCLUDED.role,organization=EXCLUDED.organization`,[row.id,row.email,row.name,row.role,row.organization]);}
  const events=[];
  for(let index=0;index<eventSeeds.length;index++){
   const seed=eventSeeds[index];
   const svg=bannerSvg(seed.title,seed.category,index);
   const banner=objectStorage
    ? await objectStorage.put(`seed-banners/${seed.slug}.svg`,Buffer.from(svg),'image/svg+xml')
    : `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
   const start=dateInDays(seed.days,seed.hour||9);const end=new Date(start.getTime()+3*60*60*1000);
   const eventValues=[seed.title,seed.slug,seed.summary,seed.description,seed.category,banner,users['seed-organizer@eventflow.local'],seed.venue,seed.address,start,end,seed.price,seed.currency,seed.seats,seed.tags,JSON.stringify(seed.speakers),JSON.stringify(seed.schedule)];
   const eventSql=supabaseMode
    ? `INSERT INTO events(title,slug,short_description,description,category,banner_url,organizer_id,location_type,venue_name,address,start_date,end_date,ticket_price,currency,total_seats,available_seats,status,tags,attachments) VALUES($1,$2,$3,$4,$5,$6,$7,'venue',$8,$9,$10,$11,$12,$13,$14,$14,'published',$15,'[]'::jsonb) ON CONFLICT(slug) DO UPDATE SET title=EXCLUDED.title,short_description=EXCLUDED.short_description,description=EXCLUDED.description,banner_url=EXCLUDED.banner_url,start_date=EXCLUDED.start_date,end_date=EXCLUDED.end_date,ticket_price=EXCLUDED.ticket_price,currency=EXCLUDED.currency,total_seats=GREATEST(events.total_seats,EXCLUDED.total_seats),status='published',tags=EXCLUDED.tags RETURNING id,slug`
    : `INSERT INTO events(title,slug,short_description,description,category,banner_url,organizer_id,location_type,venue_name,address,start_date,end_date,ticket_price,currency,total_seats,available_seats,status,tags,speakers,schedule) VALUES($1,$2,$3,$4,$5,$6,$7,'venue',$8,$9,$10,$11,$12,$13,$14,$14,'published',$15,$16,$17) ON CONFLICT(slug) DO UPDATE SET title=EXCLUDED.title,short_description=EXCLUDED.short_description,description=EXCLUDED.description,banner_url=EXCLUDED.banner_url,start_date=EXCLUDED.start_date,end_date=EXCLUDED.end_date,ticket_price=EXCLUDED.ticket_price,currency=EXCLUDED.currency,total_seats=GREATEST(events.total_seats,EXCLUDED.total_seats),status='published',tags=EXCLUDED.tags,speakers=EXCLUDED.speakers,schedule=EXCLUDED.schedule RETURNING id,slug`;
   const row=(await client.query(eventSql,supabaseMode?eventValues.slice(0,15):eventValues)).rows[0];
   if(supabaseMode){await client.query('DELETE FROM event_speakers WHERE event_id=$1',[row.id]);await client.query('DELETE FROM event_schedules WHERE event_id=$1',[row.id]);for(const [order,speaker] of seed.speakers.entries())await client.query('INSERT INTO event_speakers(event_id,name,role,company,avatar_url,display_order) VALUES($1,$2,$3,$4,$5,$6)',[row.id,speaker.name,speaker.role,speaker.company,speaker.avatar||'',order]);for(const [order,item] of seed.schedule.entries())await client.query('INSERT INTO event_schedules(event_id,time_slot,title,description,display_order) VALUES($1,$2,$3,$4,$5)',[row.id,item.time,item.title,item.description||null,order]);}
   events.push({...seed,id:row.id});
  }
  const registrationSeeds=[{eventIndex:0,attendee:'seed-attendee@eventflow.local',name:'EventFlow Sample Attendee',email:'seed-attendee@eventflow.local',qty:1},{eventIndex:1,attendee:'seed-guest@eventflow.local',name:'EventFlow Sample Guest',email:'seed-guest@eventflow.local',qty:1},{eventIndex:4,attendee:'seed-attendee@eventflow.local',name:'EventFlow Sample Attendee',email:'seed-attendee@eventflow.local',qty:1}];
  let createdRegistrations=0;
  for(const [index,seed] of registrationSeeds.entries()){
   const event=events[seed.eventIndex];const ticketCode=`EF-SEED-${String(index+1).padStart(4,'0')}`;
   const exists=await client.query('SELECT id FROM registrations WHERE ticket_code=$1',[ticketCode]);
   if(exists.rowCount)continue;
   const registration=(await client.query(`INSERT INTO registrations(ticket_code,event_id,user_id,attendee_name,attendee_email,attendee_phone,ticket_count,total_amount,currency,status,payment_status,notes) VALUES($1,$2,$3,$4,$5,'',1,$6,$7,'confirmed',$8,'Development seed registration') RETURNING id`,[ticketCode,event.id,users[seed.attendee],seed.name,seed.email,event.price,event.currency,event.price>0?'paid':'not_required'])).rows[0];
   await client.query('UPDATE events SET available_seats=GREATEST(0,available_seats-1) WHERE id=$1',[event.id]);
   await client.query('INSERT INTO notifications(user_id,type,title,message,entity_type,entity_id) VALUES($1,$2,$3,$4,$5,$6)',[users[seed.attendee],'registration_confirmed','Sample ticket ready',`Your sample ticket for ${event.title} is ready.`,'registration',registration.id]);
   createdRegistrations++;
  }
  await client.query('COMMIT');
  console.log(JSON.stringify({seed:'complete',databaseMode:supabaseMode?'supabase':'eventflow',events:events.length,registrationsCreated:createdRegistrations,accounts:accounts.map(([email])=>email),password,warning:'Development seed credentials only. These shared accounts are for a development database; never use them in production.'},null,2));
 }catch(error){await client.query('ROLLBACK');console.error(`[seed] ${error.message}`);process.exitCode=1;}finally{client.release();await pool.end();}
}
run();
