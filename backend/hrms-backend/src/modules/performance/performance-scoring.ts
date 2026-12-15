import {
  SECTION_KEYS,
  SECTION_LABELS,
  SOURCE_PURPOSE,
  weightsToSegments,
  type RatingSegment,
  type SectionKey,
  type SectionWeights,
} from './performance-config';

export type ScoringItem = {
  kind: string;
  refId?: string;
  weight?: number | null;
  managerRating?: number | null;
  notApplicable?: boolean | null;
};

export type SectionResult = {
  key: string;
  label: string;
  purpose?: string;
  source?: string;
  /** Configured weight (percent of the final score) */
  weight: number;
  /** 0-100, or null when nothing is rated / not applicable yet */
  score: number | null;
  /** Share of the final score actually used after re-balancing */
  effectiveWeight: number;
  /** Points this segment added to the final score (after re-balance) */
  contribution?: number | null;
  /** Short explanation, e.g. "3 of 4 goals rated" */
  note?: string;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

function scoreForSource(
  source: string,
  input: {
    items: ScoringItem[];
    taskScore: number;
    taskApplicable: boolean;
    attendanceScore: number;
    overallRating: number;
  },
  segmentId?: string
): { score: number | null; note?: string } {
  const { items } = input;
  const ratedOf = (kind: string) =>
    items.filter((i) => i.kind === kind && !i.notApplicable && (i.managerRating || 0) > 0);
  const allOf = (kind: string) => items.filter((i) => i.kind === kind && !i.notApplicable);

  if (source === 'goals') {
    const rated = ratedOf('GOAL');
    const totalW = rated.reduce((s, i) => s + (i.weight || 0), 0);
    if (rated.length && totalW > 0) {
      return {
        score: rated.reduce((s, i) => s + (i.weight || 0) * (i.managerRating as number) * 20, 0) / totalW,
        note: `${rated.length} of ${allOf('GOAL').length} goals rated`,
      };
    }
    return { score: null, note: items.some((i) => i.kind === 'GOAL') ? 'Goals not rated yet' : 'No approved goals' };
  }

  if (source === 'competencies' || source === 'values') {
    const kind = source === 'competencies' ? 'COMPETENCY' : 'VALUE';
    const rated = ratedOf(kind);
    if (rated.length) {
      return {
        score: (rated.reduce((s, i) => s + (i.managerRating as number), 0) / rated.length) * 20,
        note: `${rated.length} of ${allOf(kind).length} rated`,
      };
    }
    return { score: null, note: items.some((i) => i.kind === kind) ? 'Not rated yet' : 'Not part of this template' };
  }

  if (source === 'tasks') {
    if (input.taskApplicable) return { score: input.taskScore, note: 'From task completion / on-time in the period' };
    return { score: null, note: 'No tasks assigned' };
  }

  if (source === 'attendance') {
    return { score: input.attendanceScore, note: 'From attendance records in the period' };
  }

  if (source === 'overall') {
    if (input.overallRating > 0) {
      return { score: input.overallRating * 20, note: `Manager overall rating ${input.overallRating}/5 → ${input.overallRating * 20}` };
    }
    return { score: null, note: 'Overall rating not given yet' };
  }

  if (source === 'custom') {
    const mine = items.filter((i) => i.kind === 'CUSTOM' && i.refId === segmentId && !i.notApplicable);
    const rated = mine.filter((i) => (i.managerRating || 0) > 0);
    if (rated.length) {
      return {
        score: (rated.reduce((s, i) => s + (i.managerRating as number), 0) / rated.length) * 20,
        note: 'Custom segment rating',
      };
    }
    return { score: null, note: mine.length ? 'Not rated yet' : 'Waiting for rating row' };
  }

  return { score: null, note: 'Unknown segment type' };
}

/**
 * Blends template segments into one 0-100 score.
 * - Segments that cannot be scored yet are left out and remaining weights are re-balanced.
 * - Goal ratings are weighted by each goal's weight; not-applicable goals are skipped.
 */
export function computeSections(input: {
  weights: SectionWeights;
  segments?: RatingSegment[] | null;
  items: ScoringItem[];
  taskScore: number;
  taskApplicable: boolean;
  attendanceScore: number;
  /** Overall 1-5 rating (calibrated > reviewer > manager), 0 when not given yet */
  overallRating: number;
}) {
  const segmentRows: RatingSegment[] =
    Array.isArray(input.segments) && input.segments.length
      ? input.segments.filter((s) => (s.weight || 0) > 0)
      : weightsToSegments(input.weights);

  const sections: SectionResult[] = segmentRows.map((seg) => {
    const { score, note } = scoreForSource(seg.source, input, seg.id);
    return {
      key: seg.id,
      label: seg.label || (seg.source === 'custom' ? 'Custom' : SECTION_LABELS[seg.source as SectionKey] || seg.source),
      purpose: seg.purpose || SOURCE_PURPOSE[seg.source] || undefined,
      source: seg.source,
      weight: seg.weight || 0,
      score,
      effectiveWeight: 0,
      contribution: null,
      note,
    };
  });

  // Legacy path: if no segments were derived, keep old SECTION_KEYS order from weights alone
  if (!sections.length) {
    for (const key of SECTION_KEYS) {
      if (!(input.weights[key] > 0)) continue;
      const { score, note } = scoreForSource(key, input);
      sections.push({
        key,
        label: SECTION_LABELS[key],
        purpose: SOURCE_PURPOSE[key],
        source: key,
        weight: input.weights[key],
        score,
        effectiveWeight: 0,
        contribution: null,
        note,
      });
    }
  }

  const active = sections.filter((s) => s.weight > 0 && s.score !== null);
  const totalWeight = active.reduce((s, x) => s + x.weight, 0);
  let finalScore = 0;
  if (totalWeight > 0) {
    finalScore = active.reduce((s, x) => s + x.weight * (x.score as number), 0) / totalWeight;
    active.forEach((x) => {
      x.effectiveWeight = round1((x.weight / totalWeight) * 100);
      x.contribution = round1(((x.effectiveWeight as number) / 100) * (x.score as number));
    });
  }

  return {
    sections: sections.map((s) => ({
      ...s,
      score: s.score === null ? null : round1(s.score),
      contribution: s.contribution == null ? null : round1(s.contribution),
    })),
    finalScore: Math.round(finalScore),
  };
}
