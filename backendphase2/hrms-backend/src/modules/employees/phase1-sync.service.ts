import prisma, { getActiveTenantDbName } from '../../shared/prisma';
import { OrgScopeContext, employeeWhereFromScope } from '../../shared/org/org-scope.service';
import { requireTenantId } from '../../shared/tenant/tenant-scope';
import { nextEmployeeCode } from '../../shared/provisioning/memberProvisioning';
import { CompensationService } from '../compensation/compensation.service';

export type SyncSourceType = 'PHASE1' | 'PLACEMENT' | 'SELECTED_CANDIDATE' | 'TEAM_USER';

export interface SyncCandidateItem {
  sourceKey: string;
  sourceType: SyncSourceType;
  sourceLabel: string;
  candidateId?: string | null;
  placementId?: string | null;
  userId?: string | null;
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  designation: string;
  department: string;
  clientName?: string | null;
  country?: string | null;
  city?: string | null;
  joiningDate: string;
  salaryOffered: number;
  currencyCode: string;
  statusLabel: string;
  alreadySynced: boolean;
  existingEmployeeId?: string | null;
  existingEmployeeCode?: string | null;
  hasPayrollProfile: boolean;
  hasCompensation: boolean;
}

const EXCLUDED_PLACEMENT_STATUSES = [
  'CANCELLED',
  'OFFER_REJECTED',
  'NO_SHOW',
  'DROPPED',
  'WITHDRAWN',
  'FAILED',
  'REPLACED',
];

function oidToString(val: any): string {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'object') {
    if (typeof val.$oid === 'string') return val.$oid.trim();
    if (typeof val.toHexString === 'function') return val.toHexString();
  }
  return String(val).trim();
}

function dateToIso(val: any): string | null {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val.toISOString();
  if (typeof val === 'string') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof val === 'object' && val.$date) {
    const raw =
      typeof val.$date === 'object' && val.$date.$numberLong
        ? Number(val.$date.$numberLong)
        : val.$date;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function splitName(fullName: string, email?: string) {
  const cleaned = String(fullName || '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    const fallback = String(email || 'Employee').split('@')[0].replace(/[._-]+/g, ' ').trim();
    const fp = fallback.split(/\s+/).filter(Boolean);
    return { firstName: fp[0] || 'Employee', lastName: fp.slice(1).join(' ') || fp[0] || 'Staff' };
  }
  if (parts.length === 1) return { firstName: parts[0], lastName: parts[0] };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

function countryNameToCode(countryRaw?: string | null): string | null {
  const c = String(countryRaw || '').trim().toLowerCase();
  if (!c) return null;
  if (c === 'cm' || c.includes('cameroon') || c.includes('cameroun')) return 'CM';
  if (c === 'td' || c.includes('chad') || c.includes('tchad')) return 'TD';
  if (c === 'in' || c.includes('india')) return 'IN';
  if (c === 'ae' || c.includes('uae') || c.includes('emirates') || c.includes('dubai')) return 'AE';
  if (c === 'us' || c.includes('united states') || c.includes('usa')) return 'US';
  if (c === 'sg' || c.includes('singapore')) return 'SG';
  return null;
}

function currencyForCountry(code: string): string {
  switch (code) {
    case 'CM':
    case 'TD':
      return 'XAF';
    case 'AE':
      return 'AED';
    case 'US':
      return 'USD';
    case 'SG':
      return 'SGD';
    default:
      return 'INR';
  }
}

function defaultTaxRegimeForCountry(code: string): string {
  switch (code) {
    case 'CM':
      return 'CM_IRPP_2026';
    case 'TD':
      return 'TD_IRPP';
    case 'AE':
      return 'AE_EXEMPT';
    case 'US':
      return 'US_SINGLE';
    case 'SG':
      return 'SG_RESIDENT';
    default:
      return 'NEW';
  }
}

export async function getTenantDefaultPayrollPack(tenantId: string): Promise<{
  countryCode: string;
  currencyCode: string;
  taxRegime: string;
  complianceProfileId: string | null;
  complianceAnchorType: string | null;
}> {
  const [compProfile, samplePayroll] = await Promise.all([
    prisma.payrollComplianceProfile
      .findFirst({
        where: { tenantId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
        select: { id: true, country: true, currencyCode: true, anchorType: true },
      })
      .catch(() => null),
    prisma.employeePayrollProfile
      .findFirst({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        select: { countryCode: true, taxRegime: true },
      })
      .catch(() => null),
  ]);

  const codeFromProfile = countryNameToCode(compProfile?.country);
  const countryCode = codeFromProfile || samplePayroll?.countryCode || 'CM';
  const currencyCode = compProfile?.currencyCode || currencyForCountry(countryCode);
  const taxRegime = samplePayroll?.taxRegime || defaultTaxRegimeForCountry(countryCode);

  return {
    countryCode,
    currencyCode,
    taxRegime,
    complianceProfileId: compProfile?.id || null,
    complianceAnchorType: compProfile?.anchorType || null,
  };
}

/** Ensures a single shared EmployeePayrollProfile exists for the employee so they appear in Payroll immediately. */
export async function ensurePayrollProfileForEmployee(
  tenantId: string,
  employeeId: string,
  preferredCountryCode?: string | null
) {
  const existing = await prisma.employeePayrollProfile
    .findUnique({ where: { employeeId } })
    .catch(() => null);
  if (existing) return { profile: existing, created: false };

  const defaults = await getTenantDefaultPayrollPack(tenantId);
  const countryCode =
    countryNameToCode(preferredCountryCode) ||
    (preferredCountryCode && preferredCountryCode.length === 2 ? preferredCountryCode.toUpperCase() : null) ||
    defaults.countryCode;

  const profile = await prisma.employeePayrollProfile.create({
    data: {
      tenantId,
      employeeId,
      countryCode,
      ptState: countryCode === 'IN' ? 'MH' : countryCode,
      taxRegime: defaultTaxRegimeForCountry(countryCode),
    },
  });
  return { profile, created: true };
}

function uniqueOids(ids: string[]) {
  return Array.from(new Set(ids.filter((id) => /^[a-fA-F0-9]{24}$/.test(id)))).map((id) => ({
    $oid: id,
  }));
}

function toDocMap(res: any) {
  const m = new Map<string, any>();
  const batch = Array.isArray(res?.cursor?.firstBatch) ? res.cursor.firstBatch : [];
  for (const doc of batch) {
    const key = oidToString(doc?._id);
    if (key) m.set(key, doc);
  }
  return m;
}

export class Phase1SyncService {
  /**
   * Lists all people from Phase 1 / Recruitment Placements / Selected Candidates / Team Users
   * in the active tenant DB and indicates whether each already has one shared Employee + Payroll record.
   */
  static async previewSyncSources(scope: OrgScopeContext) {
    const tenantId = requireTenantId(scope);
    const tenantDb = getActiveTenantDbName();
    if (!tenantDb) {
      throw new Error('Active tenant database context is required for sync');
    }

    const defaults = await getTenantDefaultPayrollPack(tenantId);

    const [
      existingEmployees,
      placementsRes,
      phase1OrPlacedCandsRes,
      selectedAppsRes,
      tenantUsersRes,
    ] = await Promise.all([
      prisma.employee.findMany({
        where: employeeWhereFromScope(scope),
        include: {
          payrollProfile: { select: { id: true, countryCode: true } },
          compensation: { select: { id: true, anchorValue: true, currencyCode: true } },
        },
      }),
      prisma
        .$runCommandRaw({
          find: 'placements',
          filter: {
            $and: [
              { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
              { status: { $nin: EXCLUDED_PLACEMENT_STATUSES } },
            ],
          },
          sort: { updatedAt: -1, createdAt: -1 },
          limit: 500,
        })
        .catch(() => null),
      prisma
        .$runCommandRaw({
          find: 'candidates',
          filter: {
            $and: [
              { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
              {
                $or: [
                  { source: { $regex: '^phase1$', $options: 'i' } },
                  { status: 'PLACED' },
                ],
              },
            ],
          },
          sort: { updatedAt: -1, createdAt: -1 },
          limit: 500,
        })
        .catch(() => null),
      prisma
        .$runCommandRaw({
          find: 'applications',
          filter: {
            status: 'SELECTED',
          },
          sort: { updatedAt: -1, createdAt: -1 },
          limit: 500,
        })
        .catch(() => null),
      prisma
        .$runCommandRaw({
          find: 'users',
          filter: {
            $or: [{ isActive: true }, { isActive: { $exists: false } }],
          },
          limit: 500,
        })
        .catch(() => null),
    ]);

    const placements: any[] = Array.isArray((placementsRes as any)?.cursor?.firstBatch)
      ? (placementsRes as any).cursor.firstBatch
      : [];
    const directCandidates: any[] = Array.isArray((phase1OrPlacedCandsRes as any)?.cursor?.firstBatch)
      ? (phase1OrPlacedCandsRes as any).cursor.firstBatch
      : [];
    const selectedApps: any[] = Array.isArray((selectedAppsRes as any)?.cursor?.firstBatch)
      ? (selectedAppsRes as any).cursor.firstBatch
      : [];
    const teamUsers: any[] = Array.isArray((tenantUsersRes as any)?.cursor?.firstBatch)
      ? (tenantUsersRes as any).cursor.firstBatch
      : [];

    // Fetch linked candidates, jobs, and clients in parallel
    const allCandidateIds = [
      ...placements.map((p) => oidToString(p.candidateId)),
      ...selectedApps.map((a) => oidToString(a.candidateId)),
    ];
    const allJobIds = [
      ...placements.map((p) => oidToString(p.jobId)),
      ...selectedApps.map((a) => oidToString(a.jobId)),
    ];
    const allClientIds = placements.map((p) => oidToString(p.clientId));

    const [candRes, jobRes, clientRes] = await Promise.all([
      allCandidateIds.length
        ? prisma
            .$runCommandRaw({
              find: 'candidates',
              filter: { _id: { $in: uniqueOids(allCandidateIds) } },
              limit: 500,
            })
            .catch(() => null)
        : Promise.resolve(null),
      allJobIds.length
        ? prisma
            .$runCommandRaw({
              find: 'jobs',
              filter: { _id: { $in: uniqueOids(allJobIds) } },
              limit: 500,
            })
            .catch(() => null)
        : Promise.resolve(null),
      allClientIds.length
        ? prisma
            .$runCommandRaw({
              find: 'clients',
              filter: { _id: { $in: uniqueOids(allClientIds) } },
              limit: 500,
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const candById = toDocMap(candRes);
    for (const c of directCandidates) {
      const id = oidToString(c._id);
      if (id) candById.set(id, c);
    }
    const jobById = toDocMap(jobRes);
    const clientById = toDocMap(clientRes);

    // Index existing employees for zero-duplicate matching
    const empByEmail = new Map<string, any>();
    const empByCandId = new Map<string, any>();
    const empByPlacementId = new Map<string, any>();
    const empByUserId = new Map<string, any>();
    let employeesMissingPayroll = 0;

    for (const emp of existingEmployees as any[]) {
      const emailKey = String(emp.email || '').trim().toLowerCase();
      if (emailKey) empByEmail.set(emailKey, emp);
      const cf = (emp.customFields || {}) as Record<string, any>;
      if (cf.phase1CandidateId) empByCandId.set(String(cf.phase1CandidateId), emp);
      if (cf.placementId) empByPlacementId.set(String(cf.placementId), emp);
      if (cf.phase2UserId) empByUserId.set(String(cf.phase2UserId), emp);
      if (emp.userId) empByUserId.set(String(emp.userId), emp);
      if (!emp.payrollProfile) employeesMissingPayroll++;
    }

    const findMatch = (email: string, candId?: string, placementId?: string, userId?: string) => {
      if (placementId && empByPlacementId.has(placementId)) return empByPlacementId.get(placementId);
      if (candId && empByCandId.has(candId)) return empByCandId.get(candId);
      if (userId && empByUserId.has(userId)) return empByUserId.get(userId);
      const eKey = String(email || '').trim().toLowerCase();
      if (eKey && empByEmail.has(eKey)) return empByEmail.get(eKey);
      return null;
    };

    const items: SyncCandidateItem[] = [];
    const seenEmails = new Set<string>();
    const seenCandIds = new Set<string>();

    // 1. Placements (highest priority — carry salary, joining date & client)
    for (const p of placements) {
      const placementId = oidToString(p._id);
      const candidateId = oidToString(p.candidateId);
      const cand = candById.get(candidateId);
      if (!cand) continue;
      const email = String(cand.email || '').trim().toLowerCase();
      if (!email) continue;
      if (seenEmails.has(email) || (candidateId && seenCandIds.has(candidateId))) continue;
      seenEmails.add(email);
      if (candidateId) seenCandIds.add(candidateId);

      const job = jobById.get(oidToString(p.jobId)) || {};
      const client = clientById.get(oidToString(p.clientId)) || {};
      const fullName =
        [cand.firstName, cand.lastName].filter(Boolean).join(' ').trim() || email.split('@')[0];
      const { firstName, lastName } = splitName(fullName, email);
      const existing = findMatch(email, candidateId, placementId);
      const salary = Number(p.salaryOffered ?? p.salary ?? 0) || 0;
      const rawJoin =
        dateToIso(p.actualJoiningDate || p.joiningDate || p.startDate) || new Date().toISOString();
      const country = String(job.country || cand.country || '').trim() || defaults.countryCode;

      items.push({
        sourceKey: `plc:${placementId}`,
        sourceType: 'PLACEMENT',
        sourceLabel: client.companyName ? `Placement · ${client.companyName}` : 'Placement',
        candidateId,
        placementId,
        name: fullName,
        firstName,
        lastName,
        email,
        phone: String(cand.phone || '').trim() || null,
        designation: String(job.title || cand.currentTitle || 'Employee').trim(),
        department: String(job.department || client.companyName || 'General').trim(),
        clientName: String(client.companyName || '').trim() || null,
        country,
        city: String(job.city || cand.city || '').trim() || null,
        joiningDate: rawJoin.slice(0, 10),
        salaryOffered: salary,
        currencyCode: String(p.currency || defaults.currencyCode).toUpperCase(),
        statusLabel: String(p.status || 'PENDING').replace(/_/g, ' '),
        alreadySynced: Boolean(existing),
        existingEmployeeId: existing?.id || null,
        existingEmployeeCode: existing?.employeeId || null,
        hasPayrollProfile: Boolean(existing?.payrollProfile),
        hasCompensation: Boolean(existing?.compensation),
      });
    }

    // 2. Selected Applications (from Recruitment pipeline without Placement yet)
    for (const app of selectedApps) {
      const candidateId = oidToString(app.candidateId);
      const cand = candById.get(candidateId);
      if (!cand) continue;
      const email = String(cand.email || '').trim().toLowerCase();
      if (!email) continue;
      if (seenEmails.has(email) || (candidateId && seenCandIds.has(candidateId))) continue;
      seenEmails.add(email);
      if (candidateId) seenCandIds.add(candidateId);

      const job = jobById.get(oidToString(app.jobId)) || {};
      const fullName =
        [cand.firstName, cand.lastName].filter(Boolean).join(' ').trim() || email.split('@')[0];
      const { firstName, lastName } = splitName(fullName, email);
      const existing = findMatch(email, candidateId);
      const isPhase1 = String(cand.source || '').trim().toLowerCase() === 'phase1';

      items.push({
        sourceKey: `app:${oidToString(app._id)}`,
        sourceType: isPhase1 ? 'PHASE1' : 'SELECTED_CANDIDATE',
        sourceLabel: isPhase1 ? 'Phase 1 · Selected' : 'Selected Candidate',
        candidateId,
        name: fullName,
        firstName,
        lastName,
        email,
        phone: String(cand.phone || '').trim() || null,
        designation: String(job.title || cand.currentTitle || 'Employee').trim(),
        department: String(job.department || 'General').trim(),
        country: String(job.country || cand.country || '').trim() || defaults.countryCode,
        city: String(job.city || cand.city || '').trim() || null,
        joiningDate: new Date().toISOString().slice(0, 10),
        salaryOffered: 0,
        currencyCode: defaults.currencyCode,
        statusLabel: 'SELECTED',
        alreadySynced: Boolean(existing),
        existingEmployeeId: existing?.id || null,
        existingEmployeeCode: existing?.employeeId || null,
        hasPayrollProfile: Boolean(existing?.payrollProfile),
        hasCompensation: Boolean(existing?.compensation),
      });
    }

    // 3. Direct Phase 1 or PLACED candidates
    for (const cand of directCandidates) {
      const candidateId = oidToString(cand._id);
      const email = String(cand.email || '').trim().toLowerCase();
      if (!email) continue;
      if (seenEmails.has(email) || (candidateId && seenCandIds.has(candidateId))) continue;
      seenEmails.add(email);
      if (candidateId) seenCandIds.add(candidateId);

      const fullName =
        [cand.firstName, cand.lastName].filter(Boolean).join(' ').trim() || email.split('@')[0];
      const { firstName, lastName } = splitName(fullName, email);
      const existing = findMatch(email, candidateId);
      const isPhase1 = String(cand.source || '').trim().toLowerCase() === 'phase1';

      items.push({
        sourceKey: `cand:${candidateId}`,
        sourceType: isPhase1 ? 'PHASE1' : 'SELECTED_CANDIDATE',
        sourceLabel: isPhase1 ? 'Phase 1 Portal' : 'Placed Candidate',
        candidateId,
        name: fullName,
        firstName,
        lastName,
        email,
        phone: String(cand.phone || '').trim() || null,
        designation: String(cand.currentTitle || 'Employee').trim(),
        department: 'General',
        country: String(cand.country || '').trim() || defaults.countryCode,
        city: String(cand.city || '').trim() || null,
        joiningDate: new Date().toISOString().slice(0, 10),
        salaryOffered: 0,
        currencyCode: defaults.currencyCode,
        statusLabel: String(cand.status || 'ACTIVE'),
        alreadySynced: Boolean(existing),
        existingEmployeeId: existing?.id || null,
        existingEmployeeCode: existing?.employeeId || null,
        hasPayrollProfile: Boolean(existing?.payrollProfile),
        hasCompensation: Boolean(existing?.compensation),
      });
    }

    // 4. Phase 2 Team Users (so staff accounts also share one EMS + Payroll record)
    for (const u of teamUsers) {
      const userId = oidToString(u._id);
      const email = String(u.email || '').trim().toLowerCase();
      if (!email || seenEmails.has(email)) continue;
      seenEmails.add(email);

      const fullName =
        String(u.name || [u.firstName, u.lastName].filter(Boolean).join(' ')).trim() ||
        email.split('@')[0];
      const { firstName, lastName } = splitName(fullName, email);
      const existing = findMatch(email, undefined, undefined, userId);

      items.push({
        sourceKey: `usr:${userId}`,
        sourceType: 'TEAM_USER',
        sourceLabel: 'Phase 2 Team Member',
        userId,
        name: fullName,
        firstName,
        lastName,
        email,
        phone: String(u.phone || '').trim() || null,
        designation: String(u.designation || u.jobTitle || u.role || 'Team Member').trim(),
        department: String(u.department || 'General').trim(),
        country: defaults.countryCode,
        city: null,
        joiningDate: (dateToIso(u.createdAt) || new Date().toISOString()).slice(0, 10),
        salaryOffered: 0,
        currencyCode: defaults.currencyCode,
        statusLabel: String(u.role || 'MEMBER'),
        alreadySynced: Boolean(existing),
        existingEmployeeId: existing?.id || null,
        existingEmployeeCode: existing?.employeeId || null,
        hasPayrollProfile: Boolean(existing?.payrollProfile),
        hasCompensation: Boolean(existing?.compensation),
      });
    }

    const readyToSync = items.filter((i) => !i.alreadySynced).length;
    const alreadySynced = items.filter((i) => i.alreadySynced).length;

    return {
      tenantDb,
      defaultCountryCode: defaults.countryCode,
      defaultCurrencyCode: defaults.currencyCode,
      summary: {
        totalCandidates: items.length,
        readyToSync,
        alreadySynced,
        employeesMissingPayroll,
        bySource: {
          PHASE1: items.filter((i) => i.sourceType === 'PHASE1').length,
          PLACEMENT: items.filter((i) => i.sourceType === 'PLACEMENT').length,
          SELECTED_CANDIDATE: items.filter((i) => i.sourceType === 'SELECTED_CANDIDATE').length,
          TEAM_USER: items.filter((i) => i.sourceType === 'TEAM_USER').length,
        },
      },
      items,
    };
  }

  /**
   * Idempotently syncs selected (or all eligible) Phase 1 / Placement / Candidate / Team records
   * into ONE shared Employee + OnboardingHire + EmployeePayrollProfile (+ optional Compensation) record.
   */
  static async syncToEmsAndPayroll(
    scope: OrgScopeContext,
    options: {
      sourceKeys?: string[];
      backfillPayrollProfiles?: boolean;
      updateExisting?: boolean;
    } = {}
  ) {
    const tenantId = requireTenantId(scope);
    const preview = await this.previewSyncSources(scope);
    const defaults = await getTenantDefaultPayrollPack(tenantId);

    const selectedKeys =
      Array.isArray(options.sourceKeys) && options.sourceKeys.length > 0
        ? new Set(options.sourceKeys)
        : null;

    const toProcess = selectedKeys
      ? preview.items.filter((i) => selectedKeys.has(i.sourceKey))
      : preview.items.filter((i) => !i.alreadySynced || !i.hasPayrollProfile);

    let created = 0;
    let linked = 0;
    let updated = 0;
    let payrollCreated = 0;
    let compensationsCreated = 0;
    let skipped = 0;
    const errors: Array<{ email: string; name: string; message: string }> = [];
    const results: Array<{
      sourceKey: string;
      email: string;
      name: string;
      employeeCode: string;
      action: 'CREATED' | 'LINKED' | 'UPDATED' | 'SKIPPED';
    }> = [];

    for (const item of toProcess) {
      try {
        const emailLower = item.email.trim().toLowerCase();
        const existing = await prisma.employee.findFirst({
          where: {
            tenantId,
            email: { equals: emailLower, mode: 'insensitive' },
          },
          include: {
            payrollProfile: { select: { id: true } },
            compensation: { select: { id: true } },
          },
        });

        const existingCf = ((existing?.customFields || {}) as Record<string, any>) || {};
        const mergedCf: Record<string, any> = {
          ...existingCf,
          syncSource: item.sourceType,
          sourceLabel: item.sourceLabel,
          sharedRecord: true,
          syncedAt: new Date().toISOString(),
          ...(item.candidateId ? { phase1CandidateId: item.candidateId } : {}),
          ...(item.placementId ? { placementId: item.placementId } : {}),
          ...(item.userId ? { phase2UserId: item.userId } : {}),
          ...(item.clientName ? { clientName: item.clientName } : {}),
        };

        let emp: any = existing;
        let action: 'CREATED' | 'LINKED' | 'UPDATED' | 'SKIPPED' = 'SKIPPED';

        if (!emp) {
          const employeeCode = await nextEmployeeCode();
          const joiningDate = item.joiningDate ? new Date(item.joiningDate) : new Date();
          emp = await prisma.employee.create({
            data: {
              employeeId: employeeCode,
              firstName: item.firstName,
              lastName: item.lastName,
              email: emailLower,
              phone: item.phone || null,
              designation: item.designation || 'Employee',
              department: item.department || 'General',
              joiningDate: Number.isNaN(joiningDate.getTime()) ? new Date() : joiningDate,
              status: 'ACTIVE',
              tenantId,
              totalLeaves: 12,
              customFields: mergedCf,
            },
            include: {
              payrollProfile: { select: { id: true } },
              compensation: { select: { id: true } },
            },
          });
          created++;
          action = 'CREATED';
        } else {
          const patchData: Record<string, any> = { customFields: mergedCf };
          if (options.updateExisting && existing) {
            if (!existing.phone && item.phone) patchData.phone = item.phone;
            if ((!existing.designation || existing.designation === 'Employee') && item.designation) {
              patchData.designation = item.designation;
            }
            if ((!existing.department || existing.department === 'General') && item.department) {
              patchData.department = item.department;
            }
            action = 'UPDATED';
            updated++;
          } else {
            action = 'LINKED';
            linked++;
          }
          emp = await prisma.employee.update({
            where: { id: emp.id },
            data: patchData,
            include: {
              payrollProfile: { select: { id: true } },
              compensation: { select: { id: true } },
            },
          });
        }

        // Ensure single shared OnboardingHire link
        const existingHire = await prisma.onboardingHire
          .findFirst({
            where: {
              tenantId,
              OR: [{ employeeId: emp.id }, { email: { equals: emailLower, mode: 'insensitive' } }],
            },
          })
          .catch(() => null);

        if (existingHire) {
          if (!existingHire.employeeId || existingHire.employeeId !== emp.id) {
            await prisma.onboardingHire
              .update({
                where: { id: existingHire.id },
                data: { employeeId: emp.id, status: 'Completed', progress: 100 },
              })
              .catch(() => {});
          }
        } else if (action === 'CREATED') {
          await prisma.onboardingHire
            .create({
              data: {
                tenantId,
                name: item.name,
                role: item.designation || 'Employee',
                department: item.department || 'General',
                email: emailLower,
                phone: item.phone || null,
                country: item.country || defaults.countryCode,
                city: item.city || null,
                source:
                  item.sourceType === 'PLACEMENT' ||
                  item.sourceType === 'PHASE1' ||
                  item.sourceType === 'SELECTED_CANDIDATE'
                    ? 'EXTERNAL_ATS'
                    : 'MANUAL',
                employeeId: emp.id,
                joinDate: item.joiningDate,
                status: 'Completed',
                progress: 100,
                tasks: [],
              },
            })
            .catch(() => {});
        }

        // ALWAYS ensure EmployeePayrollProfile exists (connects EMS ↔ Payroll!)
        const ppRes = await ensurePayrollProfileForEmployee(
          tenantId,
          emp.id,
          item.country || defaults.countryCode
        );
        if (ppRes.created) payrollCreated++;

        // Auto-link initial compensation if offered salary came from Placement and none assigned yet
        if (item.salaryOffered > 0 && !emp.compensation && defaults.complianceProfileId) {
          try {
            const anchorType = defaults.complianceAnchorType || 'MONTHLY_GROSS';
            const anchorValue =
              anchorType === 'ANNUAL_CTC'
                ? item.salaryOffered
                : item.salaryOffered >= 1_000_000 && defaults.countryCode === 'CM'
                  ? item.salaryOffered / 12
                  : item.salaryOffered;
            await CompensationService.upsertCompensation(tenantId, {
              employeeId: emp.id,
              complianceProfileId: defaults.complianceProfileId,
              anchorType,
              anchorValue: Math.round(anchorValue),
            });
            compensationsCreated++;
          } catch {
            // Non-blocking: HR can adjust salary structure in Payroll → Employee pay
          }
        }

        results.push({
          sourceKey: item.sourceKey,
          email: emailLower,
          name: item.name,
          employeeCode: emp.employeeId,
          action,
        });
      } catch (err: any) {
        skipped++;
        errors.push({
          email: item.email,
          name: item.name,
          message: err?.message || 'Sync failed',
        });
      }
    }

    // Backfill Payroll profiles for any existing employees missing one
    let payrollBackfilled = 0;
    if (options.backfillPayrollProfiles !== false) {
      const emps = await prisma.employee.findMany({
        where: employeeWhereFromScope(scope),
        include: { payrollProfile: { select: { id: true } } },
      });
      for (const emp of emps as any[]) {
        if (!emp.payrollProfile) {
          const res = await ensurePayrollProfileForEmployee(tenantId, emp.id, defaults.countryCode);
          if (res.created) payrollBackfilled++;
        }
      }
    }

    return {
      created,
      linked,
      updated,
      payrollCreated: payrollCreated + payrollBackfilled,
      payrollBackfilled,
      compensationsCreated,
      skipped,
      errors,
      results,
      defaultCountryCode: defaults.countryCode,
      defaultCurrencyCode: defaults.currencyCode,
    };
  }
}
