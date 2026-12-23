/**
 * People/HRMS permission catalog — same tabs/actions as /hrms/users.
 */

export const TAB_KEYS = [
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
  'platformConsole',
];

export const ACTION_KEYS = [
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
  'platform_manage_tenants',
];

function allFalse(keys) {
  return Object.fromEntries(keys.map((key) => [key, false]));
}

function allTrue(keys) {
  return Object.fromEntries(keys.map((key) => [key, true]));
}

function buildPermissions(tabOverrides, actionOverrides) {
  return {
    tabs: { ...allFalse(TAB_KEYS), ...tabOverrides },
    actions: { ...allFalse(ACTION_KEYS), ...actionOverrides },
  };
}

export const TENANT_ADMIN_PERMISSIONS = {
  tabs: { ...allTrue(TAB_KEYS), platformConsole: false },
  actions: { ...allTrue(ACTION_KEYS), platform_manage_tenants: false },
};

export function defaultPermissionsForRole(role) {
  const normalized = String(role || 'EMPLOYEE').trim().toUpperCase();
  if (normalized === 'ADMIN' || normalized === 'PLATFORM_OWNER') {
    return {
      tabs: { ...TENANT_ADMIN_PERMISSIONS.tabs },
      actions: { ...TENANT_ADMIN_PERMISSIONS.actions },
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

export function normalizePeoplePermissions(role, raw) {
  const base = defaultPermissionsForRole(role);
  const tabs = { ...base.tabs };
  const actions = { ...base.actions };
  if (raw && typeof raw === 'object') {
    if (raw.tabs && typeof raw.tabs === 'object') {
      for (const key of TAB_KEYS) {
        if (typeof raw.tabs[key] === 'boolean') tabs[key] = raw.tabs[key];
      }
    }
    if (raw.actions && typeof raw.actions === 'object') {
      for (const key of ACTION_KEYS) {
        if (typeof raw.actions[key] === 'boolean') actions[key] = raw.actions[key];
      }
    }
  }
  // Tenant members never get platform HQ tools from Team grants.
  tabs.platformConsole = false;
  actions.platform_manage_tenants = false;
  if (String(role || '').toUpperCase() === 'ADMIN') {
    return {
      tabs: { ...TENANT_ADMIN_PERMISSIONS.tabs },
      actions: { ...TENANT_ADMIN_PERMISSIONS.actions },
    };
  }
  return { tabs, actions };
}
