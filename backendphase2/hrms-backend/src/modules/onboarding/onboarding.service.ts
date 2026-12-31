import prisma, { getActiveTenantDbName } from '../../shared/prisma';
import bcrypt from 'bcryptjs';
import { CompensationService } from '../compensation/compensation.service';
import { ensurePayrollProfileForEmployee } from '../employees/phase1-sync.service';
import { PolicyService } from '../policies/policy.service';
import { nextEmployeeCode } from '../../shared/provisioning/memberProvisioning';
import { sendWelcomeUserEmail } from '../../shared/email/resend.service';
import { NotificationService } from '../notifications/notification.service';
import { defaultPermissionsForRole, normalizePermissions } from '../../shared/permissions';
import { getTenantPackage, resolveTenantUserPermissions } from '../../shared/tenant-packages';

const DEFAULT_TASKS = [
  { label: 'Salary & CTC Structure Assigned', done: false },
  { label: 'Hardware Allocation', done: false },
  { label: 'Email & Workspace Setup', done: false },
  { label: 'Policy Documentation Signature', done: false },
  { label: 'Induction Meeting', done: false },
  { label: 'Team Introduction', done: false },
];

function splitName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: 'New', lastName: 'Hire' };
  if (parts.length === 1) return { firstName: parts[0], lastName: 'Hire' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

function recalcProgress(tasks: { label: string; done: boolean }[]) {
  const completedCount = tasks.filter((t) => t.done).length;
  const progress = tasks.length ? Math.round((completedCount / tasks.length) * 100) : 0;
  const status = progress === 100 ? 'Completed' : progress > 0 ? 'In Progress' : 'Pending';
  return { progress, status };
}

/** Avoid Prisma Malformed ObjectID 500s when :id is a path slug (e.g. workforce-planning). */
function isMongoObjectId(value: string | null | undefined): boolean {
  return /^[0-9a-fA-F]{24}$/.test(String(value || '').trim());
}

export interface GraduationOptions {
  createLogin?: boolean;
  password?: string;
  role?: string;
  sendWelcomeEmail?: boolean;
  locationId?: string;
  orgUnitId?: string;
  employeeCode?: string;
}

export class OnboardingService {
  static async getAll(filters: any = {}, tenantId?: string | null) {
    // Fail closed: no tenant → empty list (never leak across companies)
    if (!tenantId) return [];

    const where: any = {
      OR: [
        { tenantId },
        { tenantId: null },
        { tenantId: { isSet: false } },
      ],
    };
    if (filters.status) where.status = filters.status;

    return prisma.onboardingHire.findMany({
      where,
      include: { compensation: { include: { complianceProfile: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async getById(id: string, tenantId?: string | null) {
    if (!isMongoObjectId(id)) return null;
    const hire = await prisma.onboardingHire.findUnique({
      where: { id },
      include: { compensation: { include: { complianceProfile: true } } },
    });
    if (!hire) return null;
    if (tenantId && hire.tenantId && hire.tenantId !== tenantId) return null;
    return hire;
  }

  static async create(data: any, tenantId?: string | null) {
    if (!tenantId) throw new Error('Tenant context required to create onboarding hire');
    const tasks = data.tasks || DEFAULT_TASKS;
    const { progress, status } = recalcProgress(tasks);

    const hire = await prisma.onboardingHire.create({
      data: {
        tenantId,
        name: data.name,
        role: data.role,
        department: data.department,
        email: data.email || null,
        phone: data.phone || null,
        country: data.country || null,
        region: data.region || null,
        city: data.city || null,
        locality: data.locality || null,
        source: ['MANUAL', 'BULK_IMPORT', 'EXTERNAL_ATS'].includes(data.source)
          ? data.source
          : (data.source && (data.source.toUpperCase().includes('ATS') || data.source === 'PREBOARDING'))
          ? 'EXTERNAL_ATS'
          : 'MANUAL',
        joinDate: data.joinDate || new Date().toISOString().slice(0, 10),
        progress,
        status,
        tasks,
      },
    });

    if (tenantId && data.offerLetterFile?.url) {
      const kb = Math.max(1, Math.round(Number(data.offerLetterFile.sizeBytes || 0) / 1024));
      await prisma.document
        .create({
          data: {
            tenantId,
            name: `Offer Letter — ${data.name}`,
            type: String(data.offerLetterFile.originalName || 'PDF').split('.').pop()?.toUpperCase() || 'PDF',
            category: 'Offer Letter',
            uploadedBy: String(data.uploadedBy || 'HR'),
            size: `${kb} KB`,
            url: String(data.offerLetterFile.url),
            status: 'Active',
            tags: ['Offer Letter', 'Onboarding', String(hire.id)],
          },
        })
        .catch(() => {});
    }

    if (tenantId && data.compensation?.complianceProfileId) {
      await CompensationService.upsertCompensation(tenantId, {
        onboardingHireId: hire.id,
        ...data.compensation,
      });
      const tasksWithSalary = tasks.map((t: any) =>
        t.label === 'Salary & CTC Structure Assigned' ? { ...t, done: true } : t
      );
      const recalc = recalcProgress(tasksWithSalary);
      return prisma.onboardingHire.update({
        where: { id: hire.id },
        data: { tasks: tasksWithSalary, ...recalc },
        include: { compensation: { include: { complianceProfile: true } } },
      });
    }

    return prisma.onboardingHire.findUnique({
      where: { id: hire.id },
      include: { compensation: { include: { complianceProfile: true } } },
    });
  }

  static async bulkCreate(candidates: any[], tenantId?: string | null, source = 'BULK_IMPORT') {
    const created = [];
    for (const candidate of candidates) {
      const hire = await this.create({ ...candidate, source }, tenantId);
      created.push(hire);
    }
    return created;
  }

  static async update(id: string, data: any, tenantId?: string | null) {
    const existing = await this.getById(id, tenantId);
    if (!existing) throw new Error('Onboarding hire not found');

    const updated = await prisma.onboardingHire.update({
      where: { id },
      data: {
        name: data.name,
        role: data.role,
        department: data.department,
        email: data.email,
        phone: data.phone,
        country: data.country,
        region: data.region,
        city: data.city,
        locality: data.locality,
        joinDate: data.joinDate,
        source: data.source,
        employeeId: data.employeeId,
        userId: data.userId,
        tasks: data.tasks,
        progress: data.progress,
        status: data.status,
      },
      include: { compensation: { include: { complianceProfile: true } } },
    });

    if (tenantId && data.compensation) {
      await CompensationService.upsertCompensation(tenantId, {
        onboardingHireId: id,
        ...data.compensation,
      });
    }

    return prisma.onboardingHire.findUnique({
      where: { id },
      include: { compensation: { include: { complianceProfile: true } } },
    }) || updated;
  }

  static async updateTask(id: string, taskLabel: string, done: boolean, tenantId?: string | null) {
    const hire = await this.getById(id, tenantId);
    if (!hire) throw new Error('Onboarding hire not found');

    const tasks = (hire.tasks as any[]).map((t) =>
      t.label === taskLabel ? { ...t, done } : t
    );
    const recalc = recalcProgress(tasks);

    return prisma.onboardingHire.update({
      where: { id },
      data: { tasks, ...recalc },
      include: { compensation: { include: { complianceProfile: true } } },
    });
  }

  static async complete(id: string, tenantId?: string | null, options: GraduationOptions = {}) {
    const hire = await this.getById(id, tenantId);
    if (!hire) throw new Error('Onboarding hire not found');

    const { firstName, lastName } = splitName(hire.name);
    const email =
      hire.email?.trim() ||
      `${firstName.toLowerCase()}.${lastName.toLowerCase().replace(/\s+/g, '')}@company.local`;

    // 1. Resolve or Create Employee
    let employee: any = null;
    if (hire.employeeId) {
      employee = await prisma.employee.findUnique({ where: { id: hire.employeeId } });
    }

    if (!employee) {
      // Check if employee with same email already exists
      const existingEmployee = await prisma.employee.findUnique({ where: { email } });
      if (existingEmployee) {
        employee = existingEmployee;
      } else {
        let employeeCode = options.employeeCode?.trim() || (await nextEmployeeCode());
        const codeConflict = await prisma.employee.findUnique({ where: { employeeId: employeeCode } });
        if (codeConflict) {
          employeeCode = await nextEmployeeCode();
        }

        const joiningDate = hire.joinDate ? new Date(hire.joinDate) : new Date();
        let probationEndDate: Date | null = null;
        if (tenantId) {
          try {
            const rules = await PolicyService.getActiveRules(tenantId);
            const probationMonths = rules?.exit?.probationMonths ?? 3;
            probationEndDate = new Date(joiningDate);
            probationEndDate.setMonth(probationEndDate.getMonth() + probationMonths);
          } catch {
            probationEndDate = new Date(joiningDate);
            probationEndDate.setMonth(probationEndDate.getMonth() + 3);
          }
        }

        employee = await prisma.employee.create({
          data: {
            employeeId: employeeCode,
            firstName,
            lastName,
            email,
            phone: hire.phone || null,
            designation: hire.role,
            department: hire.department,
            joiningDate,
            probationEndDate,
            status: 'ACTIVE',
            tenantId: tenantId || null,
            locationId: options.locationId || null,
            orgUnitId: options.orgUnitId || null,
          },
        });
      }
    }

    // Link compensation if present
    if (tenantId && employee?.id) {
      try {
        await CompensationService.linkCompensationToEmployee(id, employee.id, tenantId);
      } catch (e: any) {
        console.warn('Compensation link notice during graduation:', e?.message || e);
      }
      // Always guarantee shared Payroll Profile on graduation so employee immediately appears in Payroll
      try {
        await ensurePayrollProfileForEmployee(tenantId, employee.id, (hire as any).country || null);
      } catch (e: any) {
        console.warn('Payroll profile sync notice during graduation:', e?.message || e);
      }
    }

    // 2. Resolve or Create User Login Account
    let user: any = null;
    let plainPassword = options.password?.trim() || '';
    let isNewUser = false;
    let emailSent = false;
    let userMessage = '';
    const shouldCreateLogin = options.createLogin !== false;

    if (shouldCreateLogin && employee) {
      // Check if user already exists
      let existingUser: any = null;
      if (hire.userId || employee.userId) {
        const uId = hire.userId || employee.userId;
        existingUser = await prisma.user.findUnique({ where: { id: uId } });
      }
      if (!existingUser && employee.email) {
        existingUser = await prisma.user.findUnique({ where: { email: employee.email } });
      }

      if (existingUser) {
        user = existingUser;
        isNewUser = false;
        userMessage = 'Existing login account linked';
        if (!employee.userId || employee.userId !== user.id) {
          employee = await prisma.employee.update({
            where: { id: employee.id },
            data: { userId: user.id },
          });
        }
      } else {
        // Check seat limit
        if (tenantId) {
          const tenant = await prisma.tenant.findUnique({
            where: { id: tenantId },
            select: { maxUsers: true, packageKey: true, packagePermissions: true },
          });
          if (tenant) {
            const userCount = await prisma.user.count({ where: { tenantId } });
            if (userCount >= (tenant.maxUsers || 25)) {
              throw new Error(
                `User seat limit reached (${tenant.maxUsers}). Cannot create login account. Please upgrade plan.`
              );
            }
          }
        }

        // Auto-generate secure clean temporary password if not supplied
        if (!plainPassword) {
          const randNum = Math.floor(1000 + Math.random() * 9000);
          plainPassword = `Welcome@${randNum}`;
        }

        const role = (options.role as any) || 'EMPLOYEE';
        let permissions = normalizePermissions(role, defaultPermissionsForRole(role));

        if (tenantId) {
          const tenant = await prisma.tenant.findUnique({
            where: { id: tenantId },
            select: { packageKey: true, packagePermissions: true },
          });
          if (tenant) {
            const pkg = getTenantPackage(tenant.packageKey);
            const ceiling = (tenant.packagePermissions as any) || pkg.permissions;
            permissions = resolveTenantUserPermissions(role, ceiling);
          }
        }

        const hashedPassword = await bcrypt.hash(plainPassword, 10);
        const displayName = `${employee.firstName} ${employee.lastName}`.trim();

        user = await prisma.user.create({
          data: {
            email: employee.email,
            password: hashedPassword,
            role,
            displayName,
            permissions,
            status: 'ACTIVE',
            tenantId: tenantId || null,
            orgUnitId: employee.orgUnitId || options.orgUnitId || null,
          },
        });

        isNewUser = true;
        userMessage = 'New login account created';

        // Link User to Employee
        employee = await prisma.employee.update({
          where: { id: employee.id },
          data: { userId: user.id },
        });

        // Dispatch Welcome Email
        const welcomeEnabled = await NotificationService.isEmailEnabledForTenant(tenantId, 'WELCOME_EMAIL');
        if (options.sendWelcomeEmail !== false && welcomeEnabled) {
          try {
            const emailRes = await sendWelcomeUserEmail({
              to: employee.email,
              displayName,
              email: employee.email,
              password: plainPassword,
              role,
              employeeId: employee.employeeId,
            });
            emailSent = emailRes?.sent ?? false;
          } catch (err: any) {
            console.warn('Welcome email delivery error:', err?.message || err);
            emailSent = false;
          }
        }
      }
    }

    // 3. Mark Tasks Done & Graduate Hire
    let tasks = Array.isArray(hire.tasks) ? [...hire.tasks] : [...DEFAULT_TASKS];
    tasks = tasks.map((t: any) => ({ ...t, done: true }));

    const hasLoginTask = tasks.some((t: any) => t.label === 'HRMS Login Account Created');
    if (!hasLoginTask && shouldCreateLogin) {
      tasks.unshift({ label: 'HRMS Login Account Created', done: true });
    }

    const recalc = recalcProgress(tasks);

    const updatedHire = await prisma.onboardingHire.update({
      where: { id },
      data: {
        employeeId: employee?.id || null,
        userId: user?.id || hire.userId || null,
        tasks,
        ...recalc,
        status: 'Completed',
      },
      include: { compensation: { include: { complianceProfile: true } } },
    });

    if (employee) {
      void NotificationService.notifyTenantHr({
        tenantId: tenantId || null,
        event: 'ONBOARDING_COMPLETED',
        title: 'New employee onboarded',
        description: `${employee.firstName} ${employee.lastName} (${employee.employeeId}) is now an employee in ${employee.department}.`,
        relatedPath: `/employees/${employee.employeeId}`,
        relatedId: employee.id,
      });
    }

    return {
      hire: updatedHire,
      employee: employee
        ? {
            id: employee.id,
            employeeId: employee.employeeId,
            firstName: employee.firstName,
            lastName: employee.lastName,
            name: `${employee.firstName} ${employee.lastName}`.trim(),
            email: employee.email,
            department: employee.department,
            designation: employee.designation,
            joiningDate: employee.joiningDate,
            status: employee.status,
          }
        : null,
      user: user
        ? {
            id: user.id,
            email: user.email,
            role: user.role,
            displayName: user.displayName,
            status: user.status,
          }
        : null,
      credentials: {
        email: employee?.email || hire.email,
        password: plainPassword || null,
        role: user?.role || 'EMPLOYEE',
        isNewUser,
        emailSent,
        message: userMessage,
      },
    };
  }

  static async getPlacementCandidates(tenantId?: string | null) {
    // Fail closed: require active tenant DB so placements never leak across tenants.
    const activeDb = getActiveTenantDbName();
    if (!activeDb) return [];

    const EXCLUDED_STATUSES = [
      'CANCELLED',
      'OFFER_REJECTED',
      'NO_SHOW',
      'DROPPED',
      'WITHDRAWN',
      'FAILED',
      'REPLACED',
    ];

    const oidToString = (val: any): string => {
      if (!val) return '';
      if (typeof val === 'string') return val.trim();
      if (typeof val === 'object') {
        if (typeof val.$oid === 'string') return val.$oid.trim();
        if (typeof val.toHexString === 'function') return val.toHexString();
      }
      return String(val).trim();
    };

    const dateToIso = (val: any): string | null => {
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
    };

    const mapStage = (statusRaw: string): { stage: string; stageLabel: string } => {
      const st = String(statusRaw || 'PENDING').toUpperCase();
      switch (st) {
        case 'JOINED':
          return { stage: 'READY_TO_JOIN', stageLabel: 'Joined · Placement' };
        case 'ACTIVE':
          return { stage: 'READY_TO_JOIN', stageLabel: 'Active · Placement' };
        case 'COMPLETED':
          return { stage: 'READY_TO_JOIN', stageLabel: 'Completed · Placement' };
        case 'JOINING_SCHEDULED':
          return { stage: 'READY_TO_JOIN', stageLabel: 'Joining Scheduled' };
        case 'OFFER_ACCEPTED':
          return { stage: 'OFFER_ACCEPTED', stageLabel: 'Offer Accepted' };
        case 'OFFER_SENT':
          return { stage: 'OFFER_RELEASED', stageLabel: 'Offer Released' };
        case 'REPLACEMENT_REQUIRED':
          return { stage: 'SALARY_DISCUSSION', stageLabel: 'Replacement Required' };
        default:
          return { stage: 'SALARY_DISCUSSION', stageLabel: 'Placement Pending' };
      }
    };

    let placements: any[] = [];
    try {
      const placementRes: any = await prisma.$runCommandRaw({
        find: 'placements',
        filter: {
          $and: [
            { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
            { status: { $nin: EXCLUDED_STATUSES } },
          ],
        },
        sort: { updatedAt: -1, createdAt: -1 },
        limit: 500,
      });
      placements = Array.isArray(placementRes?.cursor?.firstBatch)
        ? placementRes.cursor.firstBatch
        : [];
    } catch (err: any) {
      console.warn('[onboarding] Failed to query tenant placements:', err?.message || err);
      return [];
    }

    if (!placements.length) return [];

    const uniqueOids = (ids: string[]) =>
      Array.from(new Set(ids.filter((id) => /^[a-fA-F0-9]{24}$/.test(id)))).map((id) => ({
        $oid: id,
      }));

    const candidateOids = uniqueOids(placements.map((p) => oidToString(p.candidateId)));
    const jobOids = uniqueOids(placements.map((p) => oidToString(p.jobId)));
    const clientOids = uniqueOids(placements.map((p) => oidToString(p.clientId)));

    const tenantScope = tenantId
      ? { OR: [{ tenantId }, { tenantId: null }, { tenantId: { isSet: false } }] }
      : {};

    const [candRes, jobRes, clientRes, existingHires, existingEmployees] = await Promise.all([
      candidateOids.length
        ? prisma
            .$runCommandRaw({ find: 'candidates', filter: { _id: { $in: candidateOids } }, limit: 500 })
            .catch(() => null)
        : Promise.resolve(null),
      jobOids.length
        ? prisma
            .$runCommandRaw({ find: 'jobs', filter: { _id: { $in: jobOids } }, limit: 500 })
            .catch(() => null)
        : Promise.resolve(null),
      clientOids.length
        ? prisma
            .$runCommandRaw({ find: 'clients', filter: { _id: { $in: clientOids } }, limit: 500 })
            .catch(() => null)
        : Promise.resolve(null),
      tenantId
        ? prisma.onboardingHire
            .findMany({ where: tenantScope, select: { email: true } })
            .catch(() => [])
        : Promise.resolve([]),
      tenantId
        ? prisma.employee
            .findMany({ where: tenantScope, select: { email: true } })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const toMap = (res: any) => {
      const m = new Map<string, any>();
      const batch = Array.isArray(res?.cursor?.firstBatch) ? res.cursor.firstBatch : [];
      for (const doc of batch) {
        const key = oidToString(doc?._id);
        if (key) m.set(key, doc);
      }
      return m;
    };

    const candidatesById = toMap(candRes);
    const jobsById = toMap(jobRes);
    const clientsById = toMap(clientRes);

    const onboardedEmails = new Set<string>();
    for (const h of existingHires as any[]) {
      const e = String(h?.email || '').trim().toLowerCase();
      if (e) onboardedEmails.add(e);
    }
    for (const emp of existingEmployees as any[]) {
      const e = String(emp?.email || '').trim().toLowerCase();
      if (e) onboardedEmails.add(e);
    }

    const seenCandidateIds = new Set<string>();
    const results: any[] = [];

    for (const p of placements) {
      const placementId = oidToString(p._id);
      const candidateId = oidToString(p.candidateId);
      if (!placementId || !candidateId) continue;
      if (seenCandidateIds.has(candidateId)) continue;

      const cand = candidatesById.get(candidateId);
      if (!cand) continue;

      const email = String(cand.email || '').trim();
      const emailKey = email.toLowerCase();
      if (emailKey && onboardedEmails.has(emailKey)) continue;

      seenCandidateIds.add(candidateId);

      const job = jobsById.get(oidToString(p.jobId)) || {};
      const client = clientsById.get(oidToString(p.clientId)) || {};

      const fullName =
        [cand.firstName, cand.lastName].filter(Boolean).join(' ').trim() ||
        email ||
        'Placed Candidate';
      const phone = String(cand.phone || '').trim();
      const role = String(job.title || cand.currentTitle || 'Placed Role').trim();
      const department = String(job.department || client.companyName || 'General').trim();
      const country = String(job.country || cand.country || 'India').trim();
      const jobCity = String(job.city || '').trim();
      const candCity = String(cand.city || '').trim();
      const city =
        (jobCity && jobCity.toLowerCase() !== country.toLowerCase() ? jobCity : '') ||
        (candCity && candCity.toLowerCase() !== country.toLowerCase() ? candCity : '') ||
        String(client.city || '').trim() ||
        jobCity ||
        candCity ||
        '';
      const currency = String(p.currency || 'INR').trim().toUpperCase();
      const annualCtc = Number(p.salaryOffered ?? p.salary ?? 0) || 0;
      const rawJoinIso =
        dateToIso(p.actualJoiningDate || p.joiningDate || p.startDate) || new Date().toISOString();
      const targetJoinDate = rawJoinIso.slice(0, 10);
      const joinMs = new Date(targetJoinDate).getTime();
      const todayMs = new Date(new Date().toISOString().slice(0, 10)).getTime();
      const noticePeriodDays =
        Number.isFinite(joinMs) && joinMs > todayMs
          ? Math.max(0, Math.ceil((joinMs - todayMs) / (24 * 60 * 60 * 1000)))
          : 0;

      const { stage, stageLabel } = mapStage(p.status);
      const clientName = String(client.companyName || '').trim();
      const source = clientName ? `Placement · ${clientName}` : 'Recruitment Placement';

      results.push({
        id: `plc_${placementId}`,
        placementId,
        candidateId,
        placementStatus: String(p.status || 'PENDING').toUpperCase(),
        clientName: clientName || undefined,
        name: fullName,
        email,
        phone,
        role,
        department,
        source,
        atsCandidateId: `PLC-${placementId.slice(-6).toUpperCase()}`,
        stage,
        stageLabel,
        offerPackage: annualCtc > 0 ? `${currency} ${annualCtc.toLocaleString('en-US')}` : 'Package TBD',
        annualCtc,
        currency,
        country,
        city,
        targetJoinDate,
        noticePeriodDays,
        discussionNotes:
          String(p.notes || p.candidateOfferRemark || '').trim() ||
          `Synced from Recruitment Placements (${String(p.status || 'PENDING').replace(/_/g, ' ')}).`,
        bgvStatus: 'NOT_INITIATED',
        panAadhaarStatus: 'NOT_INITIATED',
        relievingLetterStatus: 'NOT_INITIATED',
        educationStatus: 'NOT_INITIATED',
        bankDetailsStatus: 'NOT_INITIATED',
        docsSubmitted: 0,
        docsTotal: 4,
      });
    }

    return results;
  }

  static async delete(id: string, tenantId?: string | null) {
    const hire = await this.getById(id, tenantId);
    if (!hire) throw new Error('Onboarding hire not found');
    await prisma.employeeCompensation.deleteMany({ where: { onboardingHireId: id } });
    return prisma.onboardingHire.delete({ where: { id } });
  }
}
