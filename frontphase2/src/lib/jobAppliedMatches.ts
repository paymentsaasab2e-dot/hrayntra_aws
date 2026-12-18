import { apiCreateMatch, apiGetMatches, apiResolveMatchForSubmit, type BackendMatch } from './api';
import {
  apiGetPipelineStages,
  type PipelineStageWithEntries,
} from './api/pipeline';
import type { JobCandidateItem } from '../components/drawers/JobDetailsDrawer';
import { normalizeMatchDisplayScore } from '../components/matches/types';
import {
  pickCandidateOwnerLabel,
  resolveCandidateExperienceYears,
  resolveCandidateLocationLabel,
} from './candidateListMapping';
import { extractApiData, isValidObjectId } from './mapCandidateProfile';
import { isSubmittedToClientStage } from '../utils/candidateStage';
import { formatDateTimeDMY } from '../utils/dateDisplay';

/** Map portal/CRM application enum to pipeline stage label. */
export function mapApplicationStatusToCrmStage(status?: string | null): string {
  const key = String(status || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');
  switch (key) {
    case 'SUBMITTED':
    case 'UNDER_REVIEW':
    case 'REVIEWED':
      return 'Applied';
    case 'SHORTLISTED':
      return 'Shortlisted';
    case 'ASSESSMENT':
      return 'Screening';
    case 'INTERVIEW':
      return 'Interviewing';
    case 'FINAL_DECISION':
      return 'Offer';
    case 'SELECTED':
      return 'Hired';
    case 'REJECTED':
      return 'Rejected';
    default:
      return '';
  }
}

function matchTimestamp(match: BackendMatch): string {
  const raw =
    (match as { createdAt?: string; updatedAt?: string }).createdAt ||
    (match as { updatedAt?: string }).updatedAt ||
    '';
  return String(raw || '').trim();
}

function jobCandidateAddedAtMs(row: JobCandidateItem): number {
  const added = Date.parse(String(row.addedAt || ''));
  if (Number.isFinite(added) && added > 0) return added;
  const last = Date.parse(String(row.lastActivity || ''));
  return Number.isFinite(last) && last > 0 ? last : 0;
}

function sortJobCandidatesChronologically(rows: JobCandidateItem[]): JobCandidateItem[] {
  return [...rows].sort((a, b) => jobCandidateAddedAtMs(b) - jobCandidateAddedAtMs(a));
}

function formatJobCandidateActivity(value?: string | null): string {
  const raw = String(value || '').trim();
  if (!raw || raw === '—') return '—';
  return formatDateTimeDMY(raw) || raw;
}

function jobDrawerStageRank(stage: string): number {
  const s = String(stage || '').trim().toLowerCase();
  if (!s || s === 'new') return 0;
  if (s.includes('reject')) return 70;
  if (s.includes('hire') || s.includes('placed') || s.includes('joined')) return 60;
  if (s.includes('offer')) return 50;
  if (s.includes('interview') && s.includes('complet')) return 45;
  if (isSubmittedToClientStage(s)) return 42;
  if (s.includes('interview')) return 40;
  if (s.includes('screen') || s.includes('short') || s.includes('long')) return 30;
  if (s.includes('submit')) return 30;
  if (s.includes('applied') || s.includes('apply')) return 20;
  return 15;
}

function pickLaterJobDrawerStage(...stages: Array<string | null | undefined>): string {
  let best = '';
  let bestRank = -1;
  for (const stage of stages) {
    const raw = String(stage || '').trim();
    if (!raw || isMatchWorkflowStatus(raw)) continue;
    const label = resolveJobCandidateDisplayStage(raw);
    const rank = jobDrawerStageRank(label);
    if (rank > bestRank) {
      bestRank = rank;
      best = label;
    }
  }
  return best;
}

/** Stage label for job drawer / candidates tab — linked rows default to Applied. */
export function resolveJobCandidateDisplayStage(currentStage?: string | null): string {
  const normalized = String(currentStage || '').trim();
  if (!normalized || normalized.toLowerCase() === 'new') return 'Applied';
  const fromApp = mapApplicationStatusToCrmStage(normalized);
  if (fromApp) return fromApp;
  return normalized;
}

export function isJobAppliedDisplayStage(stage?: string | null): boolean {
  return resolveJobCandidateDisplayStage(stage) === 'Applied';
}

/** Match row workflow status — not the candidate CRM pipeline stage. */
export function isMatchWorkflowStatus(status?: string | null): boolean {
  const key = String(status || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');
  if (!key) return false;
  return (
    key === 'SUGGESTED' ||
    key === 'SHORTLISTED' ||
    key === 'REVIEWED' ||
    key === 'REJECTED' ||
    key === 'SELECTED' ||
    key === 'SUBMITTED' ||
    key.startsWith('SENT_TO_PIPELINE')
  );
}

/** Job drawer stage: CRM candidate stage first, never raw match status like SUGGESTED. */
export function resolveJobCandidateStageFromMatchRow(
  match: {
    status?: string | null;
    candidateStage?: string | null;
    candidate?: { stage?: string | null } | null;
  },
  existingStage?: string | null,
): string {
  const existingTrimmed = String(existingStage || '').trim();
  if (existingTrimmed && !isMatchWorkflowStatus(existingTrimmed)) {
    return resolveJobCandidateDisplayStage(existingTrimmed);
  }

  const displayStatus = String(match.status || '').trim();
  const crmStage = String(match.candidateStage || match.candidate?.stage || '').trim();
  if (crmStage && !isMatchWorkflowStatus(crmStage)) {
    return resolveJobCandidateDisplayStage(crmStage);
  }

  const fromMatchEnum = mapApplicationStatusToCrmStage(displayStatus);
  if (fromMatchEnum && !isMatchWorkflowStatus(displayStatus)) {
    return fromMatchEnum;
  }

  if (displayStatus && !isMatchWorkflowStatus(displayStatus)) {
    return resolveJobCandidateDisplayStage(displayStatus);
  }

  return resolveJobCandidateDisplayStage(crmStage || existingTrimmed || 'Applied');
}

/** True when a match row represents a real job link (applied/manual), not AI score-only. */
export function isJobLinkedBackendMatch(match: {
  evaluation?: unknown;
  createdById?: string | null;
}): boolean {
  const evaluation = match?.evaluation;
  if (evaluation && typeof evaluation === 'object' && evaluation !== null && 'origin' in evaluation) {
    const origin = String((evaluation as { origin?: string }).origin || '').toLowerCase();
    if (origin === 'ai' || origin === 'tenant' || origin === 'phase1') return false;
    if (origin === 'applied') return true;
  }
  return Boolean(match?.createdById);
}

export function parseJobCandidateScore(score: string | number | undefined): number {
  if (typeof score === 'number' && Number.isFinite(score)) {
    return normalizeMatchDisplayScore(score);
  }
  const normalized = String(score ?? '')
    .replace(/%/g, '')
    .trim();
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? normalizeMatchDisplayScore(parsed) : 0;
}

type MatchEvaluationLike = {
  finalScore?: unknown;
  merged?: { finalScore?: unknown };
  pending?: unknown;
};

function readMatchEvaluation(match: BackendMatch): MatchEvaluationLike | null {
  const evaluation = (match as BackendMatch & { evaluation?: unknown }).evaluation;
  if (!evaluation || typeof evaluation !== 'object') return null;
  return evaluation as MatchEvaluationLike;
}

/** Prefer 4-pass engine final score over legacy/raw match.score (same as Matches page). */
export function resolveBackendMatchDisplayScore(match: BackendMatch): number {
  const fromEngine = Number(match.explanation?.aiEngine?.confidenceScore);
  if (Number.isFinite(fromEngine) && fromEngine > 0) {
    return normalizeMatchDisplayScore(fromEngine);
  }
  const ev = readMatchEvaluation(match);
  if (ev && !ev.pending) {
    const final = Number(ev.finalScore ?? ev.merged?.finalScore);
    if (Number.isFinite(final) && final > 0) {
      return normalizeMatchDisplayScore(final);
    }
  }
  return normalizeMatchDisplayScore(match.score);
}

function backendMatchHasEngineScore(match: BackendMatch): boolean {
  if (match.explanation?.aiEngine && Number(match.explanation.aiEngine.confidenceScore) > 0) {
    return true;
  }
  const ev = readMatchEvaluation(match);
  if (!ev || ev.pending) return false;
  const final = Number(ev.finalScore ?? ev.merged?.finalScore);
  return Number.isFinite(final) && final > 0;
}

/** Prefer engine-evaluated rows over inflated legacy scores (do not pick max %). */
function preferAccurateMatchRow(prev: BackendMatch, next: BackendMatch): BackendMatch {
  const prevEngine = backendMatchHasEngineScore(prev);
  const nextEngine = backendMatchHasEngineScore(next);
  if (nextEngine && !prevEngine) return next;
  if (prevEngine && !nextEngine) return prev;
  const prevTs = Date.parse(String((prev as { updatedAt?: string }).updatedAt || '')) || 0;
  const nextTs = Date.parse(String((next as { updatedAt?: string }).updatedAt || '')) || 0;
  if (nextTs !== prevTs) return nextTs > prevTs ? next : prev;
  return resolveBackendMatchDisplayScore(next) >= resolveBackendMatchDisplayScore(prev) ? next : prev;
}

export function unwrapMatchRows(response: unknown): BackendMatch[] {
  const payload = (response as { data?: unknown })?.data ?? response;
  if (Array.isArray(payload)) return payload as BackendMatch[];
  if (payload && typeof payload === 'object') {
    const nested = payload as { data?: unknown; items?: unknown };
    if (Array.isArray(nested.data)) return nested.data as BackendMatch[];
    if (Array.isArray(nested.items)) return nested.items as BackendMatch[];
  }
  return [];
}

function pickRealMatchId(rows: BackendMatch[], candidateId: string): string | null {
  const existing = rows.find((row) => String(row.candidateId || '') === candidateId);
  const rawId = String(existing?.id || '');
  if (rawId && !rawId.startsWith('applied-pending-')) return rawId;
  return null;
}

export function backendMatchToJobCandidateItem(
  match: BackendMatch,
  fallbackRecruiter = 'Unassigned',
): JobCandidateItem {
  const numericScore = resolveBackendMatchDisplayScore(match);
  const score = numericScore > 0 ? `${numericScore}%` : '-';
  const resolvedStage = resolveJobCandidateStageFromMatchRow({
    status: match.status,
    candidateStage: match.candidateStage,
    candidate: match.candidate,
  });
  return {
    id: match.candidateId || match.id,
    candidateName: match.name?.trim() || '—',
    email: match.email || undefined,
    avatar: match.photo?.trim() || null,
    designation: match.currentTitle?.trim() || '',
    company: match.currentCompany?.trim() || '',
    experience: resolveCandidateExperienceYears(match),
    location: resolveCandidateLocationLabel(match),
    phone: match.phone?.trim() || '',
    currentStage: resolvedStage,
    isJobAppliedCandidate: isJobAppliedDisplayStage(resolvedStage),
    score,
    recruiter: pickCandidateOwnerLabel(
      match.candidateOwner,
      match.createdBy?.name,
      fallbackRecruiter,
    ),
    interviewStatus: 'Not scheduled',
    lastActivity: formatJobCandidateActivity(matchTimestamp(match)),
    addedAt: matchTimestamp(match) || undefined,
  };
}

/** Merge pipeline scores from applied matches into existing job drawer rows. */
export function mergeJobCandidatesWithAppliedMatches(
  existing: JobCandidateItem[],
  matchRows: BackendMatch[],
  fallbackRecruiter = 'Unassigned',
): JobCandidateItem[] {
  const scoreByCandidateId = new Map<string, BackendMatch>();
  for (const row of matchRows) {
    const id = row.candidateId || row.id;
    if (!id) continue;
    const prev = scoreByCandidateId.get(id);
    if (!prev) {
      scoreByCandidateId.set(id, row);
      continue;
    }
    scoreByCandidateId.set(id, preferAccurateMatchRow(prev, row));
  }

  const seen = new Set<string>();
  const merged = existing.map((candidate) => {
    seen.add(candidate.id);
    const match = scoreByCandidateId.get(candidate.id);
    if (!match) return candidate;
    const numericScore = resolveBackendMatchDisplayScore(match);
    return {
      ...candidate,
      score: numericScore > 0 ? `${numericScore}%` : candidate.score,
      candidateName: candidate.candidateName || match.name || '—',
      designation: candidate.designation || match.currentTitle || '',
      company: candidate.company || match.currentCompany || '',
      experience: (() => {
        const fromRow = resolveCandidateExperienceYears({ experience: candidate.experience });
        const fromMatch = resolveCandidateExperienceYears(match);
        return fromRow > 0 ? fromRow : fromMatch;
      })(),
      location: (() => {
        const fromRow = resolveCandidateLocationLabel({ location: candidate.location });
        const fromMatch = resolveCandidateLocationLabel(match);
        return fromRow !== '—' ? fromRow : fromMatch;
      })(),
      phone: candidate.phone || match.phone || '',
      recruiter: pickCandidateOwnerLabel(
        candidate.recruiter,
        match.candidateOwner,
        match.createdBy?.name,
        fallbackRecruiter,
      ),
      // Matches only enrich scores/profile. Never overwrite this job's pipeline stage
      // (global candidate.stage from other jobs was dropping Screening 5→1 after refresh).
      currentStage: candidate.currentStage,
      stageLockedToJob: candidate.stageLockedToJob,
      isJobAppliedCandidate: candidate.isJobAppliedCandidate,
      addedAt: candidate.addedAt || matchTimestamp(match) || undefined,
      lastActivity:
        candidate.lastActivity && candidate.lastActivity !== '—'
          ? candidate.lastActivity
          : formatJobCandidateActivity(matchTimestamp(match)),
    };
  });

  for (const match of matchRows) {
    const id = match.candidateId || match.id;
    if (!id || seen.has(id)) continue;
    merged.push(backendMatchToJobCandidateItem(match, fallbackRecruiter));
    seen.add(id);
  }

  return sortJobCandidatesChronologically(merged);
}

type PipelineStagePayload = {
  name?: string | null;
  entries?: Array<{
    createdAt?: string | null;
    movedAt?: string | null;
    candidate?: {
      id?: string;
      firstName?: string | null;
      lastName?: string | null;
      email?: string | null;
      avatar?: string | null;
      currentTitle?: string | null;
      currentCompany?: string | null;
      experience?: number | null;
      location?: string | null;
      phone?: string | null;
      stage?: string | null;
    } | null;
  }> | null;
};

type JobApplicationLike = {
  candidateId?: string | null;
  status?: string | null;
  appliedAt?: string | null;
  createdAt?: string | null;
  candidate?: {
    id?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    avatar?: string | null;
    currentTitle?: string | null;
    currentCompany?: string | null;
    experience?: number | null;
    location?: string | null;
    phone?: string | null;
    stage?: string | null;
  } | null;
};

/** Build seed rows from job application submissions (portal + tenant). */
export function extractApplicationsJobCandidateItems(
  applications: JobApplicationLike[] | null | undefined,
  fallbackRecruiter = 'Unassigned',
): JobCandidateItem[] {
  const byId = new Map<string, JobCandidateItem>();
  const rows = Array.isArray(applications) ? applications : [];

  for (const app of rows) {
    const c = app.candidate;
    const id = String(app.candidateId || c?.id || '').trim();
    if (!id || byId.has(id)) continue;
    const fullName = `${c?.firstName || ''} ${c?.lastName || ''}`.trim() || '—';
    byId.set(id, {
      id,
      candidateName: fullName,
      email: c?.email ? String(c.email).trim() : undefined,
      avatar: c?.avatar ? String(c.avatar).trim() : null,
      designation: c?.currentTitle ? String(c.currentTitle).trim() : '',
      company: c?.currentCompany ? String(c.currentCompany).trim() : '',
      experience: resolveCandidateExperienceYears(c || {}),
      location: resolveCandidateLocationLabel(c || {}),
      phone: c?.phone ? String(c.phone).trim() : '',
      // This job's application status only — never global candidate.stage (other jobs).
      currentStage:
        mapApplicationStatusToCrmStage(app.status) ||
        resolveJobCandidateDisplayStage(String(app.status || 'Applied').trim() || 'Applied'),
      stageLockedToJob: true,
      isJobAppliedCandidate: true,
      score: '-',
      recruiter: fallbackRecruiter,
      interviewStatus: 'Not scheduled',
      lastActivity: formatJobCandidateActivity(app.appliedAt || app.createdAt),
      addedAt: String(app.appliedAt || app.createdAt || '').trim() || undefined,
    });
  }

  return sortJobCandidatesChronologically(Array.from(byId.values()));
}

function pickMergedJobCandidateStage(...stages: Array<string | null | undefined>): string {
  const later = pickLaterJobDrawerStage(...stages);
  if (later) return later;
  const normalized = stages
    .map((value) => {
      const raw = String(value || '').trim();
      return mapApplicationStatusToCrmStage(raw) || raw;
    })
    .filter(Boolean);
  return resolveJobCandidateDisplayStage(normalized[0] || 'Applied');
}

/**
 * Prefer this-job pipeline stage over global CRM stage / other-job progress.
 * Without this, Screening rows vanish when candidate.stage advances elsewhere.
 */
function mergeJobCandidateStageFields(
  prev: JobCandidateItem,
  row: JobCandidateItem,
): { currentStage: string; stageLockedToJob: boolean } {
  if (prev.stageLockedToJob && !row.stageLockedToJob) {
    return {
      currentStage: resolveJobCandidateDisplayStage(prev.currentStage),
      stageLockedToJob: true,
    };
  }
  if (row.stageLockedToJob && !prev.stageLockedToJob) {
    return {
      currentStage: resolveJobCandidateDisplayStage(row.currentStage),
      stageLockedToJob: true,
    };
  }
  if (prev.stageLockedToJob && row.stageLockedToJob) {
    const stage =
      pickLaterJobDrawerStage(prev.currentStage, row.currentStage) ||
      resolveJobCandidateDisplayStage(prev.currentStage || row.currentStage);
    return { currentStage: stage, stageLockedToJob: true };
  }
  return {
    currentStage: pickMergedJobCandidateStage(prev.currentStage, row.currentStage),
    stageLockedToJob: false,
  };
}

/** Merge multiple seed lists (pipeline, applications, assigned) without duplicates. */
export function mergeJobCandidateSeeds(
  ...lists: JobCandidateItem[][]
): JobCandidateItem[] {
  const byId = new Map<string, JobCandidateItem>();
  for (const list of lists) {
    for (const row of list) {
      if (!row?.id) continue;
      const prev = byId.get(row.id);
      if (!prev) {
        byId.set(row.id, row);
        continue;
      }
      const { currentStage: mergedStage, stageLockedToJob } = mergeJobCandidateStageFields(prev, row);
      byId.set(row.id, {
        ...prev,
        ...row,
        candidateName: prev.candidateName || row.candidateName,
        email: prev.email || row.email,
        designation: prev.designation || row.designation,
        company: prev.company || row.company,
        experience: (() => {
          const a = resolveCandidateExperienceYears({ experience: prev.experience });
          const b = resolveCandidateExperienceYears({ experience: row.experience });
          return a > 0 ? a : b;
        })(),
        location: (() => {
          const a = resolveCandidateLocationLabel({ location: prev.location });
          const b = resolveCandidateLocationLabel({ location: row.location });
          return a !== '—' ? a : b;
        })(),
        recruiter: pickCandidateOwnerLabel(prev.recruiter, row.recruiter),
        addedAt: prev.addedAt || row.addedAt,
        lastActivity:
          prev.lastActivity && prev.lastActivity !== '—' ? prev.lastActivity : row.lastActivity,
        currentStage: mergedStage,
        stageLockedToJob,
        isJobAppliedCandidate: Boolean(
          prev.isJobAppliedCandidate ||
            row.isJobAppliedCandidate ||
            isJobAppliedDisplayStage(mergedStage),
        ),
        score: prev.score !== '-' ? prev.score : row.score,
      });
    }
  }
  return sortJobCandidatesChronologically(Array.from(byId.values()));
}

/** Build seed rows from job pipeline entries (candidates in this job's pipeline). */
export function extractPipelineJobCandidateItems(
  backendJob: { pipelineStages?: PipelineStagePayload[] | null } | null | undefined,
  fallbackRecruiter = 'Unassigned',
): JobCandidateItem[] {
  const stages = Array.isArray(backendJob?.pipelineStages) ? backendJob.pipelineStages : [];
  const byId = new Map<string, JobCandidateItem>();

  for (const stage of stages) {
    const stageName = String(stage?.name || 'Pipeline').trim() || 'Pipeline';
    const entries = Array.isArray(stage?.entries) ? stage.entries : [];
    for (const entry of entries) {
      const c = entry?.candidate;
      const id = String(c?.id || (entry as { candidateId?: string })?.candidateId || '').trim();
      if (!id) continue;
      const fullName = `${c?.firstName || ''} ${c?.lastName || ''}`.trim() || '—';
      const row: JobCandidateItem = {
        id,
        candidateName: fullName,
        email: c?.email ? String(c.email).trim() : undefined,
        avatar: c?.avatar ? String(c.avatar).trim() : null,
        designation: c?.currentTitle ? String(c.currentTitle).trim() : '',
        company: c?.currentCompany ? String(c.currentCompany).trim() : '',
        experience: resolveCandidateExperienceYears(c || {}),
        location: resolveCandidateLocationLabel(c || {}),
        phone: c?.phone ? String(c.phone).trim() : '',
        currentStage: resolveJobCandidateDisplayStage(stageName),
        stageLockedToJob: true,
        isJobAppliedCandidate: isJobAppliedDisplayStage(stageName),
        score: '-',
        recruiter: fallbackRecruiter,
        interviewStatus: 'Not scheduled',
        lastActivity: formatJobCandidateActivity(entry?.movedAt || entry?.createdAt),
        addedAt: String(entry?.movedAt || entry?.createdAt || '').trim() || undefined,
      };
      const prev = byId.get(id);
      if (!prev) {
        byId.set(id, row);
        continue;
      }
      // Same candidate in multiple stage buckets — keep the later pipeline stage.
      const { currentStage: mergedStage, stageLockedToJob } = mergeJobCandidateStageFields(prev, row);
      byId.set(id, {
        ...prev,
        ...row,
        currentStage: mergedStage,
        stageLockedToJob,
        isJobAppliedCandidate: isJobAppliedDisplayStage(mergedStage),
        lastActivity:
          prev.lastActivity && prev.lastActivity !== '—' ? prev.lastActivity : row.lastActivity,
        addedAt: prev.addedAt || row.addedAt,
      });
    }
  }

  return sortJobCandidatesChronologically(Array.from(byId.values()));
}

/** Normalize GET /pipeline/job/:id payload (array or wrapped). */
export function unwrapPipelineStagesPayload(response: unknown): PipelineStageWithEntries[] {
  const payload = (response as { data?: unknown })?.data ?? response;
  if (Array.isArray(payload)) return payload as PipelineStageWithEntries[];
  if (payload && typeof payload === 'object') {
    const nested = payload as { data?: unknown; stages?: unknown; items?: unknown };
    if (Array.isArray(nested.data)) return nested.data as PipelineStageWithEntries[];
    if (Array.isArray(nested.stages)) return nested.stages as PipelineStageWithEntries[];
    if (Array.isArray(nested.items)) return nested.items as PipelineStageWithEntries[];
  }
  return [];
}

/**
 * Authoritative per-job stage from PipelineEntry rows.
 * Job GET often omits entries (lean drawer) — this map is what keeps Screening after refresh.
 */
export function buildJobPipelineStageLockMap(
  stages: PipelineStageWithEntries[] | null | undefined,
): Map<string, { stageName: string; order: number; movedAt?: string }> {
  const map = new Map<string, { stageName: string; order: number; movedAt?: string }>();
  const list = Array.isArray(stages) ? stages : [];
  for (const stage of list) {
    const stageName = String(stage?.name || '').trim();
    if (!stageName) continue;
    const order = Number(stage?.order);
    const stageOrder = Number.isFinite(order) ? order : 0;
    const entries = Array.isArray(stage?.entries) ? stage.entries : [];
    for (const entry of entries) {
      const id = String(entry?.candidateId || entry?.candidate?.id || '').trim();
      if (!id) continue;
      const prev = map.get(id);
      if (prev && prev.order > stageOrder) continue;
      map.set(id, {
        stageName,
        order: stageOrder,
        movedAt: String(entry?.movedAt || entry?.createdAt || '').trim() || undefined,
      });
    }
  }
  return map;
}

/** Force job-drawer rows to use this job's PipelineEntry stage (not global candidate.stage). */
export function applyJobPipelineStageLocks(
  rows: JobCandidateItem[],
  stages: PipelineStageWithEntries[] | null | undefined,
): JobCandidateItem[] {
  const lockMap = buildJobPipelineStageLockMap(stages);
  if (lockMap.size === 0) return rows;
  return rows.map((row) => {
    const locked = lockMap.get(row.id);
    if (!locked) return row;
    const currentStage = resolveJobCandidateDisplayStage(locked.stageName);
    return {
      ...row,
      currentStage,
      stageLockedToJob: true,
      isJobAppliedCandidate: isJobAppliedDisplayStage(currentStage),
    };
  });
}

/** Fetch pipeline stages+entries and build locked seed rows for this job. */
export async function loadJobPipelineStageSeed(
  jobId: string,
  fallbackRecruiter = 'Unassigned',
): Promise<{ stages: PipelineStageWithEntries[]; seed: JobCandidateItem[] }> {
  try {
    const response = await apiGetPipelineStages(jobId);
    const stages = unwrapPipelineStagesPayload(response);
    const seed = extractPipelineJobCandidateItems({ pipelineStages: stages }, fallbackRecruiter);
    return { stages, seed };
  } catch {
    return { stages: [], seed: [] };
  }
}

/** Overlay AI-tab engine scores onto applied rows so the job drawer matches Matches accuracy. */
function mergeAppliedRowsWithAiEngineScores(
  appliedRows: BackendMatch[],
  aiRows: BackendMatch[],
): BackendMatch[] {
  if (!aiRows.length) return appliedRows;
  const byId = new Map<string, BackendMatch>();
  for (const row of appliedRows) {
    const id = row.candidateId || row.id;
    if (!id) continue;
    const prev = byId.get(id);
    byId.set(id, prev ? preferAccurateMatchRow(prev, row) : row);
  }
  for (const row of aiRows) {
    const id = row.candidateId || row.id;
    if (!id || !backendMatchHasEngineScore(row)) continue;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, row);
      continue;
    }
    byId.set(id, preferAccurateMatchRow(prev, row));
  }
  return Array.from(byId.values());
}

/** Load applied / assigned / pipeline-linked candidates and merge AI applied match scores. */
export async function loadJobAppliedCandidates(
  jobId: string,
  options?: {
    runPipeline?: boolean;
    refresh?: boolean;
    silent?: boolean;
    pipelineSeed?: JobCandidateItem[];
    /**
     * Called after match network I/O so a late parent hydrate (pipeline stages)
     * wins over an empty seed captured when the Candidates tab first opened.
     */
    getPipelineSeed?: () => JobCandidateItem[];
    fallbackRecruiter?: string;
    /** Optional early paint hook (same rows when AI overlay is not fetched). */
    onAppliedReady?: (rows: JobCandidateItem[]) => void;
  },
): Promise<JobCandidateItem[]> {
  const fallbackRecruiter = options?.fallbackRecruiter ?? 'Unassigned';

  // Pipeline entries are the source of truth for this job's stage (Screening etc.).
  // Fetch in parallel with matches — job GET often omits entries under lean drawer.
  const [appliedSettled, pipelineSettled] = await Promise.allSettled([
    apiGetMatches({
      jobId,
      source: 'applied',
      limit: 500,
      ...(options?.runPipeline ? { runPipeline: '1' } : {}),
      ...(options?.runPipeline && options?.refresh ? { refresh: '1' } : {}),
    }),
    loadJobPipelineStageSeed(jobId, fallbackRecruiter),
  ]);

  let matchRows =
    appliedSettled.status === 'fulfilled' ? unwrapMatchRows(appliedSettled.value) : [];
  const pipelineBundle =
    pipelineSettled.status === 'fulfilled'
      ? pipelineSettled.value
      : { stages: [] as PipelineStageWithEntries[], seed: [] as JobCandidateItem[] };

  try {
    const aiResponse = await apiGetMatches({
      jobId,
      source: 'ai',
      limit: 500,
    });
    matchRows = mergeAppliedRowsWithAiEngineScores(matchRows, unwrapMatchRows(aiResponse));
  } catch {
    // Applied scores alone are still usable if AI list fails.
  }

  // Resolve seed AFTER awaits — parent job hydrate often finishes during match fetch.
  const seedFromGetter = options?.getPipelineSeed?.() ?? [];
  const seed = mergeJobCandidateSeeds(
    pipelineBundle.seed,
    seedFromGetter.length > 0 ? seedFromGetter : options?.pipelineSeed ?? [],
  );
  let merged = mergeJobCandidatesWithAppliedMatches(seed, matchRows, fallbackRecruiter);
  // Always re-apply PipelineEntry locks last so matches / global CRM stage cannot wipe Screening.
  merged = applyJobPipelineStageLocks(merged, pipelineBundle.stages);
  options?.onAppliedReady?.(merged);
  return merged;
}

export type ResolveMatchForSubmitResult = {
  matchId: string | null;
  error?: string;
};

/** Find or create a match row so submit-to-client can post to /matches/:id/submit */
export async function resolveMatchIdForSubmit(
  candidateId: string,
  jobId: string,
  score = 0,
  existingMatchId?: string,
): Promise<ResolveMatchForSubmitResult> {
  if (existingMatchId && isValidObjectId(existingMatchId)) {
    return { matchId: existingMatchId };
  }
  if (!isValidObjectId(candidateId) || !isValidObjectId(jobId)) {
    return { matchId: null, error: 'Candidate must be linked to a valid job before submitting to the client' };
  }

  try {
    const resolved = await apiResolveMatchForSubmit({
      candidateId,
      jobId,
      score: score > 0 ? score : 0,
    });
    const payload = extractApiData<{ id?: string }>(resolved);
    if (payload?.id) return { matchId: String(payload.id) };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '';
    if (message) return { matchId: null, error: message };
  }

  try {
    const matchesResponse = await apiGetMatches({ jobId, candidateId, limit: 20 });
    const rows = unwrapMatchRows(matchesResponse) as BackendMatch[];
    const found = pickRealMatchId(rows, candidateId);
    if (found) return { matchId: found };
  } catch {
    // fall through
  }

  try {
    const appliedResponse = await apiGetMatches({
      jobId,
      candidateId,
      limit: 20,
      source: 'applied',
    });
    const appliedRows = unwrapMatchRows(appliedResponse) as BackendMatch[];
    const found = pickRealMatchId(appliedRows, candidateId);
    if (found) return { matchId: found };
  } catch {
    // fall through
  }

  try {
    const created = await apiCreateMatch({
      candidateId,
      jobId,
      score: score > 0 ? score : 0,
      status: 'SUGGESTED',
    });
    const match = extractApiData<{ id?: string }>(created);
    if (match?.id) return { matchId: String(match.id) };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : '';
    return {
      matchId: null,
      error: message || 'Unable to create match record for this candidate and job',
    };
  }

  return { matchId: null, error: 'Unable to create match record for this candidate and job' };
}
