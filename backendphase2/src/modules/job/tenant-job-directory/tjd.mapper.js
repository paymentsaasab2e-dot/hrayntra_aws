function str(value) {
  return String(value || '').trim();
}

function asDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function searchKeysOf(parts = []) {
  const keys = new Set();
  for (const part of parts) {
    const raw = str(part).toLowerCase();
    if (!raw) continue;
    keys.add(raw);
    raw
      .split(/[\s,/|_-]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
      .forEach((t) => keys.add(t));
  }
  return [...keys];
}

/** Visibility keys stamped on every TJD row for non–view-all filtering. */
export function buildTjdVisibilityKeys(job = {}) {
  const keys = new Set(['all']);
  const addUser = (id) => {
    const uid = str(id);
    if (uid) {
      keys.add(uid);
      keys.add(`mine:${uid}`);
    }
  };
  addUser(job.assignedToId);
  addUser(job.createdById);
  addUser(job.managerId);
  for (const id of job.participantIds || []) addUser(id);
  for (const id of job.supportingRecruiters || []) addUser(id);
  const orgUnitId = str(job.orgUnitId);
  if (orgUnitId) keys.add(`org:${orgUnitId}`);
  const clientId = str(job.clientId);
  if (clientId) keys.add(`client:${clientId}`);
  return [...keys];
}

/**
 * Build a TJD upsert document from a Prisma job row already enriched with
 * pipelineStages (+ entry counts), _count, appliedCount, and relation selects.
 */
export function toTjdUpsert(job, { tenantDbName } = {}) {
  const tenant = str(tenantDbName || job.tenantDbName);
  const sourceId = str(job?.id || job?._id || job?.sourceId);
  if (!tenant) throw new Error('TJD upsert requires tenantDbName');
  if (!sourceId) throw new Error('TJD upsert requires sourceId');

  const updatedAt = asDate(job.updatedAt);
  const createdAt = asDate(job.createdAt);
  const sortAt = updatedAt || createdAt || new Date(0);
  const isDeleted = Boolean(job.isDeleted);
  const clientName = str(job.client?.companyName);
  const assigneeName =
    str(job.assignedTo?.name) ||
    [job.assignedTo?.firstName, job.assignedTo?.lastName].filter(Boolean).map(str).join(' ');

  const pipelineStages = Array.isArray(job.pipelineStages)
    ? job.pipelineStages.map((stage, index) => {
        const entries = Number(stage?._count?.entries ?? stage?.entriesCount ?? 0) || 0;
        return {
          id: str(stage?.id) || `s-${index}`,
          name: str(stage?.name) || `Stage ${index + 1}`,
          order: Number.isFinite(Number(stage?.order)) ? Number(stage.order) : index + 1,
          color: typeof stage?.color === 'string' ? stage.color : null,
          systemRole: stage?.systemRole != null ? str(stage.systemRole) || null : null,
          entriesCount: entries,
          _count: { entries },
        };
      })
    : [];

  const appliedCount = Number(job.appliedCount || 0) || 0;
  const counts = {
    matches: Number(job?._count?.matches || 0) || 0,
    interviews: Number(job?._count?.interviews || 0) || 0,
    placements: Number(job?._count?.placements || 0) || 0,
    applications: Math.max(Number(job?._count?.applications || 0) || 0, appliedCount),
  };

  return {
    dedupeKey: `tenant:${tenant}:${sourceId}`,
    tenantDbName: tenant,
    sourceId,
    visibility: isDeleted ? 0 : 1,
    isDeleted,
    sortAt,
    updatedAt,
    createdAt,
    title: str(job.title),
    status: str(job.status) || 'DRAFT',
    statusLabel: job.statusLabel != null ? str(job.statusLabel) || null : null,
    location: job.location != null ? str(job.location) || null : null,
    city: job.city != null ? str(job.city) || null : null,
    country: job.country != null ? str(job.country) || null : null,
    state: job.state != null ? str(job.state) || null : null,
    type: job.type || null,
    openings: Number.isFinite(Number(job.openings)) ? Number(job.openings) : 1,
    hot: Boolean(job.hot),
    aiMatch: Boolean(job.aiMatch),
    noCandidates: appliedCount === 0 ? Boolean(job.noCandidates) : false,
    slaRisk: Boolean(job.slaRisk),
    priority: job.priority != null ? str(job.priority) || null : null,
    workMode: job.workMode != null ? str(job.workMode) || null : null,
    nationality: job.nationality != null ? str(job.nationality) || null : null,
    department: job.department != null ? str(job.department) || null : null,
    jobCategory: job.jobCategory != null ? str(job.jobCategory) || null : null,
    jobLocationType: job.jobLocationType != null ? str(job.jobLocationType) || null : null,
    experienceRequired: job.experienceRequired != null ? str(job.experienceRequired) || null : null,
    education: job.education != null ? str(job.education) || null : null,
    hiringManager: job.hiringManager != null ? str(job.hiringManager) || null : null,
    hiringManagerId: job.hiringManagerId != null ? str(job.hiringManagerId) || null : null,
    forecastRevenue: job.forecastRevenue != null ? str(job.forecastRevenue) || null : null,
    salary: job.salary ?? null,
    supportingRecruiters: Array.isArray(job.supportingRecruiters)
      ? job.supportingRecruiters.map(String)
      : [],
    participantIds: Array.isArray(job.participantIds) ? job.participantIds.map(String) : [],
    orgUnitId: job.orgUnitId != null ? str(job.orgUnitId) || null : null,
    clientId: job.clientId != null ? str(job.clientId) || null : null,
    client: job.client
      ? {
          id: str(job.client.id),
          companyName: clientName,
          logo: job.client.logo ?? null,
          emails: job.client.emails ?? null,
          teamMemberEmail: job.client.teamMemberEmail ?? null,
        }
      : null,
    assignedToId: job.assignedToId != null ? str(job.assignedToId) || null : null,
    assignedTo: job.assignedTo
      ? {
          id: str(job.assignedTo.id),
          name: assigneeName || str(job.assignedTo.name) || null,
          firstName: job.assignedTo.firstName ?? null,
          lastName: job.assignedTo.lastName ?? null,
          email: job.assignedTo.email ?? null,
          avatar: job.assignedTo.avatar ?? null,
        }
      : null,
    managerId: job.managerId != null ? str(job.managerId) || null : null,
    manager: job.manager
      ? {
          id: str(job.manager.id),
          name: job.manager.name ?? null,
          email: job.manager.email ?? null,
        }
      : null,
    createdById: job.createdById != null ? str(job.createdById) || null : null,
    createdBy: job.createdBy
      ? {
          id: str(job.createdBy.id),
          name: job.createdBy.name ?? null,
          email: job.createdBy.email ?? null,
        }
      : null,
    visibilityKeys: buildTjdVisibilityKeys(job),
    pipelineStages,
    _count: counts,
    appliedCount,
    searchKeys: searchKeysOf([
      job.title,
      clientName,
      job.location,
      job.city,
      job.country,
      job.department,
      job.jobCategory,
      assigneeName,
    ]),
  };
}

/** Map TJD mongo doc → Jobs list API row shape (same fields FE mapBackendJob expects). */
export function tjdDocToJobRow(doc) {
  const id = str(doc?.sourceId || doc?.id);
  return {
    id,
    title: doc?.title || '',
    description: null,
    overview: null,
    requirements: [],
    skills: [],
    preferredSkills: [],
    keyResponsibilities: [],
    candidateRequirements: [],
    benefits: [],
    location: doc?.location ?? null,
    type: doc?.type ?? null,
    status: doc?.status || 'DRAFT',
    statusLabel: doc?.statusLabel ?? null,
    clientId: doc?.clientId ?? null,
    assignedToId: doc?.assignedToId ?? null,
    createdById: doc?.createdById ?? null,
    managerId: doc?.managerId ?? null,
    orgUnitId: doc?.orgUnitId ?? null,
    participantIds: Array.isArray(doc?.participantIds) ? doc.participantIds : [],
    openings: doc?.openings ?? 1,
    experienceRequired: doc?.experienceRequired ?? null,
    education: doc?.education ?? null,
    hiringManager: doc?.hiringManager ?? null,
    hiringManagerId: doc?.hiringManagerId ?? null,
    department: doc?.department ?? null,
    jobCategory: doc?.jobCategory ?? null,
    jobLocationType: doc?.jobLocationType ?? null,
    hot: Boolean(doc?.hot),
    aiMatch: Boolean(doc?.aiMatch),
    noCandidates: Boolean(doc?.noCandidates),
    slaRisk: Boolean(doc?.slaRisk),
    expectedClosureDate: null,
    workMode: doc?.workMode ?? null,
    priority: doc?.priority ?? null,
    nationality: doc?.nationality ?? null,
    country: doc?.country ?? null,
    state: doc?.state ?? null,
    city: doc?.city ?? null,
    forecastRevenue: doc?.forecastRevenue ?? null,
    salary: doc?.salary ?? null,
    supportingRecruiters: Array.isArray(doc?.supportingRecruiters) ? doc.supportingRecruiters : [],
    applicationFormEnabled: false,
    applyLinkToken: null,
    showClientNamePublicly: true,
    hqHideClientName: null,
    postingCompanyName: null,
    visibility: null,
    publishToAdzuna: null,
    publishToCareerjet: null,
    firstPublishedAt: null,
    postedDate: null,
    createdAt: doc?.createdAt ?? null,
    updatedAt: doc?.updatedAt ?? null,
    isDeleted: Boolean(doc?.isDeleted),
    client: doc?.client || null,
    assignedTo: doc?.assignedTo || null,
    manager: doc?.manager || null,
    createdBy: doc?.createdBy || null,
    pipelineStages: Array.isArray(doc?.pipelineStages) ? doc.pipelineStages : [],
    _count: {
      matches: Number(doc?._count?.matches || 0),
      interviews: Number(doc?._count?.interviews || 0),
      placements: Number(doc?._count?.placements || 0),
      applications: Number(doc?._count?.applications || 0),
    },
    appliedCount: Number(doc?.appliedCount || 0),
  };
}
