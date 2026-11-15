import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

export function createStorage({ required = true } = {}) {
  const config = {
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION,
    bucket: process.env.S3_BUCKET,
    accessKeyId: process.env.S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
    publicBaseUrl: process.env.S3_PUBLIC_BASE_URL?.replace(/\/$/, ''),
  };
  const missing = Object.entries(config).filter(([key, value]) => !value).map(([key]) => key);
  if (required && missing.length) {
    throw new Error(`Supabase Storage configuration is incomplete. Set ${missing.map(key => ({endpoint:'S3_ENDPOINT',region:'S3_REGION',bucket:'S3_BUCKET',accessKeyId:'S3_ACCESS_KEY_ID',secretAccessKey:'S3_SECRET_ACCESS_KEY',publicBaseUrl:'S3_PUBLIC_BASE_URL'}[key])).join(', ')} in server/.env using values from Supabase Storage → Configuration → S3.`);
  }
  if (!required && missing.length) return null;
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  });
  return {
    bucket: config.bucket,
    client,
    async put(key, body, contentType, cacheControl = 'public, max-age=31536000, immutable') {
      await client.send(new PutObjectCommand({ Bucket: config.bucket, Key: key, Body: body, ContentType: contentType, CacheControl: cacheControl }));
      return `${config.publicBaseUrl}/${key.split('/').map(encodeURIComponent).join('/')}`;
    },
    async remove(key) { await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key })); },
    publicUrl(key) { return `${config.publicBaseUrl}/${key.split('/').map(encodeURIComponent).join('/')}`; },
  };
}
