import { SCORE_WEIGHTS } from './performanceCalculator';

/** Default 5-point rating scale (Indian corporate convention). */
export const RATING_SCALE = [
  { value: 5, label: 'Outstanding', description: 'Consistently exceeds all expectations; role model' },
  { value: 4, label: 'Exceeds Expectations', description: 'Frequently goes beyond what is expected' },
  { value: 3, label: 'Meets Expectations', description: 'Delivers what the role requires' },
  { value: 2, label: 'Needs Improvement', description: 'Partially meets expectations; support needed' },
  { value: 1, label: 'Unsatisfactory', description: 'Does not meet expectations' },
] as const;

export const SCORE_BANDS = [
  { min: 90, label: 'Outstanding' },
  { min: 75, label: 'Exceeds Expectations' },
  { min: 60, label: 'Meets Expectations' },
  { min: 0, label: 'Needs Improvement' },
] as const;

export const CYCLE_TYPES = ['monthly', 'quarterly', 'half_yearly', 'annual'] as const;
export type ReviewCycleType = (typeof CYCLE_TYPES)[number];

export const CYCLE_STATUS = {
  DRAFT: 'DRAFT',
  GOAL_SETTING: 'GOAL_SETTING',
  IN_PROGRESS: 'IN_PROGRESS',
  PUBLISHED: 'PUBLISHED',
  CLOSED: 'CLOSED',
} as const;

export const REVIEW_STATUS = {
  SELF: 'Pending Self Review',
  MANAGER: 'Pending Manager Review',
  REVIEWER: 'Pending Reviewer Review',
  HR_PUBLISH: 'Pending HR Publish',
  COMPLETED: 'Completed',
} as const;

export const MIN_COMMENT_LENGTH = 10;
/** Ratings at the extremes (1 or 5) must be justified in more detail. */
export const EXTREME_COMMENT_LENGTH = 40;

export const SECTION_KEYS = ['goals', 'competencies', 'values', 'tasks', 'attendance', 'overall'] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];
export type SegmentSource = SectionKey | 'custom';

export const SECTION_LABELS: Record<SectionKey, string> = {
  goals: 'Goals / KRAs',
  competencies: 'Competencies',
  values: 'Values',
  tasks: 'Task delivery (system)',
  attendance: 'Attendance (system)',
  overall: 'Overall manager rating',
};

export const SOURCE_PURPOSE: Record<SegmentSource, string> = {
  goals: 'What the person delivered against agreed goals and KRAs. Manager rates each goal; score is weighted by goal weight.',
  competencies: 'How the person works — skills and behaviours from your competency library. Simple average of rated items.',
  values: 'How well they live company values. Simple average of rated value items.',
  tasks: 'System score from assigned tasks in the review period (completion and on-time). No manual rating.',
  attendance: 'System score from attendance in the review period (presence and punctuality). No manual rating.',
  overall: 'Manager’s single judgment rating (1–5) for the whole review. Used when you want a catch-all human score.',
  custom: 'A segment you named. Manager gives one 1–5 rating for this segment during the review.',
};

/** One rating block in a template. Built-in sources map to system scoring; custom is a freeform rating. */
export type RatingSegment = {
  id: string;
  label: string;
  purpose: string;
  source: SegmentSource;
  weight: number;
};

export type SectionWeights = Record<SectionKey, number>;

/** Default automated-review segment sources (Performance / Behaviour / Attendance). */
export const DEFAULT_ENABLED_SEGMENTS = ['goals', 'competencies', 'attendance'] as const;

export const SEGMENT_TOGGLE_OPTIONS: { source: SectionKey; label: string; hint: string }[] = [
  { source: 'goals', label: 'Performance (Goals / KRAs)', hint: 'Manager ratings on intentional goals' },
  { source: 'competencies', label: 'Behaviour (Competencies)', hint: 'Average of competency ratings' },
  { source: 'attendance', label: 'Attendance (system)', hint: 'From attendance records in the period' },
  { source: 'values', label: 'Values', hint: 'Optional company-values ratings' },
  { source: 'tasks', label: 'Task delivery (system)', hint: 'From assigned tasks in the period' },
  { source: 'overall', label: 'Manager judgment', hint: 'Single overall 1–5 from the manager' },
];

/**
 * Keep only selected sources from a template segment list and re-scale weights to 100%.
 * Custom segments are kept only when `custom` is in enabledSources (or enabledSources empty = keep all).
 */
export function filterSegmentsByEnabled(
  segments: RatingSegment[],
  enabledSources: string[] | null | undefined
): RatingSegment[] {
  if (!Array.isArray(enabledSources) || enabledSources.length === 0) return segments;
  const allow = new Set(enabledSources.map((s) => String(s).toLowerCase()));
  const kept = segments.filter((s) => {
    const src = String(s.source || '').toLowerCase();
    // Keep custom template segments; cycle toggles only cover the built-in sources.
    if (src === 'custom') return true;
    return allow.has(src);
  });
  if (!kept.length) return segments;
  const total = kept.reduce((sum, s) => sum + (Number(s.weight) || 0), 0);
  if (total <= 0) return kept;
  const scaled = kept.map((s) => ({
    ...s,
    weight: Math.round(((Number(s.weight) || 0) / total) * 1000) / 10,
  }));
  // Fix 1-decimal rounding drift so weights still total 100.
  const sum = scaled.reduce((acc, s) => acc + s.weight, 0);
  if (scaled.length && Math.abs(sum - 100) > 0.01) {
    const fixed = Math.round((scaled[scaled.length - 1].weight + (100 - sum)) * 10) / 10;
    scaled[scaled.length - 1] = { ...scaled[scaled.length - 1], weight: fixed };
  }
  return scaled;
}

export function normalizeEnabledSegments(input: any): string[] {
  const allowed = new Set([...SECTION_KEYS, 'custom']);
  const list = Array.isArray(input) ? input.map((x) => String(x || '').toLowerCase().trim()).filter((x) => allowed.has(x)) : [];
  const unique = Array.from(new Set(list));
  return unique.length ? unique : [...DEFAULT_ENABLED_SEGMENTS];
}

/** The three starter segments most Indian teams start with. */
export const BASIC_SEGMENTS: RatingSegment[] = [
  {
    id: 'performance',
    label: 'Performance',
    purpose: SOURCE_PURPOSE.goals,
    source: 'goals',
    weight: 50,
  },
  {
    id: 'behaviour',
    label: 'Behaviour',
    purpose: SOURCE_PURPOSE.competencies,
    source: 'competencies',
    weight: 30,
  },
  {
    id: 'attendance',
    label: 'Attendance',
    purpose: SOURCE_PURPOSE.attendance,
    source: 'attendance',
    weight: 20,
  },
];

const SOURCE_SET = new Set<string>([...SECTION_KEYS, 'custom']);

function round1(n: number) {
  return Math.round(n * 10) / 10;
}

/** Build friendly segment rows from the old fixed weight object (for templates created before segments). */
export function weightsToSegments(weights: SectionWeights): RatingSegment[] {
  return SECTION_KEYS.filter((k) => (weights[k] || 0) > 0).map((k) => ({
    id: k,
    label: SECTION_LABELS[k],
    purpose: SOURCE_PURPOSE[k],
    source: k,
    weight: weights[k],
  }));
}

/** Collapse segments into the fixed TemplateWeights composite (custom weight is not stored there). */
export function segmentsToWeights(segments: RatingSegment[]): SectionWeights {
  const weights = Object.fromEntries(SECTION_KEYS.map((k) => [k, 0])) as SectionWeights;
  for (const s of segments) {
    if (s.source !== 'custom' && SECTION_KEYS.includes(s.source as SectionKey)) {
      weights[s.source as SectionKey] = round1(weights[s.source as SectionKey] + s.weight);
    }
  }
  return weights;
}

/** Throws when segment rows are invalid. Returns cleaned segments + derived weights. */
export function validateSegments(input: any): { segments: RatingSegment[]; weights: SectionWeights } {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error('Add at least one rating segment');
  }
  const usedSources = new Set<string>();
  const segments: RatingSegment[] = [];
  let total = 0;

  for (const raw of input) {
    const source = String(raw?.source || '').trim() as SegmentSource;
    if (!SOURCE_SET.has(source)) throw new Error(`Unknown segment type: ${source || '(empty)'}`);
    const label = String(raw?.label || '').trim() || (source === 'custom' ? 'Custom segment' : SECTION_LABELS[source as SectionKey]);
    if (label.length < 2) throw new Error('Each segment needs a short name');
    const weight = Number(raw?.weight ?? 0);
    if (!isFinite(weight) || weight < 0 || weight > 100) {
      throw new Error(`Weight for "${label}" must be between 0 and 100`);
    }
    if (weight === 0) continue;
    if (source !== 'custom') {
      if (usedSources.has(source)) {
        throw new Error(`"${SECTION_LABELS[source as SectionKey]}" can only appear once. Edit its weight instead of adding it again.`);
      }
      usedSources.add(source);
    }
    const id =
      String(raw?.id || '').trim() ||
      (source === 'custom' ? `custom-${Date.now()}-${segments.length}` : source);
    const purpose = String(raw?.purpose || '').trim() || SOURCE_PURPOSE[source];
    segments.push({ id, label, purpose, source, weight: round1(weight) });
    total += round1(weight);
  }

  if (!segments.length) throw new Error('Add at least one segment with a weight above 0');
  if (Math.abs(total - 100) > 0.01) {
    throw new Error(`Segment weights must total 100% (currently ${round1(total)}%)`);
  }

  return { segments, weights: segmentsToWeights(segments) };
}

/** Typical share of each rating used as calibration guidance (bell-curve-ish). */
export const DEFAULT_DISTRIBUTION_GUIDE: Record<string, number> = { '5': 5, '4': 20, '3': 50, '2': 20, '1': 5 };

export const GOAL_RULES = { minGoals: 1, maxGoals: 10, minWeight: 5, totalWeight: 100 } as const;

/** Intentional goal flavours managers / PMs assign on the Goals tab. */
export const GOAL_TYPES = ['INDIVIDUAL', 'TEAM', 'PROJECT', 'SPRINT', 'QUARTER'] as const;
export type GoalType = (typeof GOAL_TYPES)[number];
export const GOAL_TYPE_LABELS: Record<GoalType, string> = {
  INDIVIDUAL: 'Individual',
  TEAM: 'Team goal',
  PROJECT: 'Project goal',
  SPRINT: 'Sprint goal',
  QUARTER: 'Quarter goal',
};

/** Throws when weights are not whole-valid and do not total 100. */
export function validateWeights(input: any): SectionWeights {
  const weights = {} as SectionWeights;
  let total = 0;
  for (const key of SECTION_KEYS) {
    const v = Number(input?.[key] ?? 0);
    if (!isFinite(v) || v < 0 || v > 100) throw new Error(`Weight for ${SECTION_LABELS[key]} must be between 0 and 100`);
    weights[key] = Math.round(v * 10) / 10;
    total += weights[key];
  }
  if (Math.abs(total - 100) > 0.01) throw new Error(`Section weights must total 100% (currently ${Math.round(total * 10) / 10}%)`);
  return weights;
}

export function getPerformanceConfig() {
  return {
    ratingScale: RATING_SCALE,
    scoreBands: SCORE_BANDS,
    cycleTypes: CYCLE_TYPES,
    weights: SCORE_WEIGHTS,
    commentRules: { min: MIN_COMMENT_LENGTH, extreme: EXTREME_COMMENT_LENGTH },
    sections: SECTION_KEYS.map((key) => ({ key, label: SECTION_LABELS[key], purpose: SOURCE_PURPOSE[key] })),
    basicSegments: BASIC_SEGMENTS,
    defaultEnabledSegments: [...DEFAULT_ENABLED_SEGMENTS],
    segmentToggleOptions: SEGMENT_TOGGLE_OPTIONS,
    sourcePurpose: SOURCE_PURPOSE,
    goalRules: GOAL_RULES,
    goalTypes: GOAL_TYPES.map((t) => ({ value: t, label: GOAL_TYPE_LABELS[t] })),
    distributionGuide: DEFAULT_DISTRIBUTION_GUIDE,
  };
}

/** Validates a 1–5 rating and its justification comment. Throws a user-friendly error. */
export function validateRatingInput(rating: unknown, comments: unknown, who: string) {
  const value = Number(rating);
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    throw new Error('Rating must be a whole number from 1 to 5');
  }
  const text = String(comments ?? '').trim();
  if (text.length < MIN_COMMENT_LENGTH) {
    throw new Error(`${who} comments are required (at least ${MIN_COMMENT_LENGTH} characters)`);
  }
  if ((value === 1 || value === 5) && text.length < EXTREME_COMMENT_LENGTH) {
    throw new Error(
      `A rating of ${value} needs a detailed justification (at least ${EXTREME_COMMENT_LENGTH} characters)`
    );
  }
  return { rating: value, comments: text };
}
