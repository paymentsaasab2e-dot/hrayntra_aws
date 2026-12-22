import prisma from '../../shared/prisma';
import { provisionOnboardingForEmployeeOnly } from '../../shared/provisioning/memberProvisioning';
import { OrgScopeContext, employeeWhereFromScope } from '../../shared/org/org-scope.service';
import { requireTenantId } from '../../shared/tenant/tenant-scope';

const MONGO_OBJECT_ID = /^[0-9a-fA-F]{24}$/;

function isMongoObjectId(value: string) {
  return MONGO_OBJECT_ID.test(String(value || '').trim());
}

/** Empty location from the Add Employee form means no site. Prisma rejects "". */
function optionalObjectId(value: unknown, fieldLabel: string): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (!isMongoObjectId(raw)) {
    throw new Error(`${fieldLabel} is invalid`);
  }
  return raw;
}

/** Prisma Mongo rejects non-ObjectId values on `@db.ObjectId` fields. */
function employeeLookupWhere(idOrCode: string) {
  const key = String(idOrCode || '').trim();
  if (!key) return { id: { in: [] as string[] } };
  if (isMongoObjectId(key)) {
    return { OR: [{ id: key }, { employeeId: key }] };
  }
  return { employeeId: key };
}

export class EmployeeService {
  static async getAll(scope?: OrgScopeContext) {
    if (!scope?.tenantId) return [];
    return prisma.employee.findMany({
      where: employeeWhereFromScope(scope),
      include: {
        user: { select: { email: true, role: true } },
        location: true,
        orgUnit: { select: { id: true, name: true, levelOrder: true, isLeaf: true } },
      },
    });
  }

  static async getById(id: string, scope?: OrgScopeContext) {
    if (!scope?.tenantId) return null;
    const scopeWhere = employeeWhereFromScope(scope);
    // UI routes use human employeeId (e.g. EMP-001 / P2-…) while some callers pass Mongo _id.
    const employee = await prisma.employee.findFirst({
      where: {
        AND: [scopeWhere, employeeLookupWhere(id)],
      },
      include: {
        user: { select: { email: true, role: true } },
        location: true,
        orgUnit: { select: { id: true, name: true, levelOrder: true, isLeaf: true } },
      },
    });
    return employee;
  }

  static async create(scope: OrgScopeContext, data: any) {
    const tenantId = requireTenantId(scope);

    const firstName = String(data.firstName || '').trim();
    const lastName = String(data.lastName || '').trim();
    const email = String(data.email || '').trim().toLowerCase();
    const employeeId = String(data.employeeId || '').trim();
    const designation = String(data.designation || '').trim();
    const department = String(data.department || '').trim();
    const joiningRaw = data.joiningDate;

    if (!firstName || !lastName) throw new Error('First name and last name are required');
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Valid email is required');
    if (!employeeId) throw new Error('Employee ID is required');
    if (!designation) throw new Error('Designation is required');
    if (!department) throw new Error('Department is required');
    if (!joiningRaw || Number.isNaN(new Date(joiningRaw).getTime())) {
      throw new Error('Valid joining date is required');
    }

    const duplicate = await prisma.employee.findFirst({
      where: {
        tenantId,
        OR: [{ email: { equals: email, mode: 'insensitive' } }, { employeeId }],
      },
      select: { id: true, email: true, employeeId: true },
    });
    if (duplicate) {
      if (String(duplicate.email || '').toLowerCase() === email) {
        throw new Error('An employee with this email already exists');
      }
      throw new Error('An employee with this employee ID already exists');
    }

    if (data.orgUnitId) {
      const ou = await prisma.orgUnit.findFirst({
        where: { id: data.orgUnitId, tenantId },
      });
      if (!ou) throw new Error('Org unit not found in your company');
    }

    const employee = await prisma.employee.create({
      data: {
        employeeId,
        firstName,
        lastName,
        email,
        phone: data.phone,
        designation,
        department,
        joiningDate: new Date(joiningRaw),
        dateOfBirth: data.dateOfBirth ? new Date(data.dateOfBirth) : null,
        avatar: data.avatar || null,
        status: data.status || 'ACTIVE',
        locationId: optionalObjectId(data.locationId, 'Work location'),
        orgUnitId: data.orgUnitId ? optionalObjectId(data.orgUnitId, 'Org unit') : null,
        reportsToUserId: data.reportsToUserId ? optionalObjectId(data.reportsToUserId, 'Reporting manager') : null,
        totalLeaves: data.totalLeaves || 12,
        tenantId,
        ...(data.userId && { user: { connect: { id: data.userId } } }),
      },
    });

    await provisionOnboardingForEmployeeOnly({
      name: `${employee.firstName} ${employee.lastName}`,
      role: employee.designation,
      department: employee.department,
      email: employee.email,
      employeeId: employee.id,
    });

    return employee;
  }

  static async update(scope: OrgScopeContext, id: string, data: any) {
    const existing = await prisma.employee.findFirst({
      where: {
        AND: [employeeWhereFromScope(scope), employeeLookupWhere(id)],
      },
    });
    if (!existing) throw new Error('Employee not found');

    if (data.orgUnitId) {
      const tenantId = requireTenantId(scope);
      const ou = await prisma.orgUnit.findFirst({
        where: { id: data.orgUnitId, tenantId },
      });
      if (!ou) throw new Error('Org unit not found in your company');
    }

    const { tenantId: _ignore, ...safe } = data;
    return prisma.employee.update({
      where: { id: existing.id },
      data: {
        ...safe,
        joiningDate: data.joiningDate ? new Date(data.joiningDate) : undefined,
        dateOfBirth: data.dateOfBirth !== undefined ? (data.dateOfBirth ? new Date(data.dateOfBirth) : null) : undefined,
        avatar: data.avatar !== undefined ? data.avatar : undefined,
        locationId: data.locationId !== undefined ? optionalObjectId(data.locationId, 'Work location') : undefined,
        orgUnitId: data.orgUnitId !== undefined ? (data.orgUnitId ? optionalObjectId(data.orgUnitId, 'Org unit') : null) : undefined,
        reportsToUserId: data.reportsToUserId !== undefined ? (data.reportsToUserId ? optionalObjectId(data.reportsToUserId, 'Reporting manager') : null) : undefined,
        totalLeaves: data.totalLeaves,
      },
    });
  }

  static async delete(scope: OrgScopeContext, id: string) {
    const employee = await prisma.employee.findFirst({
      where: {
        AND: [employeeWhereFromScope(scope), employeeLookupWhere(id)],
      },
      select: { id: true, userId: true },
    });

    if (!employee) {
      throw new Error('Employee not found');
    }

    const mongoId = employee.id;
    await prisma.$transaction([
      prisma.attendance.deleteMany({ where: { employeeId: mongoId } }),
      prisma.leave.deleteMany({ where: { employeeId: mongoId } }),
      prisma.task.deleteMany({ where: { assignedTo: mongoId } }),
      prisma.assetAllocation.deleteMany({ where: { employeeId: mongoId } }),
      prisma.document.deleteMany({ where: { employeeId: mongoId } }),
      prisma.performanceReview.deleteMany({ where: { employeeId: mongoId } }),
      prisma.employeeEmergencyContact.deleteMany({ where: { employeeId: mongoId } }),
      prisma.employeeDependent.deleteMany({ where: { employeeId: mongoId } }),
      prisma.employeeNominee.deleteMany({ where: { employeeId: mongoId } }),
      prisma.employmentHistory.deleteMany({ where: { employeeId: mongoId } }),
      prisma.employeeChangeRequest.deleteMany({ where: { employeeId: mongoId } }),
      prisma.employee.delete({ where: { id: mongoId } }),
    ]);

    return { success: true };
  }
}
