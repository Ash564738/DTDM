import 'dotenv/config';
import nodemailer from 'nodemailer';

const required = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'EMAIL_FROM'];
const missing = required.filter(key => !process.env[key]);
if (missing.length) {
  console.error(`[email-check] Missing environment variables: ${missing.join(', ')}`);
  process.exitCode = 1;
} else {
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
  });
  try {
    await transport.verify();
    console.log(JSON.stringify({ email: 'ready', host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587) }));
  } catch (error) {
    console.error(`[email-check] SMTP verification failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    transport.close();
  }
}
