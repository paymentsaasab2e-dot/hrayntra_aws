/** Last /candidates list fetch wall time. The header Speed pill used to measure one rAF (~16–50ms). */

export type CandidateListTiming = {
  ms: number;
  at: number;
};

let last: CandidateListTiming | null = null;
const listeners = new Set<(sample: CandidateListTiming | null) => void>();

export function reportCandidateListFetchMs(ms: number) {
  const n = Math.max(1, Math.round(Number(ms) || 0));
  last = { ms: n, at: Date.now() };
  listeners.forEach((fn) => fn(last));
}

export function resetCandidateListFetchMs() {
  last = null;
  listeners.forEach((fn) => fn(null));
}

export function subscribeCandidateListTiming(fn: (sample: CandidateListTiming | null) => void) {
  listeners.add(fn);
  fn(last);
  return () => {
    listeners.delete(fn);
  };
}
