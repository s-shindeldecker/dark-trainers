/**
 * Bucket snapshot for the grid CTA program: runs ~200 stable synthetic
 * identities through the REAL decision (server/grid-cta/decide.ts) against the
 * environment behind LAUNCHDARKLY_SDK_KEY, and writes
 * {user_key, gate_result, experiment_variant} per identity.
 *
 *   npx tsx scripts/bucket-snapshot.ts <label>      # e.g. 10pct, 50pct, 0pct, 50pct-again
 *
 * Run it at each ramp step and diff the files: a user's holdout status and
 * experiment arm must never change between runs — only outside_ramp ↔ enter.
 *
 * ⚠ This emits REAL evaluation events: a grid-cta-gate event for every fixture
 * user, and a grid-cta-copy event (an experiment exposure) for every one the
 * gate admits. They reach Data Export like any production traffic. Fixture keys
 * are prefixed `fixture-user-` so they can be filtered out downstream.
 */
import 'dotenv/config';
import { mkdirSync, writeFileSync } from 'node:fs';
import { init } from '@launchdarkly/node-server-sdk';
import { ldContextFromBody } from '../server/ld-context';
import { GRID_CTA_COPY_FLAG, GRID_CTA_GATE_FLAG, decideGridCta } from '../server/grid-cta/decide';

const COUNT = 200;
const label = (process.argv[2] ?? 'run').replace(/[^A-Za-z0-9_-]/g, '_');

async function main() {
  const sdkKey = process.env.LAUNCHDARKLY_SDK_KEY;
  if (!sdkKey) throw new Error('LAUNCHDARKLY_SDK_KEY is required');

  const client = init(sdkKey);
  await client.waitForInitialization({ timeout: 15 });

  const rows: Array<{
    user_key: string;
    gate_result: string;
    experiment_variant: string | null;
    outcome: string;
    gate_reason: string | null;
    copy_in_experiment: boolean | null;
  }> = [];

  for (let i = 1; i <= COUNT; i++) {
    const n = String(i).padStart(3, '0');
    // Same multi{session,user} shape the route builds; session key is stable
    // too, though only the user kind drives bucketing.
    const ctx = ldContextFromBody(
      { key: `fixture-user-${n}`, name: `Fixture ${n}`, memberTier: 'standard', anonymous: false },
      `fixture-session-${n}`,
      'anonymous-grid-cta-user',
    );
    const d = await decideGridCta(client, ctx);
    rows.push({
      user_key: d.user_key ?? `fixture-user-${n}`,
      gate_result: d.gate_result,
      experiment_variant: d.experiment_variant,
      outcome: d.outcome,
      gate_reason: d._served[GRID_CTA_GATE_FLAG]?.reasonKind ?? null,
      copy_in_experiment: d._served[GRID_CTA_COPY_FLAG]?.inExperiment ?? null,
    });
  }

  await client.flush();
  await client.close();

  const tally: Record<string, number> = {};
  for (const r of rows) {
    const k = r.gate_result === 'enter' ? `enter/${r.experiment_variant ?? 'no_assignment'}` : r.gate_result;
    tally[k] = (tally[k] ?? 0) + 1;
  }

  if (rows.every((r) => r.gate_reason === 'OFF')) {
    console.warn('WARNING: grid-cta-gate is OFF for every fixture — is this the right environment?');
  }

  mkdirSync('snapshots', { recursive: true });
  const file = `snapshots/bucket-snapshot-${label}.json`;
  writeFileSync(
    file,
    JSON.stringify(
      {
        label,
        taken_at: new Date().toISOString(),
        count: rows.length,
        tally,
        // The diffable part: only these three fields per user.
        users: rows.map(({ user_key, gate_result, experiment_variant }) => ({ user_key, gate_result, experiment_variant })),
      },
      null,
      2,
    ) + '\n',
  );

  console.log(`wrote ${file}`);
  console.log('tally', tally);

  // Four named examples, read from this run — never assumed.
  const pick = (pred: (r: (typeof rows)[number]) => boolean) => rows.find(pred)?.user_key ?? '(none in this run)';
  console.log('examples:');
  console.log('  held out     ', pick((r) => r.gate_result === 'held_out'));
  console.log('  outside ramp ', pick((r) => r.gate_result === 'outside_ramp'));
  console.log('  control      ', pick((r) => r.experiment_variant === 'control'));
  console.log('  treatment    ', pick((r) => r.experiment_variant === 'treatment'));
  const unassigned = rows.filter((r) => r.outcome === 'no_assignment').length;
  if (unassigned > 0) {
    console.log(`  note: ${unassigned} entered user(s) got no assignment (experiment not running / not in experiment)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
