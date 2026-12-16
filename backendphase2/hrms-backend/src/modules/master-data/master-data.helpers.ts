import {
  CostCentreMaster,
  DEFAULT_MASTER_DATA,
  DepartmentMaster,
  DesignationMaster,
  GradeMaster,
  MasterDataConfig,
} from '../policies/policy-rules';

const norm = (v?: string | null) => String(v || '').trim().toLowerCase();

export function activeDepartments(md?: MasterDataConfig | null): DepartmentMaster[] {
  return (md?.departments || DEFAULT_MASTER_DATA.departments).filter((d) => d.status !== 'INACTIVE');
}

export function findDesignation(
  md: MasterDataConfig | undefined | null,
  designation?: string | null,
  department?: string | null
): DesignationMaster | null {
  const target = norm(designation);
  if (!target) return null;
  const list = md?.designations || [];
  const matches = list.filter((d) => norm(d.title) === target || norm(d.code) === target);
  if (matches.length <= 1) return matches[0] || null;
  const dept = norm(department);
  return matches.find((d) => norm(d.departmentName) === dept) || matches[0];
}

/** Resolve the grade band for an employee via designation → grade. */
export function findGradeForEmployee(
  md: MasterDataConfig | undefined | null,
  designation?: string | null,
  department?: string | null
): GradeMaster | null {
  const desig = findDesignation(md, designation, department);
  if (!desig) return null;
  const grades = md?.grades || [];
  return (
    grades.find((g) => g.id === desig.gradeId) ||
    grades.find((g) => desig.gradeCode && norm(g.code) === norm(desig.gradeCode)) ||
    null
  );
}

export function gradeMidpoint(grade?: GradeMaster | null): number | null {
  if (!grade) return null;
  const min = Number(grade.minSalary);
  const max = Number(grade.maxSalary);
  if (isFinite(min) && isFinite(max) && max > 0) return Math.round((min + max) / 2);
  if (isFinite(max) && max > 0) return max;
  if (isFinite(min) && min > 0) return min;
  return null;
}

/**
 * Refresh denormalised names (designation.departmentName, designation.gradeCode,
 * costCentre.departmentName, department.headEmployeeName) from their referenced rows.
 */
export function syncDerivedMasterData(
  md: MasterDataConfig,
  employeeNames: Record<string, string> = {}
): MasterDataConfig {
  const deptById = new Map(md.departments.map((d) => [d.id, d]));
  const gradeById = new Map(md.grades.map((g) => [g.id, g]));

  const departments: DepartmentMaster[] = md.departments.map((d) => ({
    ...d,
    headEmployeeName: d.headEmployeeId ? employeeNames[d.headEmployeeId] || d.headEmployeeName : undefined,
  }));

  const designations: DesignationMaster[] = md.designations.map((des) => {
    const dept = des.departmentId ? deptById.get(des.departmentId) : undefined;
    const grade = des.gradeId ? gradeById.get(des.gradeId) : undefined;
    return {
      ...des,
      departmentName: dept ? dept.name : des.departmentName,
      gradeCode: grade ? grade.code : des.gradeCode,
    };
  });

  const costCentres: CostCentreMaster[] = md.costCentres.map((cc) => {
    const dept = cc.departmentId ? deptById.get(cc.departmentId) : undefined;
    return { ...cc, departmentName: dept ? dept.name : cc.departmentName };
  });

  return { ...md, departments, designations, costCentres };
}
