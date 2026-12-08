import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { GridCtaCopy } from '../lib/gridCtaCopy';

/**
 * The last server-side grid CTA decision (POST /api/grid-cta), shared between
 * the Products page that requests it and the demo panel that displays it.
 *
 * Same reasoning as ServerSearchLog: grid-cta-gate and grid-cta-copy are
 * server-only flags, so the browser never reads them — it records what the
 * server reported. The panel's "Re-evaluate" bumps `nonce`; the Products page
 * (the only caller of the route) re-requests for the current identity. Off the
 * Products page nothing is mounted to answer, so the button is disabled.
 */

export interface GridCtaServed {
  variation: unknown;
  variationIndex: number | null;
  inExperiment: boolean;
  reasonKind: string | null;
}

export interface GridCtaDecisionRecord {
  copy: GridCtaCopy;
  gate_result: string;
  experiment_variant: 'control' | 'treatment' | null;
  outcome: string;
  _served: Record<string, GridCtaServed>;
  user_key: string | null;
  server_time: string;
  gate_config_received_at: string | null;
  instance_started_at?: string;
}

interface GridCtaDecisionValue {
  decision: GridCtaDecisionRecord | undefined;
  error: string | undefined;
  record: (decision: GridCtaDecisionRecord) => void;
  recordError: (message: string) => void;
  /** Incremented by "Re-evaluate"; the Products page re-requests when it changes. */
  nonce: number;
  reevaluate: () => void;
  /** True while a product grid is mounted (i.e. something will answer reevaluate). */
  gridMounted: boolean;
  setGridMounted: (mounted: boolean) => void;
}

const GridCtaDecisionContext = createContext<GridCtaDecisionValue | undefined>(undefined);

export function GridCtaDecisionProvider({ children }: { children: ReactNode }) {
  const [decision, setDecision] = useState<GridCtaDecisionRecord | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [nonce, setNonce] = useState(0);
  const [gridMounted, setGridMounted] = useState(false);

  const record = useCallback((d: GridCtaDecisionRecord) => {
    setDecision(d);
    setError(undefined);
  }, []);
  const recordError = useCallback((message: string) => setError(message), []);
  const reevaluate = useCallback(() => setNonce((n) => n + 1), []);

  const value = useMemo<GridCtaDecisionValue>(
    () => ({ decision, error, record, recordError, nonce, reevaluate, gridMounted, setGridMounted }),
    [decision, error, record, recordError, nonce, reevaluate, gridMounted],
  );

  return <GridCtaDecisionContext.Provider value={value}>{children}</GridCtaDecisionContext.Provider>;
}

export function useGridCtaDecision(): GridCtaDecisionValue {
  const ctx = useContext(GridCtaDecisionContext);
  if (!ctx) throw new Error('useGridCtaDecision must be used within a GridCtaDecisionProvider');
  return ctx;
}
