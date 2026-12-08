/**
 * Gate-then-experiment decision for the product grid CTA copy.
 *
 * Pure: no Express, no timestamps, no module state. The only side effect is
 * whatever the injected client's `variationDetail` does (with the real Node SDK,
 * that is an evaluation event — the exposure Data Export receives). So the order
 * and number of calls here IS the exposure contract:
 *
 *   - no `user` kind (guest)            → zero flag calls
 *   - gate = holdout / outside_ramp / error → one call, never `grid-cta-copy`
 *   - gate = enter                       → two calls
 *
 * Never evaluate `grid-cta-copy` speculatively and discard it: that would emit
 * an exposure for someone the gate kept out, which is exactly what the program
 * holdout exists to prevent.
 *
 * Custom program holdout, NOT LaunchDarkly's native Holdouts: membership comes
 * from the gate flag's first rule (segment `demo-program-holdout`), and both
 * flags bucket on the `user` kind so ramping the gate never reshuffles anyone.
 */

import { BASELINE_COPY, TREATMENT_COPY, type GridCtaCopy } from '../../src/lib/gridCtaCopy.js';

export { BASELINE_COPY, TREATMENT_COPY, type GridCtaCopy };

export const GRID_CTA_GATE_FLAG = 'grid-cta-gate';
export const GRID_CTA_COPY_FLAG = 'grid-cta-copy';

export const GATE_DEFAULT = 'outside_ramp';
export const COPY_DEFAULT = 'control';

const GATE_VALUES = ['holdout', 'enter', 'outside_ramp'] as const;
type GateValue = (typeof GATE_VALUES)[number];

export type GateResult =
  | 'ineligible_no_user'
  | 'evaluation_error'
  | 'held_out'
  | 'outside_ramp'
  | 'enter';

/** Analytics outcome: holdout and control render the same copy but stay distinct here. */
export type GridCtaOutcome = 'not_evaluated' | 'no_assignment' | 'assigned';

export type ExperimentVariant = 'control' | 'treatment';

/** The subset of an LD evaluation detail this module reads. */
export interface DetailLike {
  value: unknown;
  variationIndex?: number | null;
  reason?: { kind?: string; inExperiment?: boolean; errorKind?: string } | null;
}

/** Injected client: only `variationDetail`, so tests can pass a recording fake. */
export interface VariationDetailClient {
  variationDetail(key: string, context: unknown, defaultValue: unknown): Promise<DetailLike>;
}

export interface ServedRecord {
  variation: unknown;
  variationIndex: number | null;
  inExperiment: boolean;
  reasonKind: string | null;
}

export interface GridCtaDecision {
  copy: GridCtaCopy;
  gate_result: GateResult;
  experiment_variant: ExperimentVariant | null;
  outcome: GridCtaOutcome;
  /** One entry per flag actually evaluated — absent keys were never called. */
  _served: { [GRID_CTA_GATE_FLAG]?: ServedRecord; [GRID_CTA_COPY_FLAG]?: ServedRecord };
  user_key: string | null;
}

/**
 * The `user` key the decision buckets on, or null for a guest. An anonymous
 * user (the route's last-resort fallback context) counts as no user: it is not
 * a stable identity, so it must not enter the program.
 */
export function userKeyOf(ctx: unknown): string | null {
  type UserLike = { key?: unknown; anonymous?: unknown };
  if (!ctx || typeof ctx !== 'object') return null;
  const c = ctx as { kind?: unknown; user?: UserLike } & UserLike;
  const user: UserLike | undefined = c.kind === 'user' ? c : c.kind === 'multi' ? c.user : undefined;
  if (!user || typeof user.key !== 'string' || user.key.length === 0) return null;
  if (user.anonymous === true) return null;
  return user.key;
}

function served(detail: DetailLike): ServedRecord {
  return {
    variation: detail.value,
    variationIndex: typeof detail.variationIndex === 'number' ? detail.variationIndex : null,
    inExperiment: detail.reason?.inExperiment === true,
    reasonKind: detail.reason?.kind ?? null,
  };
}

/** Never throws: a thrown evaluation is reported as an ERROR detail. */
async function safeDetail(
  ld: VariationDetailClient,
  key: string,
  ctx: unknown,
  defaultValue: unknown,
): Promise<DetailLike> {
  try {
    return await ld.variationDetail(key, ctx, defaultValue);
  } catch {
    return { value: defaultValue, variationIndex: null, reason: { kind: 'ERROR', errorKind: 'EXCEPTION' } };
  }
}

function baseline(
  gate_result: GateResult,
  user_key: string | null,
  _served: GridCtaDecision['_served'] = {},
  outcome: GridCtaOutcome = 'not_evaluated',
): GridCtaDecision {
  return { copy: BASELINE_COPY, gate_result, experiment_variant: null, outcome, _served, user_key };
}

export async function decideGridCta(ld: VariationDetailClient, ctx: unknown): Promise<GridCtaDecision> {
  const user_key = userKeyOf(ctx);
  if (user_key === null) return baseline('ineligible_no_user', null);

  const gate = await safeDetail(ld, GRID_CTA_GATE_FLAG, ctx, GATE_DEFAULT);
  const gateServed = { [GRID_CTA_GATE_FLAG]: served(gate) };
  const gateValue = gate.value as GateValue;

  if (gate.reason?.kind === 'ERROR' || !GATE_VALUES.includes(gateValue)) {
    return baseline('evaluation_error', user_key, gateServed);
  }
  if (gateValue === 'holdout') return baseline('held_out', user_key, gateServed);
  if (gateValue === 'outside_ramp') return baseline('outside_ramp', user_key, gateServed);

  // gate === 'enter': the only path that evaluates the experiment flag.
  const arm = await safeDetail(ld, GRID_CTA_COPY_FLAG, ctx, COPY_DEFAULT);
  const bothServed = { ...gateServed, [GRID_CTA_COPY_FLAG]: served(arm) };
  const armValue = arm.value;

  if (
    arm.reason?.kind === 'ERROR' ||
    arm.reason?.inExperiment !== true ||
    (armValue !== 'control' && armValue !== 'treatment')
  ) {
    return baseline('enter', user_key, bothServed, 'no_assignment');
  }

  return {
    copy: armValue === 'treatment' ? TREATMENT_COPY : BASELINE_COPY,
    gate_result: 'enter',
    experiment_variant: armValue,
    outcome: 'assigned',
    _served: bothServed,
    user_key,
  };
}
