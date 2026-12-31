import prisma from '../../shared/prisma';
import { nextEmployeeCode, provisionOnboardingForEmployeeOnly } from '../../shared/provisioning/memberProvisioning';
import { OrgScopeContext, employeeWhereFromScope } from '../../shared/org/org-scope.service';
import { requireTenantId } from '../../shared/tenant/tenant-scope';
import { ensurePayrollProfileForEmployee } from './phase1-sync.service';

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
        payrollProfile: { select: { id: true, countryCode: true, bankAccount: true, pan: true } },
        compensation: { select: { id: true, anchorValue: true, currencyCode: true } },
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
        payrollProfile: { select: { id: true, countryCode: true, bankAccount: true, pan: true } },
        compensation: { select: { id: true, anchorValue: true, currencyCode: true } },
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
        customFields: data.customFields || { syncSource: 'MANUAL', sourceLabel: 'Manual Entry', sharedRecord: true },
        ...(data.userId && { user: { connect: { id: data.userId } } }),
      },
    });

    // Guarantee single shared record in EMS + Payroll immediately upon creation.
    try {
      await ensurePayrollProfileForEmployee(tenantId, employee.id, data.countryCode || null);
    } catch {
      // Non-blocking: employee record is still created.
    }

    await provisionOnboardingForEmployeeOnly({
      name: `${employee.firstName} ${employee.lastName}`,
      role: employee.designation,
      department: employee.department,
      email: employee.email,
      employeeId: employee.id,
      tenantId,
    });

    return employee;
  }

  static async bulkCreate(scope: OrgScopeContext, rows: any[]) {
    const created: any[] = [];
    const errors: Array<{ row: number; message: string }> = [];

    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index] || {};
      try {
        const fullName = String(row.name || `${row.firstName || ''} ${row.lastName || ''}`).trim();
        const nameParts = fullName.split(/\s+/).filter(Boolean);
        const firstName = String(row.firstName || nameParts[0] || '').trim();
        const lastName = String(row.lastName || nameParts.slice(1).join(' ') || firstName).trim();
        const employeeId = String(row.employeeId || row.employeeCode || '').trim() || await nextEmployeeCode();
        const employee = await this.create(scope, {
          firstName,
          lastName,
          email: row.email,
          employeeId,
          designation: row.designation || row.role || 'Employee',
          department: row.department || 'General',
          joiningDate: row.joiningDate || row.joinDate || new Date().toISOString().slice(0, 10),
          phone: row.phone || null,
          status: 'ACTIVE',
        });
        created.push(employee);
      } catch (error: any) {
        errors.push({ row: index + 2, message: error?.message || 'Could not add employee' });
      }
    }

    return {
      created,
      errors,
      createdCount: created.length,
      errorCount: errors.length,
    };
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

    const updateData: Record<string, unknown> = {};
    if (data.firstName !== undefined) updateData.firstName = String(data.firstName).trim();
    if (data.lastName !== undefined) updateData.lastName = String(data.lastName).trim();
    if (data.email !== undefined) updateData.email = String(data.email).trim().toLowerCase();
    if (data.phone !== undefined) updateData.phone = data.phone ? String(data.phone).trim() : null;
    if (data.designation !== undefined) updateData.designation = String(data.designation).trim();
    if (data.department !== undefined) updateData.department = String(data.department).trim();
    if (data.status !== undefined) updateData.status = data.status;
    if (data.joiningDate) updateData.joiningDate = new Date(data.joiningDate);
    if (data.dateOfBirth !== undefined) updateData.dateOfBirth = data.dateOfBirth ? new Date(data.dateOfBirth) : null;
    if (data.avatar !== undefined) updateData.avatar = data.avatar;
    if (data.locationId !== undefined) updateData.locationId = optionalObjectId(data.locationId, 'Work location');
    if (data.orgUnitId !== undefined) updateData.orgUnitId = data.orgUnitId ? optionalObjectId(data.orgUnitId, 'Org unit') : null;
    if (data.reportsToUserId !== undefined) {
      updateData.reportsToUserId = data.reportsToUserId ? optionalObjectId(data.reportsToUserId, 'Reporting manager') : null;
    }
    if (data.totalLeaves !== undefined) updateData.totalLeaves = data.totalLeaves;
    if (data.probationEndDate !== undefined) {
      updateData.probationEndDate = data.probationEndDate ? new Date(data.probationEndDate) : null;
    }
    if (data.customFields !== undefined) updateData.customFields = data.customFields;

    const updated = await prisma.employee.update({
      where: { id: existing.id },
      data: updateData,
    });

    // Propagate shared profile edits to linked OnboardingHire record.
    try {
      const linkedHire = await prisma.onboardingHire.findFirst({
        where: { employeeId: existing.id },
        select: { id: true },
      });
      if (linkedHire) {
        const hirePatch: Record<string, any> = {};
        if (data.firstName !== undefined || data.lastName !== undefined) {
          hirePatch.name = `${updated.firstName} ${updated.lastName}`.trim();
        }
        if (data.email !== undefined) hirePatch.email = updated.email;
        if (data.phone !== undefined) hirePatch.phone = updated.phone;
        if (data.designation !== undefined) hirePatch.role = updated.designation;
        if (data.department !== undefined) hirePatch.department = updated.department;
        if (Object.keys(hirePatch).length > 0) {
          await prisma.onboardingHire.update({ where: { id: linkedHire.id }, data: hirePatch });
        }
      }
    } catch {
      // Non-blocking sync
    }

    return updated;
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
