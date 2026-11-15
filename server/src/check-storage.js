import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { createStorage } from './storage.js';

let storage;
try { storage=createStorage(); }
catch (error) { console.error(`[storage-check] ${error.message}`); process.exit(1); }

const key=`healthchecks/${randomUUID()}.txt`;
const content=`EventFlow Supabase Storage check ${new Date().toISOString()}`;
try {
  const url=await storage.put(key,Buffer.from(content),'text/plain','no-store');
  const response=await fetch(url,{cache:'no-store'});
  const downloaded=await response.text();
  if(!response.ok||downloaded!==content)throw new Error(`Public object read failed (HTTP ${response.status}). Check bucket name, public access, S3_PUBLIC_BASE_URL, and S3 protocol settings.`);
  await storage.remove(key);
  console.log(JSON.stringify({status:'ok',provider:'supabase-storage',bucket:storage.bucket,upload:'ok',publicRead:'ok',cleanup:'ok'}));
} catch(error) {
  try { await storage.remove(key); } catch {}
  console.error(`[storage-check] ${error.name||'Error'}: ${error.message}`);
  process.exitCode=1;
}
