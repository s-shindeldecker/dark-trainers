// Must be imported before Express so the Observability plugin's OpenTelemetry
// auto-instrumentation can patch Express/http as they load. Also loads env.
// See server/launchdarkly.ts for the full rationale.
import { ldClient } from './launchdarkly.js';
import express from 'express';
import cors from 'cors';
import { initAi } from '@launchdarkly/server-sdk-ai';
import { createCardCreatorRouter } from './routes/card-creator.js';
import { createSimulateRouter } from './routes/simulate.js';
import { createSearchRouter } from './routes/search.js';
import { createSearchLabRouter } from './routes/search-lab.js';
import { createSearchLabClickRouter } from './routes/search-lab-click.js';
import { createGridCtaRouter } from './routes/grid-cta.js';

/**
 * Builds and returns the configured Express app. Shared by the local dev
 * server (server/index.ts) and the Vercel serverless function (api/).
 *
 * Serverless-safe: it never calls process.exit() or app.listen(), and it
 * tolerates a slow/failed LaunchDarkly init (routes fall back gracefully).
 */
export async function createApp() {
  const app = express();
  // On Vercel the socket peer is Vercel's proxy, which overwrites
  // x-forwarded-for with the real client IP; trust it so req.ip is the client
  // (the search lab's per-IP limits in lab/guard.ts depend on this). Not set
  // locally, where a client could spoof the header.
  if (process.env.VERCEL) {
    app.set('trust proxy', true);
  }
  app.use(cors());
  app.use(express.json());

  // The LD client (with the Observability plugin) is created at import time in
  // ./launchdarkly.js. It's null only when the SDK key is missing; throw here
  // (not at import time) so the error flows through the callers' error
  // handling — a JSON 500 in api/index.ts, or createApp().catch in
  // server/index.ts — instead of a platform-level module load failure.
  if (!ldClient) {
    throw new Error('LAUNCHDARKLY_SDK_KEY is required. Set it in your environment.');
  }

  try {
    await ldClient.waitForInitialization({ timeout: 10 });
    console.log('[Server] LaunchDarkly SDK initialized.');
  } catch (error) {
    // Don't crash the function — routes use fallback behavior when LD is down.
    console.error('[Server] Failed to initialize LaunchDarkly SDK:', error);
  }

  const aiClient = initAi(ldClient);

  app.use('/api/card-creator', createCardCreatorRouter(ldClient, aiClient));
  app.use('/api/simulate', createSimulateRouter(ldClient));
  app.use('/api/search', createSearchRouter(ldClient));
  app.use('/api/grid-cta', createGridCtaRouter(ldClient));
  app.use('/api/search-lab/click', createSearchLabClickRouter(ldClient));
  app.use('/api/search-lab', createSearchLabRouter(ldClient));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Fallback: any /api request that matched no route returns JSON echoing the
  // path Express saw. Distinguishes an Express route miss from a platform
  // routing miss (which would return Vercel's own HTML 404 instead).
  app.use((req, res) => {
    res.status(404).json({
      error: 'Not found',
      method: req.method,
      url: req.url,
      originalUrl: req.originalUrl,
    });
  });

  return app;
}
