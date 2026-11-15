import 'dotenv/config';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { extname } from 'node:path';
import { createStorage } from './storage.js';

if (process.env.NODE_ENV !== 'development' || !process.argv.includes('--confirm-storage-migration')) {
  console.error('[storage-migrate] This operation copies existing local/data-URI event files to Supabase Storage and updates database URLs. Run only in development with --confirm-storage-migration.');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('[storage-migrate] DATABASE_URL is missing.');
  process.exit(1);
}

let storage;
try { storage=createStorage(); }
catch (error) { console.error(`[storage-migrate] ${error.message}`); process.exit(1); }

const { Pool } = pg;
const pool = new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_SSL==='true'?{rejectUnauthorized:false}:undefined,connectionTimeoutMillis:10000,max:2});
const uploadRoot=resolve(process.env.UPLOAD_DIR||'uploads');
const baseUrl=process.env.S3_PUBLIC_BASE_URL.replace(/\/$/,'')+'/';
const mimeByExtension={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.avif':'image/avif','.svg':'image/svg+xml','.pdf':'application/pdf','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.pptx':'application/vnd.openxmlformats-officedocument.presentationml.presentation','.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','.zip':'application/zip'};
const imageExtension={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/avif':'avif'};
function asArray(value){if(Array.isArray(value))return value;if(typeof value==='string'){try{return asArray(JSON.parse(value));}catch{return [];}}if(value&&typeof value==='object'&&Array.isArray(value.items))return value.items;return [];}

function decodeAsset(url,slug='asset') {
  if (url.startsWith('data:image/svg+xml;base64,')) {
    return {key:`seed-banners/${slug}.svg`,body:Buffer.from(url.slice('data:image/svg+xml;base64,'.length),'base64'),mime:'image/svg+xml'};
  }
  let pathname;
  try { pathname=new URL(url,'http://local.invalid').pathname; } catch { return null; }
  const marker='/uploads/';
  const index=pathname.indexOf(marker);
  if(index<0)return null;
  const key=decodeURIComponent(pathname.slice(index+marker.length));
  if(!key||key.split('/').some(part=>!part||part==='.'||part==='..'))throw new Error(`Unsafe local upload path for event ${slug}.`);
  return {key,localPath:join(uploadRoot,...key.split('/')),mime:mimeByExtension[extname(key).toLowerCase()]||'application/octet-stream'};
}
async function remoteImage(url,keyStem){
  const parsed=new URL(url);
  // Only import the known Unsplash image host. Never fetch arbitrary URLs from database rows.
  if(parsed.protocol!=='https:'||parsed.hostname!=='images.unsplash.com')return null;
  const response=await fetch(parsed,{redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error(`Remote image download failed (HTTP ${response.status}).`);
  const mime=response.headers.get('content-type')?.split(';')[0].toLowerCase();
  if(!imageExtension[mime])throw new Error('Remote URL did not return a supported image type.');
  const length=Number(response.headers.get('content-length')||0);
  if(length>8*1024*1024)throw new Error('Remote image exceeds the 8 MB banner limit.');
  const body=Buffer.from(await response.arrayBuffer());
  if(body.length>8*1024*1024)throw new Error('Remote image exceeds the 8 MB banner limit.');
  return {key:`migrated/${keyStem}.${imageExtension[mime]}`,body,mime};
}

async function main(){
  try {
    const events=(await pool.query('SELECT id,slug,banner_url,attachments FROM events')).rows;
    const users=(await pool.query("SELECT id,avatar FROM users WHERE avatar IS NOT NULL AND avatar <> ''")).rows;
    let migrated=0,skipped=0;
    const skipReasons={};
    const skip=reason=>{skipped++;skipReasons[reason]=(skipReasons[reason]||0)+1;};
    const eventUpdates=[];
    for(const event of events){
      let bannerUrl=event.banner_url;
      let changed=false;
      if(!bannerUrl.startsWith(baseUrl)){
        const asset=decodeAsset(bannerUrl,event.slug);
        if(asset){
          const body=asset.body||await readFile(asset.localPath);
          const url=await storage.put(asset.key,body,asset.mime);
          bannerUrl=url;changed=true;migrated++;
        }else if(bannerUrl.startsWith('https://')){
          try{const remote=await remoteImage(bannerUrl,`banner-${event.slug}`);if(remote){bannerUrl=await storage.put(remote.key,remote.body,remote.mime);changed=true;migrated++;}else skip('external-host-not-imported');}
          catch{skip('remote-image-unavailable-or-unsupported');}
        }else skip('unsupported-banner-url');
      }
      const attachments=asArray(event.attachments);
      const nextAttachments=[];
      for(const attachment of attachments){
        if(typeof attachment?.url!=='string'||attachment.url.startsWith(baseUrl)){nextAttachments.push(attachment);continue;}
        const asset=decodeAsset(attachment.url,event.slug);
        if(!asset){nextAttachments.push(attachment);skip('nonlocal-attachment-url');continue;}
        const key=attachment.key||asset.key;
        const body=asset.body||await readFile(asset.localPath);
        const url=await storage.put(key,body,attachment.mimeType||asset.mime);
        nextAttachments.push({...attachment,key,url,size:attachment.size||body.length});changed=true;migrated++;
      }
      if(changed)eventUpdates.push({id:event.id,bannerUrl,attachments:nextAttachments});
    }
    const userUpdates=[];
    const avatarUpdates=[];
    for(const user of users){
      if(user.avatar.startsWith(baseUrl))continue;
      const asset=decodeAsset(user.avatar,`avatar-${user.id}`);
      let uploaded;
      if(asset){const body=asset.body||await readFile(asset.localPath);uploaded=await storage.put(asset.key,body,asset.mime);}
      else if(user.avatar.startsWith('https://')){
        try{const remote=await remoteImage(user.avatar,`avatar-${user.id}`);if(remote)uploaded=await storage.put(remote.key,remote.body,remote.mime);else skip('external-avatar-host-not-imported');}
        catch{skip('remote-avatar-unavailable-or-unsupported');}
      }else skip('unsupported-avatar-url');
      if(uploaded){userUpdates.push({id:user.id,url:uploaded});avatarUpdates.push({id:user.id,url:uploaded});migrated++;}
    }
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      for(const event of eventUpdates)await client.query('UPDATE events SET banner_url=$1,attachments=$2::jsonb WHERE id=$3',[event.bannerUrl,JSON.stringify(event.attachments),event.id]);
      for(const user of userUpdates)await client.query('UPDATE users SET avatar=$1 WHERE id=$2',[user.url,user.id]);
      for(const profile of avatarUpdates)await client.query('UPDATE profiles SET avatar_url=$1 WHERE id=$2',[profile.url,profile.id]);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
    console.log(JSON.stringify({status:'complete',databaseMode:'supabase-storage',filesMigrated:migrated,eventsUpdated:eventUpdates.length,avatarsUpdated:userUpdates.length,filesSkipped:skipped,skipReasons,publicBaseUrl:baseUrl.replace(/\/[^/]+\/$/,'/<bucket>/')},null,2));
  }catch(error){console.error(`[storage-migrate] ${error.code||'error'}: ${error.message}`);process.exitCode=1;}finally{await pool.end();}
}

await main();
