/** People/HRMS permission catalog — same tabs/actions as /hrms/users. */

export type HrmsPeopleRole = 'ADMIN' | 'HR' | 'MANAGER' | 'EMPLOYEE';

export type PeopleTabKey =
  | 'dashboard'
  | 'employees'
  | 'onboarding'
  | 'tasks'
  | 'attendance'
  | 'leave'
  | 'timeOff'
  | 'assets'
  | 'performance'
  | 'approvals'
  | 'documents'
  | 'reports'
  | 'settings'
  | 'locations'
  | 'fieldVisits'
  | 'userManagement'
  | 'orgStructure'
  | 'platformConsole';

export type PeopleActionKey =
  | 'employees_create'
  | 'employees_delete'
  | 'employees_edit'
  | 'tasks_create'
  | 'tasks_delete'
  | 'tasks_approve'
  | 'tasks_submit'
  | 'leaves_apply'
  | 'leaves_approve'
  | 'holidays_manage'
  | 'attendance_punch_self'
  | 'attendance_punch_hr'
  | 'attendance_punch_remote_self'
  | 'attendance_approve_late'
  | 'assets_manage'
  | 'documents_manage'
  | 'performance_manage'
  | 'reports_view'
  | 'settings_edit'
  | 'users_manage'
  | 'locations_manage'
  | 'field_visits_manage'
  | 'org_manage'
  | 'platform_manage_tenants';

export type PeoplePermissions = {
  tabs: Record<PeopleTabKey, boolean>;
  actions: Record<PeopleActionKey, boolean>;
};

export const PEOPLE_TAB_KEYS: PeopleTabKey[] = [
  'dashboard',
  'employees',
  'onboarding',
  'tasks',
  'attendance',
  'leave',
  'timeOff',
  'assets',
  'performance',
  'approvals',
  'documents',
  'reports',
  'settings',
  'locations',
  'fieldVisits',
  'userManagement',
  'orgStructure',
];

export const PEOPLE_ACTION_KEYS: PeopleActionKey[] = [
  'employees_create',
  'employees_delete',
  'employees_edit',
  'tasks_create',
  'tasks_delete',
  'tasks_approve',
  'tasks_submit',
  'leaves_apply',
  'leaves_approve',
  'holidays_manage',
  'attendance_punch_self',
  'attendance_punch_hr',
  'attendance_punch_remote_self',
  'attendance_approve_late',
  'assets_manage',
  'documents_manage',
  'performance_manage',
  'reports_view',
  'settings_edit',
  'users_manage',
  'locations_manage',
  'field_visits_manage',
  'org_manage',
];

function allFalse<T extends string>(keys: readonly T[]): Record<T, boolean> {
  return Object.fromEntries(keys.map((key) => [key, false])) as Record<T, boolean>;
}

function allTrue<T extends string>(keys: readonly T[]): Record<T, boolean> {
  return Object.fromEntries(keys.map((key) => [key, true])) as Record<T, boolean>;
}

function buildPermissions(
  tabOverrides: Partial<Record<PeopleTabKey, boolean>>,
  actionOverrides: Partial<Record<PeopleActionKey, boolean>>,
): PeoplePermissions {
  return {
    tabs: { ...allFalse([...PEOPLE_TAB_KEYS, 'platformConsole'] as PeopleTabKey[]), ...tabOverrides, platformConsole: false },
    actions: {
      ...allFalse([...PEOPLE_ACTION_KEYS, 'platform_manage_tenants'] as PeopleActionKey[]),
      ...actionOverrides,
      platform_manage_tenants: false,
    },
  };
}

export const TENANT_ADMIN_PEOPLE_PERMISSIONS: PeoplePermissions = buildPermissions(
  Object.fromEntries(PEOPLE_TAB_KEYS.map((key) => [key, true])) as Partial<Record<PeopleTabKey, boolean>>,
  Object.fromEntries(PEOPLE_ACTION_KEYS.map((key) => [key, true])) as Partial<Record<PeopleActionKey, boolean>>,
);

export function defaultPeoplePermissionsForRole(role: string): PeoplePermissions {
  const normalized = String(role || 'EMPLOYEE').trim().toUpperCase();
  if (normalized === 'ADMIN') {
    return {
      tabs: { ...TENANT_ADMIN_PEOPLE_PERMISSIONS.tabs },
      actions: { ...TENANT_ADMIN_PEOPLE_PERMISSIONS.actions },
    };
  }
  if (normalized === 'HR') {
    return buildPermissions(
      {
        dashboard: true,
        employees: true,
        onboarding: true,
        tasks: true,
        attendance: true,
        leave: true,
        timeOff: true,
        assets: true,
        performance: true,
        approvals: true,
        documents: true,
        reports: true,
        settings: true,
        locations: true,
        fieldVisits: true,
        orgStructure: true,
      },
      {
        employees_create: true,
        employees_delete: true,
        employees_edit: true,
        tasks_create: true,
        tasks_delete: true,
        tasks_approve: true,
        leaves_apply: true,
        leaves_approve: true,
        holidays_manage: true,
        attendance_punch_self: true,
        attendance_punch_hr: true,
        attendance_punch_remote_self: true,
        attendance_approve_late: true,
        assets_manage: true,
        documents_manage: true,
        performance_manage: true,
        reports_view: true,
        settings_edit: true,
        locations_manage: true,
        field_visits_manage: true,
        org_manage: true,
      },
    );
  }
  if (normalized === 'MANAGER') {
    return buildPermissions(
      {
        dashboard: true,
        employees: true,
        tasks: true,
        attendance: true,
        leave: true,
        approvals: true,
        documents: true,
        fieldVisits: true,
        locations: true,
        orgStructure: true,
      },
      {
        tasks_create: true,
        tasks_delete: true,
        tasks_approve: true,
        leaves_apply: true,
        leaves_approve: true,
        attendance_punch_self: true,
        attendance_punch_hr: true,
        attendance_approve_late: true,
        field_visits_manage: true,
        org_manage: true,
      },
    );
  }
  return buildPermissions(
    {
      dashboard: true,
      tasks: true,
      attendance: true,
      leave: true,
      documents: true,
      fieldVisits: true,
    },
    {
      tasks_submit: true,
      leaves_apply: true,
      attendance_punch_self: true,
    },
  );
}

export function normalizePeoplePermissions(role: string, raw?: Partial<PeoplePermissions> | null): PeoplePermissions {
  const base = defaultPeoplePermissionsForRole(role);
  if (String(role || '').toUpperCase() === 'ADMIN') return defaultPeoplePermissionsForRole('ADMIN');
  return {
    tabs: { ...base.tabs, ...(raw?.tabs || {}), platformConsole: false },
    actions: { ...base.actions, ...(raw?.actions || {}), platform_manage_tenants: false },
  };
}

export const PEOPLE_PERMISSION_MODULES: { tab: PeopleTabKey; label: string; actions: PeopleActionKey[] }[] = [
  { tab: 'dashboard', label: 'Dashboard', actions: [] },
  { tab: 'employees', label: 'Employees', actions: ['employees_create', 'employees_edit', 'employees_delete'] },
  { tab: 'onboarding', label: 'Onboarding', actions: [] },
  { tab: 'tasks', label: 'Tasks', actions: ['tasks_create', 'tasks_delete', 'tasks_submit'] },
  { tab: 'attendance', label: 'Attendance', actions: ['attendance_punch_self', 'attendance_punch_hr', 'attendance_punch_remote_self'] },
  { tab: 'leave', label: 'Leave', actions: ['leaves_apply', 'leaves_approve'] },
  { tab: 'timeOff', label: 'Holidays', actions: ['holidays_manage'] },
  { tab: 'assets', label: 'Assets', actions: ['assets_manage'] },
  { tab: 'performance', label: 'Performance', actions: ['performance_manage'] },
  { tab: 'approvals', label: 'Approvals', actions: ['tasks_approve', 'leaves_approve', 'attendance_approve_late'] },
  { tab: 'documents', label: 'Documents', actions: ['documents_manage'] },
  { tab: 'reports', label: 'Reports', actions: ['reports_view'] },
  { tab: 'settings', label: 'Settings', actions: ['settings_edit'] },
  { tab: 'locations', label: 'Locations', actions: ['locations_manage'] },
  { tab: 'fieldVisits', label: 'Tracking', actions: ['field_visits_manage'] },
  { tab: 'userManagement', label: 'User Management', actions: ['users_manage'] },
  { tab: 'orgStructure', label: 'Org Structure', actions: ['org_manage'] },
];

export const PEOPLE_ACTION_LABELS: Record<PeopleActionKey, string> = {
  employees_create: 'Create employees',
  employees_delete: 'Delete employees',
  employees_edit: 'Edit employees',
  tasks_create: 'Create tasks',
  tasks_delete: 'Delete tasks',
  tasks_approve: 'Approve tasks',
  tasks_submit: 'Submit tasks for approval',
  leaves_apply: 'Apply for leave',
  leaves_approve: 'Approve leave',
  holidays_manage: 'Manage holidays',
  attendance_punch_self: 'Self attendance punch',
  attendance_punch_hr: 'HR attendance punch',
  attendance_punch_remote_self: 'Remote attendance punch (self)',
  attendance_approve_late: 'Approve late marks',
  assets_manage: 'Manage assets',
  documents_manage: 'Manage documents',
  performance_manage: 'Manage performance',
  reports_view: 'View reports',
  settings_edit: 'Edit settings',
  users_manage: 'Manage users',
  locations_manage: 'Manage locations (attendance & visits)',
  field_visits_manage: 'Manage tracking roster & live map',
  org_manage: 'Manage org structure',
  platform_manage_tenants: 'Create and manage client tenants',
};

export const HRMS_ROLE_OPTIONS: Array<{ value: HrmsPeopleRole; label: string; hint: string }> = [
  { value: 'ADMIN', label: 'People Admin', hint: 'Full People/HRMS access' },
  { value: 'HR', label: 'HR', hint: 'HR operations template — customize below' },
  { value: 'MANAGER', label: 'Manager', hint: 'Team lead template — customize below' },
  { value: 'EMPLOYEE', label: 'Employee', hint: 'Self-service template — customize below' },
];

export function isSuperAdminRoleName(name?: string | null) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ') === 'super admin';
}

export function peopleAccessFromRole(role?: {
  roleName?: string | null;
  peopleAccess?: {
    enabled?: boolean;
    hrmsRole?: HrmsPeopleRole | null;
    permissions?: Partial<PeoplePermissions> | null;
  } | null;
} | null) {
  if (isSuperAdminRoleName(role?.roleName)) {
    return {
      enabled: true,
      hrmsRole: 'ADMIN' as const,
      permissions: defaultPeoplePermissionsForRole('ADMIN'),
      fromRole: true,
    };
  }
  if (role?.peopleAccess?.enabled) {
    const hrmsRole = role.peopleAccess.hrmsRole || 'EMPLOYEE';
    return {
      enabled: true,
      hrmsRole,
      permissions: normalizePeoplePermissions(hrmsRole, role.peopleAccess.permissions),
      fromRole: true,
    };
  }
  return { enabled: false, hrmsRole: null, permissions: null, fromRole: true };
}
