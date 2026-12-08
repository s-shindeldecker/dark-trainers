import styled from '@emotion/styled';
import { useGridCtaDecision } from '../../context/GridCtaDecision';
import { LD_SERVER_FLAGS } from '../../lib/ldFlagKeys';

/**
 * Demo panel readout for POST /api/grid-cta: what the server decided, which is
 * exactly what Data Export receives — a gate evaluation for every identified
 * visitor, and a grid-cta-copy evaluation only for those the gate admitted.
 *
 * "Re-evaluate" re-calls the route for the current identity without a reload,
 * so a ramp change in LD (pause/resume) shows up on the next click — once the
 * answering function instance has the new config (see `gate config received`).
 */

const Section = styled.div`
  border-top: 1px solid #2a2a2a;
  padding-top: 0.5rem;
  margin-top: 0.5rem;
`;

const Head = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.35rem;
`;

const Title = styled.div`
  font-size: 0.65rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #737373;
`;

const Btn = styled.button`
  font-size: 0.7rem;
  padding: 0.2rem 0.5rem;
  border-radius: 6px;
  border: 1px solid #333;
  background: #0a0a0a;
  color: #c8f000;
  cursor: pointer;
  &:disabled {
    color: #525252;
    cursor: not-allowed;
  }
`;

const Chain = styled.div`
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.72rem;
  color: #e5e5e5;
  line-height: 1.5;
  word-break: break-word;
`;

const Arrow = styled.span`
  color: #737373;
`;

const Meta = styled.div`
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.65rem;
  color: #8a8a8a;
  margin-top: 0.25rem;
  line-height: 1.45;
  word-break: break-all;
`;

const Hint = styled.p`
  margin: 0.35rem 0 0;
  font-size: 0.68rem;
  color: #737373;
  line-height: 1.4;
`;

function time(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString();
}

export function GridCtaDecisionSection() {
  const { decision, error, reevaluate, gridMounted } = useGridCtaDecision();
  const arm = decision?._served?.[LD_SERVER_FLAGS.gridCtaCopy];

  return (
    <Section>
      <Head>
        <Title>Server decision (what Data Export receives)</Title>
        <Btn
          type="button"
          onClick={reevaluate}
          disabled={!gridMounted}
          title={gridMounted ? 'Re-call /api/grid-cta for the current identity' : 'Open /products to evaluate'}
        >
          Re-evaluate
        </Btn>
      </Head>
      {decision ? (
        <>
          <Chain>
            gate: {decision.gate_result} <Arrow>→</Arrow> experiment:{' '}
            {arm ? (decision.experiment_variant ?? `${String(arm.variation)} (no assignment)`) : 'not evaluated'}{' '}
            <Arrow>→</Arrow> served: {decision.copy.variant}
          </Chain>
          <Meta>
            user_key: {decision.user_key ?? '— (guest)'}
            <br />
            server_time: {time(decision.server_time)}
            <br />
            gate config received: {decision.gate_config_received_at ? time(decision.gate_config_received_at) : 'none since instance start'}
          </Meta>
        </>
      ) : (
        <Hint>No grid decision yet — open /products.</Hint>
      )}
      {error && <Hint style={{ color: '#f87171' }}>Last call failed: {error} (baseline shown)</Hint>}
      <Hint>
        Guests evaluate neither flag. Holdout / outside ramp evaluate only <code>{LD_SERVER_FLAGS.gridCtaGate}</code>;{' '}
        <code>{LD_SERVER_FLAGS.gridCtaCopy}</code> is evaluated only on <code>enter</code>. Gate config time is per server instance.
      </Hint>
    </Section>
  );
}
