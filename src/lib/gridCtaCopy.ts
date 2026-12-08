/**
 * Copy for the product grid card CTA, shared by the server decision
 * (server/grid-cta/decide.ts) and the browser (ProductCard's pre-response
 * baseline) so the two can never disagree about what "baseline" says.
 *
 * Holds no flag logic: which copy a visitor gets is decided only on the server
 * by grid-cta-gate → grid-cta-copy and returned by POST /api/grid-cta.
 */

export type ServedCopy = 'baseline' | 'treatment';

export interface GridCtaCopy {
  variant: ServedCopy;
  /** CTA on a card that groups several models ("product line"). */
  lineCta: string;
  /** CTA on a single-model card. */
  productCta: string;
}

/** Baseline = the copy ProductCard rendered before this experiment existed. */
export const BASELINE_COPY: GridCtaCopy = {
  variant: 'baseline',
  lineCta: 'Shop the line',
  productCta: 'View drop',
};

export const TREATMENT_COPY: GridCtaCopy = {
  variant: 'treatment',
  lineCta: 'See every colorway →',
  productCta: 'Get this pair →',
};
