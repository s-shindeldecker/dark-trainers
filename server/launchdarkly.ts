// Load environment variables before anything reads process.env. This module is
// imported first (before Express) everywhere the server is built, so this is
// the earliest point env is needed.
import 'dotenv/config';
import { init, type LDClient } from '@launchdarkly/node-server-sdk';
import { Observability } from '@launchdarkly/observability-node';

/**
 * Initializes the LaunchDarkly Node SDK with the server-side Observability
 * plugin, in its own module so it can be imported *before* Express.
 *
 * Why a dedicated module: the Observability plugin sets up OpenTelemetry
 * auto-instrumentation during init(), and OTel can only patch modules
 * (`express`, `http`) that are loaded *after* that instrumentation is
 * registered. If Express is imported before the SDK initializes, route and
 * middleware traces are never captured. LaunchDarkly documents this exact
 * pattern for Express users:
 * https://launchdarkly.com/docs/sdk/observability/node-js
 *
 * Consumers must import this module before importing Express (see server/app.ts).
 *
 * Note: we deliberately do NOT throw here when the SDK key is missing. Throwing
 * at module-load time would happen before the try/catch in api/index.ts (and
 * before createApp().catch in server/index.ts), turning a controlled 500 into a
 * platform-level module load error. Instead we export `null` and let
 * createApp() raise a caught error. See server/app.ts.
 */
const LD_SDK_KEY = process.env.LAUNCHDARKLY_SDK_KEY;

export const ldClient: LDClient | null = LD_SDK_KEY
  ? init(LD_SDK_KEY, {
      plugins: [
        new Observability({
          serviceName: 'dark-trainers-api',
          // Recommended: the latest deployed git SHA. Vercel provides this at
          // build and runtime; falls back to a local-dev marker off-platform.
          serviceVersion: process.env.VERCEL_GIT_COMMIT_SHA || 'local-dev',
        }),
      ],
    })
  : null;

/**
 * When THIS process last received a changed `grid-cta-gate` config from the
 * LaunchDarkly stream (null = no change seen since the instance started). Lets
 * the demo panel show whether the instance that answered has the new ramp yet.
 *
 * Per-instance on serverless: each warm Vercel function instance has its own
 * SDK, stream and copy of this value, and a fresh instance starts at null.
 */
let gridCtaGateConfigReceivedAt: string | null = null;
export const instanceStartedAt = new Date().toISOString();

// The SDK's initial data load also emits `update:<key>` for every flag. Only
// count updates after initialization, so the timestamp means "a config CHANGE
// arrived", not "the instance booted".
let ldInitialized = false;
ldClient
  ?.waitForInitialization({ timeout: 10 })
  .then(() => {
    ldInitialized = true;
  })
  .catch(() => {
    /* app.ts logs init failures; leave the signal unset */
  });

ldClient?.on('update:grid-cta-gate', () => {
  if (!ldInitialized) return;
  gridCtaGateConfigReceivedAt = new Date().toISOString();
});

export function getGridCtaGateConfigReceivedAt(): string | null {
  return gridCtaGateConfigReceivedAt;
}
