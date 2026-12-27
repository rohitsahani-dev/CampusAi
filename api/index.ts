import 'dotenv/config';
import { createExpressApp } from '../server/app.ts';

// Single Vercel Function serving all /api/* routes and /widget-embed.js via Express
const { app } = createExpressApp();

export default app;
