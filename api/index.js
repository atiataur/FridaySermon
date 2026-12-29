import { createExpressApp } from '../server/app.js';

const app = createExpressApp({ serveStatic: false });

export default app;
