#!/usr/bin/env python3
"""Surgical live patch for JOB_DRAWER_CANDIDATES_FAST (do not replace whole candidate.service)."""
from pathlib import Path
import sys

APP = Path("/home/ubuntu/apps/hrayntra_aws/backendphase2")
ENV = APP / "src/config/env.js"
MATCH = APP / "src/modules/match/match.service.js"
CAND = APP / "src/modules/candidate/candidate.service.js"


def must(cond, msg):
    if not cond:
        raise SystemExit(msg)


def patch_env(text: str) -> str:
    if "JOB_DRAWER_CANDIDATES_FAST_ENABLED" in text:
        return text
    needle = "  PIPELINE_SLIM_ENABLED: process.env.PIPELINE_SLIM_ENABLED === '1',"
    insert = (
        needle
        + "\n"
        + "  /**\n"
        + "   * Job drawer Candidates tab: skip prune-on-list + full applied pool (portal + CV enrich)\n"
        + "   * on GET /matches?source=applied list reads. Run-pipeline still uses the full pool.\n"
        + "   * Default off — L1 = set 0 + recreate.\n"
        + "   */\n"
        + "  JOB_DRAWER_CANDIDATES_FAST_ENABLED: process.env.JOB_DRAWER_CANDIDATES_FAST_ENABLED === '1',"
    )
    must(needle in text, "env.js PIPELINE_SLIM marker missing")
    return text.replace(needle, insert, 1)


def patch_match(text: str) -> str:
    if "loadAppliedMatchCandidatePoolSlim" not in text:
        old_imp = (
            "import {\n"
            "  candidateService,\n"
            "  loadMatchPipelineCandidatePool,\n"
            "  loadAppliedMatchCandidatePool,\n"
            "  ensureCandidateMaterializedForMatch,\n"
            "} from '../candidate/candidate.service.js';"
        )
        new_imp = (
            "import {\n"
            "  candidateService,\n"
            "  loadMatchPipelineCandidatePool,\n"
            "  loadAppliedMatchCandidatePool,\n"
            "  loadAppliedMatchCandidatePoolSlim,\n"
            "  ensureCandidateMaterializedForMatch,\n"
            "} from '../candidate/candidate.service.js';"
        )
        must(old_imp in text, "match.service import block missing")
        text = text.replace(old_imp, new_imp, 1)

    old_prune = (
        "    if (jobId) {\n"
        "      await pruneOrphanedCandidateLinks(prisma, { jobId: String(jobId) });\n"
        "    }"
    )
    new_prune = (
        "    // Job-drawer fast path: prune-on-every-list adds ~60ms; keep prune on missing-candidate retry below.\n"
        "    if (jobId && !env.JOB_DRAWER_CANDIDATES_FAST_ENABLED) {\n"
        "      await pruneOrphanedCandidateLinks(prisma, { jobId: String(jobId) });\n"
        "    }"
    )
    if "JOB_DRAWER_CANDIDATES_FAST_ENABLED) {\n      await pruneOrphanedCandidateLinks" not in text:
        must(old_prune in text, "match.service prune block missing")
        text = text.replace(old_prune, new_prune, 1)

    old_pool = (
        "    if (source === 'applied' && jobId) {\n"
        "      const pool = await loadAppliedMatchCandidatePool(req, String(jobId));\n"
    )
    new_pool = (
        "    if (source === 'applied' && jobId) {\n"
        "      // List reads: slim pool (no portal + CV enrich). Run-pipeline keeps the full pool.\n"
        "      const useSlimAppliedPool =\n"
        "        env.JOB_DRAWER_CANDIDATES_FAST_ENABLED && !shouldRunAppliedPipeline;\n"
        "      const pool = useSlimAppliedPool\n"
        "        ? await loadAppliedMatchCandidatePoolSlim(String(jobId))\n"
        "        : await loadAppliedMatchCandidatePool(req, String(jobId));\n"
    )
    if "loadAppliedMatchCandidatePoolSlim(String(jobId))" not in text:
        must(old_pool in text, "match.service applied pool block missing")
        text = text.replace(old_pool, new_pool, 1)
    return text


SLIM_FN = r'''
/**
 * List-only applied pool for job drawer Candidates (JOB_DRAWER_CANDIDATES_FAST).
 * Same tenant link sources as the full pool, but skips portal DB fan-out and
 * enrichCandidatesForMatchPipeline (those dominate warm applied /matches).
 * Run AI Applied Matches still uses loadAppliedMatchCandidatePool.
 */
async function loadAppliedMatchCandidatePoolSlim(jobId) {
  const jobIdStr = String(jobId || '').trim();
  if (!jobIdStr) {
    return {
      candidates: [],
      tenantCount: 0,
      commonCount: 0,
      portalCount: 0,
      mergedCount: 0,
      phase1TombstoneReincluded: 0,
      commonIncluded: false,
      portalIncluded: false,
      slim: true,
    };
  }

  const leanCandidateSelect = {
    id: true,
    firstName: true,
    lastName: true,
    email: true,
    skills: true,
    experience: true,
    experienceYears: true,
    phone: true,
    location: true,
    city: true,
    country: true,
    currentTitle: true,
    currentCompany: true,
    noticePeriod: true,
    avatar: true,
    resume: true,
    linkedIn: true,
    salary: true,
    hotlist: true,
    assignedJobs: true,
    stage: true,
    designation: true,
    updatedAt: true,
    source: true,
    assignedToId: true,
    assignedTo: { select: { id: true, name: true } },
  };

  const [applicationRows, pipelineRows, matchRows, assignedCandidates] = await Promise.all([
    prisma.application.findMany({
      where: { jobId: jobIdStr },
      select: { candidateId: true },
    }),
    prisma.pipelineEntry.findMany({
      where: { jobId: jobIdStr },
      select: { candidateId: true },
    }),
    prisma.match.findMany({
      where: { jobId: jobIdStr },
      select: { candidateId: true, evaluation: true },
    }),
    prisma.candidate.findMany({
      where: {
        isDeleted: { not: true },
        assignedJobs: { has: jobIdStr },
      },
      orderBy: { updatedAt: 'desc' },
      take: matchAppliedPoolMax(),
      select: leanCandidateSelect,
    }),
  ]);

  const linkedIdSet = new Set([
    ...applicationRows.map((row) => String(row.candidateId || '').trim()).filter(Boolean),
    ...pipelineRows.map((row) => String(row.candidateId || '').trim()).filter(Boolean),
    ...matchRows
      .filter((row) => isAppliedMatchEvaluation(row.evaluation))
      .map((row) => String(row.candidateId || '').trim())
      .filter(Boolean),
  ]);
  assignedCandidates.forEach((row) => linkedIdSet.add(row.id));

  const byId = new Map();
  for (const row of assignedCandidates) byId.set(row.id, row);

  const extraIds = [...linkedIdSet].filter((id) => !byId.has(id));
  for (let i = 0; i < extraIds.length; i += ID_IN_CHUNK_SIZE) {
    const chunk = extraIds.slice(i, i + ID_IN_CHUNK_SIZE);
    const rows = await prisma.candidate.findMany({
      where: {
        isDeleted: { not: true },
        id: { in: chunk },
      },
      select: leanCandidateSelect,
    });
    for (const row of rows) byId.set(row.id, row);
  }

  const candidates = Array.from(byId.values());
  return {
    candidates,
    tenantCount: candidates.length,
    commonCount: 0,
    portalCount: 0,
    mergedCount: candidates.length,
    phase1TombstoneReincluded: 0,
    commonIncluded: false,
    portalIncluded: false,
    slim: true,
  };
}

'''


def patch_cand(text: str) -> str:
    if "async function loadAppliedMatchCandidatePoolSlim" in text:
        # still ensure export
        pass
    else:
        marker = "export {\n  getCandidateOrThrow,\n  loadMatchPipelineCandidatePool,\n  loadAppliedMatchCandidatePool,\n  ensureCandidateMaterializedForMatch,\n};"
        must(marker in text, "candidate.service export marker missing")
        text = text.replace(
            marker,
            SLIM_FN + "export {\n  getCandidateOrThrow,\n  loadMatchPipelineCandidatePool,\n  loadAppliedMatchCandidatePool,\n  loadAppliedMatchCandidatePoolSlim,\n  ensureCandidateMaterializedForMatch,\n};",
            1,
        )
    if "loadAppliedMatchCandidatePoolSlim," not in text.split("export {", 1)[-1][:400]:
        text = text.replace(
            "  loadAppliedMatchCandidatePool,\n  ensureCandidateMaterializedForMatch,",
            "  loadAppliedMatchCandidatePool,\n  loadAppliedMatchCandidatePoolSlim,\n  ensureCandidateMaterializedForMatch,",
            1,
        )
    return text


def main():
    env = patch_env(ENV.read_text(encoding="utf-8"))
    match = patch_match(MATCH.read_text(encoding="utf-8"))
    cand = patch_cand(CAND.read_text(encoding="utf-8"))
    ENV.write_text(env, encoding="utf-8")
    MATCH.write_text(match, encoding="utf-8")
    CAND.write_text(cand, encoding="utf-8")
    print("PATCHED", ENV, MATCH, CAND)
    must("JOB_DRAWER_CANDIDATES_FAST_ENABLED" in env, "env missing flag")
    must("loadAppliedMatchCandidatePoolSlim" in match, "match missing slim")
    must("loadAppliedMatchCandidatePoolSlim" in cand, "cand missing slim")


if __name__ == "__main__":
    main()
