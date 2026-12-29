import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createExpressApp } from './server/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');
const port = Number(process.env.PORT || 8090);
const host = process.env.HOST || '127.0.0.1';

const app = createExpressApp({
  serveStatic: true,
  distDir,
  dataDir: path.join(__dirname, '.data'),
});

const server = app.listen(port, host, () => {
  console.log(`Friday Sermon server listening on http://${host}:${port}`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
