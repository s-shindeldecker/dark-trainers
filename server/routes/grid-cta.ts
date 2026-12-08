import { Router } from 'express';
import type { LDClient } from '@launchdarkly/node-server-sdk';
import { ldContextFromBody } from '../ld-context.js';
import { getGridCtaGateConfigReceivedAt, instanceStartedAt } from '../launchdarkly.js';
import { BASELINE_COPY, decideGridCta } from '../grid-cta/decide.js';

/**
 * POST /api/grid-cta — server-only decision for the product grid CTA copy.
 *
 * Gate first (`grid-cta-gate`), then the experiment (`grid-cta-copy`) only when
 * the gate says `enter`; see server/grid-cta/decide.ts for the call contract.
 * Neither flag is ever evaluated in the browser.
 *
 * Built like routes/search.ts: the same context builder, a `_served` block per
 * evaluated flag, and an awaited flush before responding on every path, so the
 * exposure survives a serverless freeze. Called once per product-grid mount or
 * identity change — never per card, never from a keystroke path.
 */

const ANONYMOUS_FALLBACK_KEY = 'anonymous-grid-cta-user';

export function createGridCtaRouter(ldClient: LDClient) {
  const router = Router();

  router.post('/', async (req, res) => {
    try {
      const { userContext, sessionKey } = (req.body ?? {}) as {
        userContext?: Record<string, unknown>;
        sessionKey?: string;
      };
      // Same builder as routes/search.ts, so this route buckets the visitor on
      // the same multi{session,user} context. No cast needed: decideGridCta
      // takes the context as unknown and narrows it itself.
      const context = ldContextFromBody(userContext, sessionKey, ANONYMOUS_FALLBACK_KEY);

      const decision = await decideGridCta(ldClient, context);

      try {
        await ldClient.flush();
      } catch (flushErr) {
        console.error('[GridCta] LD flush failed:', flushErr);
      }

      res.json({
        ...decision,
        server_time: new Date().toISOString(),
        gate_config_received_at: getGridCtaGateConfigReceivedAt(),
        instance_started_at: instanceStartedAt,
      });
    } catch (error) {
      console.error('[GridCta] Error:', error);
      // Flush BEFORE responding so any exposure already recorded still ships;
      // respond in `finally` so a failing flush can't change the response.
      try {
        await ldClient.flush();
      } catch (flushErr) {
        console.error('[GridCta] LD flush failed:', flushErr);
      } finally {
        res.status(500).json({
          error: 'Grid CTA decision failed',
          copy: BASELINE_COPY,
          server_time: new Date().toISOString(),
        });
      }
    }
  });

  return router;
}
