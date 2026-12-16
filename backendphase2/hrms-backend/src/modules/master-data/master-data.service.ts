import prisma from '../../shared/prisma';
import { PolicyService } from '../policies/policy.service';
import {
  DEFAULT_MASTER_DATA,
  DepartmentMaster,
  DesignationMaster,
  GradeMaster,
  CostCentreMaster,
  MasterDataConfig,
} from '../policies/policy-rules';
import { findGradeForEmployee, syncDerivedMasterData } from './master-data.helpers';

const norm = (v?: string | null) => String(v ?? '').trim().toLowerCase();
const newId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

function cleanStatus(value: any): 'ACTIVE' | 'INACTIVE' {
  return value === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
}

function optionalNumber(value: any, label: string, opts: { min?: number } = {}): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  if (!isFinite(n)) throw new Error(`${label} must be a number`);
  if (opts.min !== undefined && n < opts.min) throw new Error(`${label} cannot be less than ${opts.min}`);
  return n;
}

function assertUnique<T extends { id: string }>(
  list: T[],
  id: string | undefined,
  checks: { label: string; value: string; get: (item: T) => string | undefined }[]
) {
  for (const check of checks) {
    const clash = list.find((item) => item.id !== id && norm(check.get(item)) === norm(check.value));
    if (clash) throw new Error(`${check.label} "${check.value}" already exists`);
  }
}

export class MasterDataService {
  // ─── Load / save ─────────────────────────────────────────────────────────

  private static async load(tenantId: string): Promise<MasterDataConfig> {
    const rules = await PolicyService.getActiveRules(tenantId);
    const md = rules.masterData || DEFAULT_MASTER_DATA;
    return {
      departments: [...(md.departments || [])],
      designations: [...(md.designations || [])],
      grades: [...(md.grades || [])],
      costCentres: [...(md.costCentres || [])],
    };
  }

  private static async save(tenantId: string, userId: string, md: MasterDataConfig) {
    const heads = md.departments.map((d) => d.headEmployeeId).filter(Boolean) as string[];
    const employeeNames: Record<string, string> = {};
    if (heads.length) {
      const rows = await prisma.employee.findMany({
        where: { tenantId, id: { in: heads } },
        select: { id: true, firstName: true, lastName: true },
      });
      rows.forEach((e) => {
        employeeNames[e.id] = `${e.firstName} ${e.lastName}`.trim();
      });
    }
    const synced = syncDerivedMasterData(md, employeeNames);
    await PolicyService.updateActiveRules(tenantId, userId, { masterData: synced });
  }

  // ─── Read ────────────────────────────────────────────────────────────────

  static async getMasterData(tenantId: string) {
    const masterData = await this.load(tenantId);

    const employees = await prisma.employee.findMany({
      where: { tenantId },
      select: {
        id: true,
        employeeId: true,
        firstName: true,
        lastName: true,
        department: true,
        designation: true,
        status: true,
      },
    });

    const deptCounts: Record<string, number> = {};
    const desigCounts: Record<string, number> = {};
    const gradeCounts: Record<string, number> = {};

    for (const emp of employees) {
      if (emp.department) {
        const k = norm(emp.department);
        deptCounts[k] = (deptCounts[k] || 0) + 1;
      }
      if (emp.designation) {
        const k = norm(emp.designation);
        desigCounts[k] = (desigCounts[k] || 0) + 1;
      }
      const grade = findGradeForEmployee(masterData, emp.designation, emp.department);
      if (grade) gradeCounts[grade.id] = (gradeCounts[grade.id] || 0) + 1;
    }

    const departments = masterData.departments.map((d) => ({
      ...d,
      employeeCount: (deptCounts[norm(d.name)] || 0) + (norm(d.code) !== norm(d.name) ? deptCounts[norm(d.code)] || 0 : 0),
    }));
    const designations = masterData.designations.map((des) => ({
      ...des,
      employeeCount:
        (desigCounts[norm(des.title)] || 0) + (norm(des.code) !== norm(des.title) ? desigCounts[norm(des.code)] || 0 : 0),
    }));
    const grades = masterData.grades.map((g) => ({ ...g, employeeCount: gradeCounts[g.id] || 0 }));

    const employeeOptions = employees.map((e) => ({
      id: e.id,
      employeeId: e.employeeId,
      name: `${e.firstName} ${e.lastName}`.trim(),
      department: e.department,
      designation: e.designation,
    }));

    return {
      departments,
      designations,
      grades,
      costCentres: masterData.costCentres,
      totalEmployees: employees.length,
      employeeOptions,
    };
  }

  // ─── Departments ─────────────────────────────────────────────────────────

  static async upsertDepartment(tenantId: string, userId: string, data: Partial<DepartmentMaster>) {
    const name = data.name?.trim();
    const code = data.code?.trim().toUpperCase();
    if (!name || !code) throw new Error('Department name and code are required');

    const md = await this.load(tenantId);
    assertUnique(md.departments, data.id, [
      { label: 'Department code', value: code, get: (d) => d.code },
      { label: 'Department name', value: name, get: (d) => d.name },
    ]);

    // Accept a cost-centre id, or a legacy cost-centre code stored by older versions
    let costCenterId = data.costCenterId || undefined;
    if (costCenterId) {
      const cc = md.costCentres.find((c) => c.id === costCenterId || norm(c.code) === norm(costCenterId));
      if (!cc) throw new Error('Selected cost centre does not exist');
      costCenterId = cc.id;
    }
    // Accept an employee record id, or a legacy employee code
    let headEmployeeId = data.headEmployeeId || undefined;
    if (headEmployeeId) {
      const isObjectId = /^[0-9a-fA-F]{24}$/.test(headEmployeeId);
      const head = await prisma.employee.findFirst({
        where: { tenantId, ...(isObjectId ? { id: headEmployeeId } : { employeeId: headEmployeeId }) },
        select: { id: true },
      });
      if (!head) throw new Error('Selected department head was not found');
      headEmployeeId = head.id;
    }

    const idx = data.id ? md.departments.findIndex((d) => d.id === data.id) : -1;
    const previous = idx >= 0 ? md.departments[idx] : undefined;

    const item: DepartmentMaster = {
      id: data.id || newId('dept'),
      code,
      name,
      description: data.description?.trim() || undefined,
      headEmployeeId,
      headEmployeeName: undefined,
      costCenterId,
      status: cleanStatus(data.status),
      createdAt: previous?.createdAt || new Date().toISOString(),
    };

    if (idx >= 0) md.departments[idx] = item;
    else md.departments.push(item);

    // Renaming a department keeps existing employees attached to it
    if (previous && norm(previous.name) !== norm(name)) {
      await prisma.employee.updateMany({
        where: { tenantId, department: previous.name },
        data: { department: name },
      });
    }

    await this.save(tenantId, userId, md);
    return this.getMasterData(tenantId);
  }

  static async deleteDepartment(tenantId: string, userId: string, id: string) {
    const md = await this.load(tenantId);
    md.departments = md.departments.filter((d) => d.id !== id);
    await this.save(tenantId, userId, md);
    return this.getMasterData(tenantId);
  }

  // ─── Designations ────────────────────────────────────────────────────────

  static async upsertDesignation(tenantId: string, userId: string, data: Partial<DesignationMaster>) {
    const title = data.title?.trim();
    const code = data.code?.trim().toUpperCase();
    if (!title || !code) throw new Error('Designation title and code are required');

    const md = await this.load(tenantId);
    assertUnique(md.designations, data.id, [{ label: 'Designation code', value: code, get: (d) => d.code }]);

    const sameTitle = md.designations.find(
      (d) => d.id !== data.id && norm(d.title) === norm(title) && (d.departmentId || '') === (data.departmentId || '')
    );
    if (sameTitle) throw new Error(`Designation "${title}" already exists in this department`);

    if (data.departmentId && !md.departments.some((d) => d.id === data.departmentId)) {
      throw new Error('Selected department does not exist');
    }
    if (data.gradeId && !md.grades.some((g) => g.id === data.gradeId)) {
      throw new Error('Selected grade does not exist');
    }
    const approvalLevel = ['L1', 'L2', 'L3', 'NONE'].includes(String(data.approvalLevel))
      ? (data.approvalLevel as DesignationMaster['approvalLevel'])
      : 'NONE';

    const idx = data.id ? md.designations.findIndex((d) => d.id === data.id) : -1;
    const previous = idx >= 0 ? md.designations[idx] : undefined;

    const item: DesignationMaster = {
      id: data.id || newId('desig'),
      code,
      title,
      departmentId: data.departmentId || undefined,
      departmentName: undefined,
      gradeId: data.gradeId || undefined,
      gradeCode: undefined,
      approvalLevel,
      status: cleanStatus(data.status),
      createdAt: previous?.createdAt || new Date().toISOString(),
    };

    if (idx >= 0) md.designations[idx] = item;
    else md.designations.push(item);

    if (previous && norm(previous.title) !== norm(title)) {
      await prisma.employee.updateMany({
        where: { tenantId, designation: previous.title },
        data: { designation: title },
      });
    }

    await this.save(tenantId, userId, md);
    return this.getMasterData(tenantId);
  }

  static async deleteDesignation(tenantId: string, userId: string, id: string) {
    const md = await this.load(tenantId);
    md.designations = md.designations.filter((d) => d.id !== id);
    await this.save(tenantId, userId, md);
    return this.getMasterData(tenantId);
  }

  // ─── Grades ──────────────────────────────────────────────────────────────

  static async upsertGrade(tenantId: string, userId: string, data: Partial<GradeMaster>) {
    const name = data.name?.trim();
    const code = data.code?.trim().toUpperCase();
    if (!name || !code) throw new Error('Grade name and code are required');

    const md = await this.load(tenantId);
    assertUnique(md.grades, data.id, [{ label: 'Grade code', value: code, get: (g) => g.code }]);

    const minSalary = optionalNumber(data.minSalary, 'Minimum salary', { min: 0 });
    const maxSalary = optionalNumber(data.maxSalary, 'Maximum salary', { min: 0 });
    if (minSalary !== undefined && maxSalary !== undefined && minSalary > maxSalary) {
      throw new Error('Minimum salary cannot be greater than maximum salary');
    }
    const leaveQuota = optionalNumber(data.leaveQuota, 'Leave quota', { min: 0 });
    const noticePeriodDays = optionalNumber(data.noticePeriodDays, 'Notice period', { min: 0 });

    const idx = data.id ? md.grades.findIndex((g) => g.id === data.id) : -1;
    const previous = idx >= 0 ? md.grades[idx] : undefined;

    const item: GradeMaster = {
      id: data.id || newId('grd'),
      code,
      name,
      minSalary,
      maxSalary,
      leaveQuota,
      noticePeriodDays,
      status: cleanStatus(data.status),
      createdAt: previous?.createdAt || new Date().toISOString(),
    };

    if (idx >= 0) md.grades[idx] = item;
    else md.grades.push(item);

    await this.save(tenantId, userId, md);
    return this.getMasterData(tenantId);
  }

  static async deleteGrade(tenantId: string, userId: string, id: string) {
    const md = await this.load(tenantId);
    md.grades = md.grades.filter((g) => g.id !== id);
    await this.save(tenantId, userId, md);
    return this.getMasterData(tenantId);
  }

  // ─── Cost centres ────────────────────────────────────────────────────────

  static async upsertCostCentre(tenantId: string, userId: string, data: Partial<CostCentreMaster>) {
    const name = data.name?.trim();
    const code = data.code?.trim().toUpperCase();
    if (!name || !code) throw new Error('Cost Centre name and code are required');

    const md = await this.load(tenantId);
    assertUnique(md.costCentres, data.id, [{ label: 'Cost centre code', value: code, get: (c) => c.code }]);

    if (data.departmentId && !md.departments.some((d) => d.id === data.departmentId)) {
      throw new Error('Selected department does not exist');
    }
    const annualBudget = optionalNumber(data.annualBudget, 'Annual budget', { min: 0 });

    const idx = data.id ? md.costCentres.findIndex((c) => c.id === data.id) : -1;
    const previous = idx >= 0 ? md.costCentres[idx] : undefined;

    const item: CostCentreMaster = {
      id: data.id || newId('cc'),
      code,
      name,
      description: data.description?.trim() || undefined,
      departmentId: data.departmentId || undefined,
      departmentName: undefined,
      annualBudget,
      currency: data.currency || 'INR',
      status: cleanStatus(data.status),
      createdAt: previous?.createdAt || new Date().toISOString(),
    };

    if (idx >= 0) md.costCentres[idx] = item;
    else md.costCentres.push(item);

    await this.save(tenantId, userId, md);
    return this.getMasterData(tenantId);
  }

  static async deleteCostCentre(tenantId: string, userId: string, id: string) {
    const md = await this.load(tenantId);
    md.costCentres = md.costCentres.filter((c) => c.id !== id);
    await this.save(tenantId, userId, md);
    return this.getMasterData(tenantId);
  }
}
