/**
 * Tests for the grid CTA gate-then-experiment decision (server/grid-cta/decide.ts).
 * No LaunchDarkly, no network: a fake client records every variationDetail call.
 *
 *   npx tsx scripts/test-grid-cta.ts
 *
 * Exits non-zero on any failure.
 */
import { ldContextFromBody } from '../server/ld-context';
import {
  BASELINE_COPY,
  GRID_CTA_COPY_FLAG,
  GRID_CTA_GATE_FLAG,
  TREATMENT_COPY,
  decideGridCta,
  type DetailLike,
  type VariationDetailClient,
} from '../server/grid-cta/decide';

let failures = 0;
let passes = 0;

function check(name: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passes += 1;
  } else {
    failures += 1;
    console.error(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`);
  }
}

type Responder = DetailLike | Error;

/** Fake client: answers per flag key and records the keys it was asked for. */
function fakeClient(answers: Record<string, Responder>) {
  const calls: string[] = [];
  const client: VariationDetailClient = {
    async variationDetail(key, _ctx, defaultValue) {
      calls.push(key);
      const answer = answers[key];
      if (answer instanceof Error) throw answer;
      return answer ?? { value: defaultValue, variationIndex: null, reason: { kind: 'ERROR', errorKind: 'FLAG_NOT_FOUND' } };
    },
  };
  return { client, calls };
}

const gate = (value: string, kind = 'RULE_MATCH'): DetailLike => ({ value, variationIndex: 0, reason: { kind } });
const arm = (value: string, inExperiment: boolean | undefined): DetailLike => ({
  value,
  variationIndex: value === 'treatment' ? 1 : 0,
  reason: { kind: 'FALLTHROUGH', ...(inExperiment === undefined ? {} : { inExperiment }) },
});

// Contexts built by the real route helper, so the tests exercise the real shapes.
const identified = ldContextFromBody(
  { key: 'fixture-user-001', name: 'Fixture', memberTier: 'standard', anonymous: false },
  'session-abc',
  'anonymous-grid-cta-user',
);
const guest = ldContextFromBody({ key: 'random-anon', anonymous: true }, 'session-abc', 'anonymous-grid-cta-user');
const noSessionNoUser = ldContextFromBody(undefined, undefined, 'anonymous-grid-cta-user');

async function main() {
  // Guest (session-only) → zero flag calls.
  {
    const { client, calls } = fakeClient({ [GRID_CTA_GATE_FLAG]: gate('enter') });
    const d = await decideGridCta(client, guest);
    check('guest: no calls', calls, []);
    check('guest: gate_result', d.gate_result, 'ineligible_no_user');
    check('guest: baseline', d.copy, BASELINE_COPY);
    check('guest: _served empty', d._served, {});
    check('guest: user_key null', d.user_key, null);
  }
  // Route fallback (anonymous user kind, no session) is also ineligible.
  {
    const { client, calls } = fakeClient({ [GRID_CTA_GATE_FLAG]: gate('enter') });
    const d = await decideGridCta(client, noSessionNoUser);
    check('anon fallback: no calls', calls, []);
    check('anon fallback: gate_result', d.gate_result, 'ineligible_no_user');
  }

  // Gate holdout / outside_ramp / error variants → exactly one call, never the experiment flag.
  const oneCallCases: Array<[string, Responder, string]> = [
    ['holdout', gate('holdout'), 'held_out'],
    ['outside_ramp', gate('outside_ramp'), 'outside_ramp'],
    ['error reason', gate('outside_ramp', 'ERROR'), 'evaluation_error'],
    ['unknown value', gate('surprise'), 'evaluation_error'],
    ['thrown', new Error('boom'), 'evaluation_error'],
  ];
  for (const [label, answer, expected] of oneCallCases) {
    const { client, calls } = fakeClient({ [GRID_CTA_GATE_FLAG]: answer, [GRID_CTA_COPY_FLAG]: arm('treatment', true) });
    const d = await decideGridCta(client, identified);
    check(`${label}: one gate call only`, calls, [GRID_CTA_GATE_FLAG]);
    check(`${label}: gate_result`, d.gate_result, expected);
    check(`${label}: baseline`, d.copy, BASELINE_COPY);
    check(`${label}: experiment_variant null`, d.experiment_variant, null);
    check(`${label}: outcome`, d.outcome, 'not_evaluated');
    check(`${label}: no copy _served`, Object.keys(d._served), [GRID_CTA_GATE_FLAG]);
    check(`${label}: user_key`, d.user_key, 'fixture-user-001');
  }

  // Gate enter + inExperiment true → two calls, variant set.
  for (const variant of ['control', 'treatment'] as const) {
    const { client, calls } = fakeClient({ [GRID_CTA_GATE_FLAG]: gate('enter'), [GRID_CTA_COPY_FLAG]: arm(variant, true) });
    const d = await decideGridCta(client, identified);
    check(`enter/${variant}: two calls in order`, calls, [GRID_CTA_GATE_FLAG, GRID_CTA_COPY_FLAG]);
    check(`enter/${variant}: experiment_variant`, d.experiment_variant, variant);
    check(`enter/${variant}: outcome`, d.outcome, 'assigned');
    check(`enter/${variant}: copy`, d.copy, variant === 'treatment' ? TREATMENT_COPY : BASELINE_COPY);
    check(`enter/${variant}: inExperiment reported`, d._served[GRID_CTA_COPY_FLAG]?.inExperiment, true);
  }

  // Gate enter + inExperiment false / undefined / error → no_assignment, baseline.
  const noAssign: Array<[string, Responder]> = [
    ['inExperiment false', arm('treatment', false)],
    ['inExperiment undefined', arm('treatment', undefined)],
    ['copy flag thrown', new Error('boom')],
  ];
  for (const [label, answer] of noAssign) {
    const { client, calls } = fakeClient({ [GRID_CTA_GATE_FLAG]: gate('enter'), [GRID_CTA_COPY_FLAG]: answer });
    const d = await decideGridCta(client, identified);
    check(`${label}: two calls`, calls, [GRID_CTA_GATE_FLAG, GRID_CTA_COPY_FLAG]);
    check(`${label}: gate_result enter`, d.gate_result, 'enter');
    check(`${label}: outcome`, d.outcome, 'no_assignment');
    check(`${label}: experiment_variant null`, d.experiment_variant, null);
    check(`${label}: baseline`, d.copy, BASELINE_COPY);
  }

  // Same inputs twice → identical output.
  {
    const answers = { [GRID_CTA_GATE_FLAG]: gate('enter'), [GRID_CTA_COPY_FLAG]: arm('treatment', true) };
    const first = await decideGridCta(fakeClient(answers).client, identified);
    const second = await decideGridCta(fakeClient(answers).client, identified);
    check('deterministic', second, first);
  }

  console.log(`${passes} passed, ${failures} failed`);
  if (failures > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
