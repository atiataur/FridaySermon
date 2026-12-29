import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createFridaySermonRouter, createFridaySermonStore } from './fridaySermon.js';

export const DEFAULT_CSP =
  "default-src 'self'; " +
  "script-src 'self'; " +
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
  "font-src 'self' https://fonts.gstatic.com data:; " +
  "img-src 'self' data: blob: https://images.mta.tv; " +
  "media-src 'self' blob: https://files.alislam.cloud; " +
  "connect-src 'self' https://files.alislam.cloud; " +
  "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'";

export function createExpressApp({
  serveStatic = false,
  distDir = path.resolve(process.cwd(), 'dist'),
  fridaySermonStore = null,
  fridaySermonFetchImpl = globalThis.fetch,
  dataDir = path.resolve(process.cwd(), '.data'),
  cronSecret = process.env.CRON_SECRET || '',
  geminiApiKey = process.env.GEMINI_API_KEY || '',
} = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), geolocation=(), payment=(), usb=(), interest-cohort=(), microphone=()'
    );
    res.setHeader('Content-Security-Policy', DEFAULT_CSP);
    next();
  });

  const store =
    fridaySermonStore ||
    createFridaySermonStore({
      dataDir,
      geminiApiKey,
      fetchImpl: fridaySermonFetchImpl,
    });

  app.locals.fridaySermonStore = store;

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true, service: 'friday-sermon' });
  });

  app.use(
    '/api/friday-sermon',
    createFridaySermonRouter({
      fridaySermonStore: store,
      cronSecret,
    })
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  if (serveStatic && fs.existsSync(distDir)) {
    app.use(express.static(distDir, { maxAge: '1h', index: false }));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.use((err, _req, res, _next) => {
    console.error('[server]', err instanceof Error ? err.message : String(err));
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  return app;
}
