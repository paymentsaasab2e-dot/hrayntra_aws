// People/HRMS API base — always Phase 2 `/api/hrms` (or prod same-origin proxy).
const AUTH_STORAGE_KEY = 'hrms_auth_session';
/** Dedicated key — never reuse Phase 2's `token` (same-origin embeds would clash). */
export const HRMS_TOKEN_KEY = 'hrms_token';
export const AUTH_EXPIRED_EVENT = 'hrms:auth-expired';

export function resolveHrmsApiBase(): string {
  const env = (process.env.NEXT_PUBLIC_API_BASE_URL || '').trim().replace(/\/$/, '');
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    const port = window.location.port;
    const path = window.location.pathname || '';
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local');
    const onPhase2Embed =
      path.startsWith('/hrms-app') || port === '3001' || host.startsWith('employers.');

    // Embedded in Phase 2 (or employers host): same-origin /api/hrms.
    if (onPhase2Embed) {
      return `${window.location.origin}/api/hrms`;
    }

    if (!isLocal && (host.endsWith('.hryantra.com') || host.endsWith('.poyeso.com'))) {
      return `${window.location.origin}/api/hrms`;
    }

    if (env) return env;
  }
  // SSR / unknown — Phase 2 People API mount.
  return env || 'http://127.0.0.1:5001/api/hrms';
}

function clearClientAuth() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(HRMS_TOKEN_KEY);
  localStorage.removeItem(AUTH_STORAGE_KEY);
  window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
}

function readHrmsToken(): string | null {
  if (typeof window === 'undefined') return null;
  // Never fall back to Phase 2 `token` — wrong JWT → 401 / empty HRMS tabs on embed.
  return localStorage.getItem(HRMS_TOKEN_KEY);
}

async function apiFetch(endpoint: string, options: RequestInit & { timeoutMs?: number } = {}, retried = false) {
  const token = readHrmsToken();
  const { timeoutMs: customTimeout, ...fetchOptions } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(fetchOptions.headers as Record<string, string> | undefined),
  };

  const controller = new AbortController();
  const timeoutMs = customTimeout || 25_000;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let response: Response;
  try {
    const apiBase = resolveHrmsApiBase();
    response = await fetch(`${apiBase}${endpoint}`, {
      ...fetchOptions,
      headers,
      signal: fetchOptions.signal || controller.signal,
    });
  } catch (err: any) {
    // Do NOT retry timeouts — retrying slow DB queries piles onto a struggling Mongo pool.
    if (timedOut || err?.name === 'AbortError') {
      throw new Error(
        `HRMS backend request timed out (${Math.round(timeoutMs / 1000)}s) on ${endpoint}. Please retry.`
      );
    }
    // Brief retry covers genuine backend restarts / brief connection drops.
    if (!retried) {
      clearTimeout(timer);
      await new Promise((r) => setTimeout(r, 600));
      return apiFetch(endpoint, options, true);
    }
    throw new Error(`Unable to reach HRMS backend at ${resolveHrmsApiBase()}.`);
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => ({}));

  if (
    response.status === 401 &&
    typeof window !== 'undefined' &&
    endpoint !== '/auth/login'
  ) {
    // Seed/restart invalidates JWTs — force a real logout so pages stop firing authed calls.
    clearClientAuth();
  }

  if (!response.ok) {
    const err: Error & { missing?: string[] } = new Error(data.message || 'Something went wrong');
    if (Array.isArray(data.missing)) err.missing = data.missing;
    throw err;
  }

  return data;
}

export const api = {
  // ── Auth ──
  auth: {
    login: (email: string, password: string) =>
      apiFetch('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
    me: () => apiFetch('/auth/profile'),
  },

  users: {
    getAll: () => apiFetch('/users'),
    create: (data: any) => apiFetch('/users', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => apiFetch(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => apiFetch(`/users/${id}`, { method: 'DELETE' }),
  },

  // ── Employees ──
  employees: {
    getAll: () => apiFetch('/employees'),
    getById: (id: string) => apiFetch(`/employees/${id}`),
    create: (data: any) => apiFetch('/employees', { method: 'POST', body: JSON.stringify(data) }),
    bulkCreate: (employees: any[]) =>
      apiFetch('/employees/bulk', { method: 'POST', body: JSON.stringify({ employees }), timeoutMs: 120_000 }),
    getSyncSources: () => apiFetch('/employees/sync-sources', { timeoutMs: 45_000 }),
    syncFromPhase1: (data?: { sourceKeys?: string[]; backfillPayrollProfiles?: boolean; updateExisting?: boolean }) =>
      apiFetch('/employees/sync-from-phase1', { method: 'POST', body: JSON.stringify(data || {}), timeoutMs: 90_000 }),
    update: (id: string, data: any) => apiFetch(`/employees/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => apiFetch(`/employees/${id}`, { method: 'DELETE' }),

    // Change Requests
    getChangeRequests: (params?: { employeeId?: string; status?: string }) => {
      const q = new URLSearchParams()
      if (params?.status) q.set('status', params.status)
      const qs = q.toString()
      if (params?.employeeId) {
        return apiFetch(`/employees/${params.employeeId}/change-requests${qs ? `?${qs}` : ''}`)
      }
      return apiFetch(`/employees/change-requests${qs ? `?${qs}` : ''}`)
    },
    getChangeRequestById: (requestId: string) => apiFetch(`/employees/change-requests/${requestId}`),
    submitChangeRequest: (employeeId: string, data: any) =>
      apiFetch(`/employees/${employeeId}/change-requests`, { method: 'POST', body: JSON.stringify(data) }),
    updateChangeRequestStatus: (requestId: string, data: { status: 'APPROVED' | 'REJECTED'; reviewRemark?: string }) =>
      apiFetch(`/employees/change-requests/${requestId}/status`, { method: 'PATCH', body: JSON.stringify(data) }),

    // Employment History with Effective Dates
    getHistory: (employeeId: string) => apiFetch(`/employees/${employeeId}/history`),
    addHistoryMilestone: (employeeId: string, data: any) =>
      apiFetch(`/employees/${employeeId}/history`, { method: 'POST', body: JSON.stringify(data) }),
    updateHistoryMilestone: (employeeId: string, historyId: string, data: any) =>
      apiFetch(`/employees/${employeeId}/history/${historyId}`, { method: 'PUT', body: JSON.stringify(data) }),
    deleteHistoryMilestone: (employeeId: string, historyId: string) =>
      apiFetch(`/employees/${employeeId}/history/${historyId}`, { method: 'DELETE' }),

    // Family Dependents, Emergency Contacts & Statutory Nominees (PF/Gratuity/Insurance)
    beneficiaries: {
      getSnapshot: (employeeId: string) => apiFetch(`/employees/${employeeId}/beneficiaries`),
      listEmergencyContacts: (employeeId: string) => apiFetch(`/employees/${employeeId}/beneficiaries/emergency-contacts`),
      addEmergencyContact: (employeeId: string, data: any) =>
        apiFetch(`/employees/${employeeId}/beneficiaries/emergency-contacts`, { method: 'POST', body: JSON.stringify(data) }),
      updateEmergencyContact: (employeeId: string, contactId: string, data: any) =>
        apiFetch(`/employees/${employeeId}/beneficiaries/emergency-contacts/${contactId}`, { method: 'PUT', body: JSON.stringify(data) }),
      deleteEmergencyContact: (employeeId: string, contactId: string) =>
        apiFetch(`/employees/${employeeId}/beneficiaries/emergency-contacts/${contactId}`, { method: 'DELETE' }),

      listDependents: (employeeId: string) => apiFetch(`/employees/${employeeId}/beneficiaries/dependents`),
      addDependent: (employeeId: string, data: any) =>
        apiFetch(`/employees/${employeeId}/beneficiaries/dependents`, { method: 'POST', body: JSON.stringify(data) }),
      updateDependent: (employeeId: string, dependentId: string, data: any) =>
        apiFetch(`/employees/${employeeId}/beneficiaries/dependents/${dependentId}`, { method: 'PUT', body: JSON.stringify(data) }),
      deleteDependent: (employeeId: string, dependentId: string) =>
        apiFetch(`/employees/${employeeId}/beneficiaries/dependents/${dependentId}`, { method: 'DELETE' }),

      listNominees: (employeeId: string, scheme?: string) =>
        apiFetch(`/employees/${employeeId}/beneficiaries/nominees${scheme ? `?scheme=${scheme}` : ''}`),
      addNominee: (employeeId: string, data: any) =>
        apiFetch(`/employees/${employeeId}/beneficiaries/nominees`, { method: 'POST', body: JSON.stringify(data) }),
      updateNominee: (employeeId: string, nomineeId: string, data: any) =>
        apiFetch(`/employees/${employeeId}/beneficiaries/nominees/${nomineeId}`, { method: 'PUT', body: JSON.stringify(data) }),
      deleteNominee: (employeeId: string, nomineeId: string) =>
        apiFetch(`/employees/${employeeId}/beneficiaries/nominees/${nomineeId}`, { method: 'DELETE' }),
    },

    // Org Chart & Reporting Tree
    getOrgChartTree: (params?: { rootEmployeeId?: string }) => {
      const q = new URLSearchParams()
      if (params?.rootEmployeeId) q.set('rootEmployeeId', params.rootEmployeeId)
      const qs = q.toString()
      return apiFetch(`/employees/org-chart/tree${qs ? `?${qs}` : ''}`)
    },

    // Birthdays, Anniversaries & Celebrations Directory
    getCelebrations: (params?: { month?: number; timeframe?: 'all' | 'today' | 'week' | 'month'; type?: string }) => {
      const q = new URLSearchParams()
      if (params?.month !== undefined) q.set('month', String(params.month))
      if (params?.timeframe) q.set('timeframe', params.timeframe)
      if (params?.type) q.set('type', params.type)
      const qs = q.toString()
      return apiFetch(`/employees/celebrations${qs ? `?${qs}` : ''}`)
    },
    sendCelebrationWish: (data: { targetEmployeeId: string; type: string; message: string; greetingType?: string }) =>
      apiFetch('/employees/celebrations/send-wishes', { method: 'POST', body: JSON.stringify(data) }),
    getCelebrationWishes: (employeeId?: string) =>
      apiFetch(`/employees/celebrations/wishes${employeeId ? `?employeeId=${employeeId}` : ''}`),
  },

  locations: {
    getAll: (activeOnly?: boolean) =>
      apiFetch(`/locations${activeOnly ? '?activeOnly=true' : ''}`),
    getById: (id: string) => apiFetch(`/locations/${id}`),
    create: (data: any) => apiFetch('/locations', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => apiFetch(`/locations/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => apiFetch(`/locations/${id}`, { method: 'DELETE' }),
  },

  fieldVisits: {
    listLocations: (activeOnly?: boolean) =>
      apiFetch(`/field-visits/locations${activeOnly ? '?activeOnly=true' : ''}`),
    listRoster: (date: string, employeeId?: string) => {
      const q = new URLSearchParams({ date })
      if (employeeId) q.set('employeeId', employeeId)
      return apiFetch(`/field-visits/roster?${q}`)
    },
    assignRoster: (data: { dateKey: string; employeeId: string; locationIds: string[]; plannedTimes?: string[] }) =>
      apiFetch('/field-visits/roster', { method: 'POST', body: JSON.stringify(data) }),
    removeAssignment: (id: string) => apiFetch(`/field-visits/roster/${id}`, { method: 'DELETE' }),
    verifyVisit: (id: string, lat: number, lng: number, hrOverride?: boolean) =>
      apiFetch(`/field-visits/roster/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ lat, lng, hrOverride }),
      }),
    markMissed: (id: string) => apiFetch(`/field-visits/roster/${id}/missed`, { method: 'POST' }),
    getMineToday: () => apiFetch('/field-visits/mine/today'),
    recordPing: (lat: number, lng: number) =>
      apiFetch('/field-visits/ping', { method: 'POST', body: JSON.stringify({ lat, lng }) }),
    getLive: (date?: string) =>
      apiFetch(`/field-visits/live${date ? `?date=${date}` : ''}`),
  },

  orgUnits: {
    getTree: () => apiFetch('/org-units'),
    getById: (id: string) => apiFetch(`/org-units/${id}`),
    create: (data: { parentId: string; name: string; isLeaf: boolean }) =>
      apiFetch('/org-units', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: { name?: string }) =>
      apiFetch(`/org-units/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => apiFetch(`/org-units/${id}`, { method: 'DELETE' }),
    approve: (id: string) => apiFetch(`/org-units/${id}/approve`, { method: 'POST' }),
    reject: (id: string) => apiFetch(`/org-units/${id}/reject`, { method: 'POST' }),
  },

  approvals: {
    getInbox: () => apiFetch('/approvals/inbox'),
    act: (id: string, action: 'approve' | 'reject', remark?: string, approvedLWD?: string) =>
      apiFetch(`/approvals/${id}/act`, { method: 'POST', body: JSON.stringify({ action, remark, approvedLWD }) }),
    delegations: {
      list: (params?: { myOnly?: boolean }) =>
        apiFetch(`/approvals/delegations${params?.myOnly ? '?myOnly=true' : ''}`),
      create: (data: {
        delegateeUserId: string
        startDate: string
        endDate: string
        scope?: 'ALL' | 'LEAVE' | 'ATTENDANCE' | 'EXIT'
        reason?: string
      }) => apiFetch('/approvals/delegations', { method: 'POST', body: JSON.stringify(data) }),
      revoke: (id: string) =>
        apiFetch(`/approvals/delegations/${id}`, { method: 'DELETE' }),
    },
  },

  policies: {
    getActive: () => apiFetch('/policies/active'),
    listMine: () => apiFetch('/policies/my'),
    updateActive: (rules: Record<string, unknown>) =>
      apiFetch('/policies/active', { method: 'PATCH', body: JSON.stringify({ rules }) }),
    list: (region?: string) =>
      apiFetch(`/policies${region && region !== 'ALL' ? `?region=${encodeURIComponent(region)}` : ''}`),
    listRegions: () => apiFetch('/policies/regions'),
    listPacks: (region?: string) =>
      apiFetch(`/policies/packs${region && region !== 'ALL' ? `?region=${encodeURIComponent(region)}` : ''}`),
    listRegulations: (region?: string) =>
      apiFetch(`/policies/regulations${region && region !== 'ALL' ? `?region=${encodeURIComponent(region)}` : ''}`),
    applyPack: (packKey: string, publish?: boolean) =>
      apiFetch('/policies/packs/apply', {
        method: 'POST',
        body: JSON.stringify({ packKey, publish: Boolean(publish) }),
      }),
    createIntentional: (data: {
      title: string
      region?: string
      assignmentMode?: string
      assignedEmployeeIds?: string[]
      summary?: string
      regulationIds?: string[]
      regulationCodes?: string[]
      publish?: boolean
    }) => apiFetch('/policies/intentional', { method: 'POST', body: JSON.stringify(data) }),
    duplicate: (id: string, data: { targetCountry: string; title?: string }) =>
      apiFetch(`/policies/${id}/duplicate`, { method: 'POST', body: JSON.stringify(data) }),
    assign: (id: string, data: { country?: string; assignmentMode: string; assignedEmployeeIds: string[] }) =>
      apiFetch(`/policies/${id}/assign`, { method: 'POST', body: JSON.stringify(data) }),
    remove: (id: string) => apiFetch(`/policies/${id}`, { method: 'DELETE' }),
    getById: (id: string) => apiFetch(`/policies/${id}`),
    createManual: (title: string, region?: string) =>
      apiFetch('/policies', { method: 'POST', body: JSON.stringify({ title, region }) }),
    updateRules: (id: string, rules: Record<string, unknown>) =>
      apiFetch(`/policies/${id}/rules`, { method: 'PATCH', body: JSON.stringify({ rules }) }),
    publish: (id: string) => apiFetch(`/policies/${id}/publish`, { method: 'POST' }),
    acknowledge: (versionId: string) =>
      apiFetch(`/policies/versions/${versionId}/acknowledge`, { method: 'POST' }),
    upload: async (title: string, file: File, opts?: { region?: string; regulationIds?: string[] }) => {
      const token = readHrmsToken()
      const form = new FormData()
      form.append('title', title)
      form.append('file', file)
      if (opts?.region) form.append('region', opts.region)
      if (opts?.regulationIds?.length) form.append('regulationIds', JSON.stringify(opts.regulationIds))
      const response = await fetch(`${resolveHrmsApiBase()}/policies/upload`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.message || 'Upload failed')
      return data
    },
  },

  separation: {
    getPolicy: () => apiFetch('/separation/policy'),
    getMine: () => apiFetch('/separation/mine'),
    list: () => apiFetch('/separation'),
    getById: (id: string) => apiFetch(`/separation/${id}`),
    submit: (data: { reason: string; requestedLWD: string; submit?: boolean }) =>
      apiFetch('/separation', { method: 'POST', body: JSON.stringify(data) }),
    withdraw: (id: string) => apiFetch(`/separation/${id}/withdraw`, { method: 'POST' }),
    updateChecklist: (id: string, items: { label: string; done: boolean }[]) =>
      apiFetch(`/separation/${id}/checklist`, { method: 'PATCH', body: JSON.stringify({ items }) }),
    complete: (id: string) => apiFetch(`/separation/${id}/complete`, { method: 'POST' }),
  },

  platform: {
    listPackages: () => apiFetch('/platform/packages'),
    getStats: (params?: { minUsers?: number; maxUsers?: number; packageKey?: string; status?: string }) => {
      const q = new URLSearchParams()
      if (params?.minUsers !== undefined) q.set('minUsers', String(params.minUsers))
      if (params?.maxUsers !== undefined) q.set('maxUsers', String(params.maxUsers))
      if (params?.packageKey) q.set('packageKey', params.packageKey)
      if (params?.status) q.set('status', params.status)
      const qs = q.toString()
      return apiFetch(`/platform/stats${qs ? `?${qs}` : ''}`)
    },
    listTenants: () => apiFetch('/platform/tenants'),
    getTenant: (id: string) => apiFetch(`/platform/tenants/${id}`),
    getTenantCredentials: (id: string) => apiFetch(`/platform/tenants/${id}/credentials`),
    createTenant: (data: {
      name: string
      slug?: string
      rootOrgName?: string
      levels?: { levelOrder: number; code: string; displayName: string; isLeaf: boolean }[]
      packageKey?: string
      maxUsers?: number
      customPermissions?: { tabs: Record<string, boolean>; actions: Record<string, boolean> }
      tenantAdmin: { email: string; password: string; displayName: string }
    }) => apiFetch('/platform/tenants', { method: 'POST', body: JSON.stringify(data) }),
    updateTenant: (id: string, data: {
      name?: string
      slug?: string
      status?: string
      rootOrgName?: string
      showUsersLocationColumn?: boolean
    }) =>
      apiFetch(`/platform/tenants/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    updateTenantAdmin: (id: string, data: { displayName?: string; email?: string; password?: string }) =>
      apiFetch(`/platform/tenants/${id}/admin`, { method: 'PATCH', body: JSON.stringify(data) }),
    updateTenantPackage: (id: string, data: {
      packageKey: string
      maxUsers?: number
      customPermissions?: { tabs: Record<string, boolean>; actions: Record<string, boolean> }
    }) =>
      apiFetch(`/platform/tenants/${id}/package`, { method: 'PATCH', body: JSON.stringify(data) }),
    deleteTenant: (id: string) => apiFetch(`/platform/tenants/${id}`, { method: 'DELETE' }),
  },

  // ── Attendance ──
  attendance: {
    checkIn: (data: {
      employeeId?: string
      selfPunch?: boolean
      lat?: number
      lng?: number
      latitude?: number
      longitude?: number
      accuracy?: number
      ipAddress?: string
      deviceInfo?: string
      browser?: string
      skipGeofence?: boolean
      punchMode?: string
      punchInTime?: string
    }) => apiFetch('/attendance/check-in', { method: 'POST', body: JSON.stringify(data) }),
    checkOut: (
      id: string,
      data?: {
        lat?: number
        lng?: number
        latitude?: number
        longitude?: number
        accuracy?: number
        ipAddress?: string
        deviceInfo?: string
        browser?: string
        skipGeofence?: boolean
        punchMode?: string
        punchOutTime?: string
      }
    ) => apiFetch(`/attendance/check-out/${id}`, { method: 'POST', body: JSON.stringify(data || {}) }),
    getTodayStatus: (employeeId?: string) => apiFetch(`/attendance/today-status${employeeId ? `?employeeId=${employeeId}` : ''}`),
    startBreak: (data?: { breakType?: string; employeeId?: string; selfPunch?: boolean }) =>
      apiFetch('/attendance/break/start', { method: 'POST', body: JSON.stringify(data || {}) }),
    endBreak: (data?: { employeeId?: string; selfPunch?: boolean }) =>
      apiFetch('/attendance/break/end', { method: 'POST', body: JSON.stringify(data || {}) }),
    toggleBreak: (data?: { breakType?: string; employeeId?: string; selfPunch?: boolean }) =>
      apiFetch('/attendance/break/toggle', { method: 'POST', body: JSON.stringify(data || {}) }),
    getHistory: () => apiFetch('/attendance/history'),
    submitRequest: (data: {
      type: 'WFH' | 'ON_DUTY' | 'REGULARIZATION' | 'SHORT_LEAVE'
      startDate: string
      endDate?: string
      reason: string
      location?: string
      inTime?: string
      outTime?: string
      employeeId?: string
      shortLeaveType?: 'EARLY_EXIT' | 'LATE_ENTRY'
      shortLeaveHours?: number
    }) => apiFetch('/attendance/requests', { method: 'POST', body: JSON.stringify(data) }),
    getRequests: (params?: { employeeId?: string; status?: string; type?: string }) => {
      const q = new URLSearchParams()
      if (params?.employeeId) q.set('employeeId', params.employeeId)
      if (params?.status) q.set('status', params.status)
      if (params?.type) q.set('type', params.type)
      const qs = q.toString()
      return apiFetch(`/attendance/requests${qs ? `?${qs}` : ''}`)
    },
    updateRequestStatus: (id: string, data: { status: 'APPROVED' | 'REJECTED'; adminRemark?: string }) =>
      apiFetch(`/attendance/requests/${id}/status`, { method: 'PATCH', body: JSON.stringify(data) }),
    updateLateApproval: (id: string, data: { status: 'APPROVED' | 'REJECTED'; remark?: string }) =>
      apiFetch(`/attendance/${id}/late-approval`, { method: 'PATCH', body: JSON.stringify(data) }),
    correctRecord: (id: string, data: any) =>
      apiFetch(`/attendance/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    createManual: (data: any) =>
      apiFetch('/attendance/manual', { method: 'POST', body: JSON.stringify(data) }),
    deleteRecord: (id: string) =>
      apiFetch(`/attendance/${id}`, { method: 'DELETE' }),
    getMusterRoll: (params?: { year?: number; month?: number; department?: string; employeeId?: string }) => {
      const q = new URLSearchParams()
      if (params?.year) q.set('year', String(params.year))
      if (params?.month) q.set('month', String(params.month))
      if (params?.department) q.set('department', params.department)
      if (params?.employeeId) q.set('employeeId', params.employeeId)
      const qs = q.toString()
      return apiFetch(`/attendance/muster-roll${qs ? `?${qs}` : ''}`)
    },
    getLiveMonitoring: (params?: { department?: string; status?: string; search?: string }) => {
      const q = new URLSearchParams()
      if (params?.department) q.set('department', params.department)
      if (params?.status) q.set('status', params.status)
      if (params?.search) q.set('search', params.search)
      const qs = q.toString()
      return apiFetch(`/attendance/live-monitor${qs ? `?${qs}` : ''}`)
    },
    getWebPunchPermission: (employeeId: string) =>
      apiFetch(`/attendance/web-punch-permission/${employeeId}`),
    setWebPunchPermission: (data: { employeeId: string; allowed: boolean }) =>
      apiFetch('/attendance/web-punch-permission', { method: 'POST', body: JSON.stringify(data) }),
    runClosure: (date?: string) =>
      apiFetch('/attendance/closure/run', { method: 'POST', body: JSON.stringify({ date }) }),
    getTodayReminders: (employeeId?: string) =>
      apiFetch(`/attendance/reminders/today${employeeId ? `?employeeId=${employeeId}` : ''}`),
    creditCompOff: (data: { attendanceId: string }) =>
      apiFetch('/attendance/compoff/credit', { method: 'POST', body: JSON.stringify(data) }),
    bulkImport: {
      getTemplate: () => apiFetch('/attendance/bulk-import/template'),
      validate: (data: { fileName?: string; rows: any[] }) =>
        apiFetch('/attendance/bulk-import/validate', { method: 'POST', body: JSON.stringify(data) }),
      commit: (data: { fileName?: string; rows: any[]; uploadedBy?: string }) =>
        apiFetch('/attendance/bulk-import/commit', { method: 'POST', body: JSON.stringify(data) }),
    },
  },

  // ── Leaves ──
  leaves: {
    apply: (data: any) => apiFetch('/leaves', { method: 'POST', body: JSON.stringify(data) }),
    getMyLeaves: () => apiFetch('/leaves/my'),
    getBalance: () => apiFetch('/leaves/balance'),
    getEmployeeBalance: (employeeId: string) =>
      apiFetch(`/leaves/balance/${encodeURIComponent(employeeId)}`),
    getTeamCalendar: (params?: { department?: string; locationId?: string; year?: number; month?: number }) => {
      const q = new URLSearchParams()
      if (params?.department) q.set('department', params.department)
      if (params?.locationId) q.set('locationId', params.locationId)
      if (params?.year) q.set('year', String(params.year))
      if (params?.month) q.set('month', String(params.month))
      const qs = q.toString()
      return apiFetch(`/leaves/team-calendar${qs ? `?${qs}` : ''}`)
    },
    getAll: (status?: string) => apiFetch(`/leaves${status ? `?status=${status}` : ''}`),
    updateStatus: (id: string, status: string, adminRemark?: string) => {
      if (id && String(id).startsWith('req_')) {
        const normStatus = (status === 'Approved' || status === 'APPROVED') ? 'APPROVED' : 'REJECTED';
        return apiFetch(`/attendance/requests/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: normStatus, adminRemark }),
        });
      }
      return apiFetch(`/leaves/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, adminRemark }) });
    },
    cancel: (id: string) => {
      if (id && String(id).startsWith('req_')) {
        return apiFetch(`/attendance/requests/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'REJECTED', adminRemark: 'Cancelled by requester' }),
        });
      }
      return apiFetch(`/leaves/${id}`, { method: 'DELETE' });
    },
    getWorkWeekRoster: (params?: { year?: number; month?: number }) => {
      const q = new URLSearchParams()
      if (params?.year) q.set('year', String(params.year))
      if (params?.month) q.set('month', String(params.month))
      const qs = q.toString()
      return apiFetch(`/leaves/work-week-roster${qs ? `?${qs}` : ''}`)
    },
    updateWorkWeekRoster: (data: { pattern: string; customWeekOffDays?: number[] }) =>
      apiFetch('/leaves/work-week-roster', { method: 'POST', body: JSON.stringify(data) }),
    calculateDays: (data: { startDate: string; endDate: string; pattern?: string }) =>
      apiFetch('/leaves/calculate-days', { method: 'POST', body: JSON.stringify(data) }),
    getRosterGrid: (params?: {
      year?: number
      month?: number
      view?: 'weekly' | 'monthly'
      weekIndex?: number
      department?: string
      search?: string
    }) => {
      const q = new URLSearchParams()
      if (params?.year) q.set('year', String(params.year))
      if (params?.month) q.set('month', String(params.month))
      if (params?.view) q.set('view', params.view)
      if (params?.weekIndex !== undefined) q.set('weekIndex', String(params.weekIndex))
      if (params?.department) q.set('department', params.department)
      if (params?.search) q.set('search', params.search)
      const qs = q.toString()
      return apiFetch(`/leaves/roster-grid${qs ? `?${qs}` : ''}`)
    },
    bulkAssignRoster: (data: {
      employeeIds?: string[]
      department?: string
      pattern: string
      shiftCode?: string
      customWeekOffDays?: number[]
      applyToAll?: boolean
    }) => apiFetch('/leaves/roster-bulk-assign', { method: 'POST', body: JSON.stringify(data) }),
    createRosterSchedule: (data: {
      employeeIds?: string[]
      department?: string
      applyToAll?: boolean
      startDate: string
      endDate: string
      shiftCode: string
      workingDays?: number[]
      saturdayRule?: 'ALL_WORKING' | '2ND_4TH_OFF' | '1ST_3RD_OFF' | 'ALL_OFF'
    }) => apiFetch('/leaves/roster-create-schedule', { method: 'POST', body: JSON.stringify(data) }),
    overrideRosterCell: (data: {
      employeeId: string
      dateStr: string
      shiftCode: string
    }) => apiFetch('/leaves/roster-cell-override', { method: 'POST', body: JSON.stringify(data) }),
    getShifts: () => apiFetch('/leaves/shifts'),
    createOrUpdateShift: (data: {
      code: string
      name: string
      category?: 'GENERAL' | 'NIGHT' | 'ROTATIONAL' | 'SPLIT'
      startTime?: string
      endTime?: string
      firstSlotStartTime?: string
      firstSlotEndTime?: string
      secondSlotStartTime?: string
      secondSlotEndTime?: string
      rotationCycleDays?: number
      timeZone?: string
      gracePeriodMinutes?: number
      halfDayHours?: number
      color?: string
      badgeClass?: string
    }) => apiFetch('/leaves/shifts', { method: 'POST', body: JSON.stringify(data) }),
    deleteShift: (code: string) => apiFetch(`/leaves/shifts/${code}`, { method: 'DELETE' }),

    // Accrual Engine & Group Plans
    accrual: {
      listPlans: () => apiFetch('/leaves/accrual/plans'),
      upsertPlan: (data: any) =>
        apiFetch('/leaves/accrual/plans', { method: 'POST', body: JSON.stringify(data) }),
      deletePlan: (id: string) =>
        apiFetch(`/leaves/accrual/plans/${id}`, { method: 'DELETE' }),
      previewAccrual: (params?: { asOfDate?: string; employeeId?: string; planId?: string; department?: string }) => {
        const q = new URLSearchParams()
        if (params?.asOfDate) q.set('asOfDate', params.asOfDate)
        if (params?.employeeId) q.set('employeeId', params.employeeId)
        if (params?.planId) q.set('planId', params.planId)
        if (params?.department) q.set('department', params.department)
        const qs = q.toString()
        return apiFetch(`/leaves/accrual/preview${qs ? `?${qs}` : ''}`)
      },
      runAccrualNow: (data: { asOfDate?: string; employeeId?: string; force?: boolean; planId?: string; department?: string }) =>
        apiFetch('/leaves/accrual/run-now', { method: 'POST', body: JSON.stringify(data) }),
      previewYearEnd: (params?: { cycleYear?: number; planId?: string; department?: string }) => {
        const q = new URLSearchParams()
        if (params?.cycleYear !== undefined) q.set('cycleYear', String(params.cycleYear))
        if (params?.planId) q.set('planId', params.planId)
        if (params?.department) q.set('department', params.department)
        const qs = q.toString()
        return apiFetch(`/leaves/accrual/year-end/preview${qs ? `?${qs}` : ''}`)
      },
      executeYearEnd: (data: { cycleYear: number; planId?: string; department?: string }) =>
        apiFetch('/leaves/accrual/year-end/execute', { method: 'POST', body: JSON.stringify(data) }),
      requestEncashment: (data: {
        employeeId: string
        leaveType?: string
        daysToEncash: number
        ratePerDay?: number
        reason?: string
        planId?: string
      }) => apiFetch('/leaves/accrual/encashment', { method: 'POST', body: JSON.stringify(data) }),
      getLedger: (params?: { employeeId?: string }) => {
        const q = new URLSearchParams()
        if (params?.employeeId) q.set('employeeId', params.employeeId)
        const qs = q.toString()
        return apiFetch(`/leaves/accrual/ledger${qs ? `?${qs}` : ''}`)
      },
      importOpeningBalances: (rows: any[]) =>
        apiFetch('/leaves/accrual/opening-balances/import', { method: 'POST', body: JSON.stringify({ rows }) }),
      listLopReversals: (params?: { status?: string; employeeId?: string; month?: string }) => {
        const q = new URLSearchParams()
        if (params?.status) q.set('status', params.status)
        if (params?.employeeId) q.set('employeeId', params.employeeId)
        if (params?.month) q.set('month', params.month)
        const qs = q.toString()
        return apiFetch(`/leaves/accrual/lop-reversals${qs ? `?${qs}` : ''}`)
      },
      markLopRefunded: (id: string, cycleMonth?: string) =>
        apiFetch(`/leaves/accrual/lop-reversals/${id}/mark-refunded`, {
          method: 'POST',
          body: JSON.stringify({ cycleMonth }),
        }),
    },
  },

  // ── Holidays ──
  holidays: {
    getAll: (activeOnly: boolean = false) => apiFetch(`/holidays${activeOnly ? '?activeOnly=true' : ''}`),
    create: (data: any) => apiFetch('/holidays', { method: 'POST', body: JSON.stringify(data) }),
    bulkCreate: (holidays: any[]) => apiFetch('/holidays/bulk', { method: 'POST', body: JSON.stringify({ holidays }) }),
    delete: (id: string) => apiFetch(`/holidays/${id}`, { method: 'DELETE' }),
    previewCopy: (fromYear?: number, toYear?: number) => {
      const q = new URLSearchParams()
      if (fromYear !== undefined) q.set('fromYear', String(fromYear))
      if (toYear !== undefined) q.set('toYear', String(toYear))
      const qs = q.toString()
      return apiFetch(`/holidays/copy-preview${qs ? `?${qs}` : ''}`)
    },
    executeCopy: (data: { fromYear: number; toYear: number; selections?: any[] }) =>
      apiFetch('/holidays/copy-execute', { method: 'POST', body: JSON.stringify(data) }),
  },

  // ── Tasks ──
  tasks: {
    getAll: () => apiFetch('/tasks'),
    getById: (id: string) => apiFetch(`/tasks/${id}`),
    getByEmployee: (employeeId: string) => apiFetch(`/tasks/employee/${employeeId}`),
    create: (data: any) => apiFetch('/tasks', { method: 'POST', body: JSON.stringify(data) }),
    createSelf: (data: any) => apiFetch('/tasks/self', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => apiFetch(`/tasks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    updateStatus: (id: string, status: string) =>
      apiFetch(`/tasks/status/${id}`, { method: 'PUT', body: JSON.stringify({ status }) }),
    delete: (id: string) => apiFetch(`/tasks/${id}`, { method: 'DELETE' }),
  },

  projects: {
    getAll: () => apiFetch('/projects'),
    getById: (id: string) => apiFetch(`/projects/${id}`),
    create: (data: any) => apiFetch('/projects', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => apiFetch(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => apiFetch(`/projects/${id}`, { method: 'DELETE' }),
  },

  // ── Timesheets & project billing ──
  timesheets: {
    seedDemo: () => apiFetch('/timesheets/demo/seed', { method: 'POST' }),
    list: (params?: {
      from?: string
      to?: string
      status?: string
      projectId?: string
      employeeId?: string
      pendingApproval?: boolean
    }) => {
      const q = new URLSearchParams()
      if (params?.from) q.set('from', params.from)
      if (params?.to) q.set('to', params.to)
      if (params?.status) q.set('status', params.status)
      if (params?.projectId) q.set('projectId', params.projectId)
      if (params?.employeeId) q.set('employeeId', params.employeeId)
      if (params?.pendingApproval) q.set('pendingApproval', '1')
      const qs = q.toString()
      return apiFetch(`/timesheets${qs ? `?${qs}` : ''}`)
    },
    create: (data: any) => apiFetch('/timesheets', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => apiFetch(`/timesheets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id: string) => apiFetch(`/timesheets/${id}`, { method: 'DELETE' }),
    submit: (ids: string[]) => apiFetch('/timesheets/submit', { method: 'POST', body: JSON.stringify({ ids }) }),
    review: (id: string, data: { decision: 'APPROVE' | 'REJECT'; note?: string }) =>
      apiFetch(`/timesheets/${id}/review`, { method: 'POST', body: JSON.stringify(data) }),
    reviewBulk: (data: { ids: string[]; decision: 'APPROVE' | 'REJECT'; note?: string }) =>
      apiFetch('/timesheets/review-bulk', { method: 'POST', body: JSON.stringify(data) }),
    utilisation: (params?: { from?: string; to?: string; projectId?: string }) => {
      const q = new URLSearchParams()
      if (params?.from) q.set('from', params.from)
      if (params?.to) q.set('to', params.to)
      if (params?.projectId) q.set('projectId', params.projectId)
      const qs = q.toString()
      return apiFetch(`/timesheets/utilisation${qs ? `?${qs}` : ''}`)
    },
  },

  // ── Assets ──
  assets: {
    getAll: () => apiFetch('/assets'),
    getById: (id: string) => apiFetch(`/assets/${id}`),
    create: (data: any) => apiFetch('/assets', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => apiFetch(`/assets/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => apiFetch(`/assets/${id}`, { method: 'DELETE' }),
    getAllocations: () => apiFetch('/assets/allocations'),
    assign: (data: any) => apiFetch('/assets/assign', { method: 'POST', body: JSON.stringify(data) }),
    return: (allocationId: string, data: any) =>
      apiFetch(`/assets/return/${allocationId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  },

  // ── Documents ──
  documents: {
    getAll: (filters?: { category?: string; employeeId?: string; status?: string }) => {
      const params = new URLSearchParams();
      if (filters?.category) params.set('category', filters.category);
      if (filters?.employeeId) params.set('employeeId', filters.employeeId);
      if (filters?.status) params.set('status', filters.status);
      const qs = params.toString();
      return apiFetch(`/documents${qs ? `?${qs}` : ''}`);
    },
    getById: (id: string) => apiFetch(`/documents/${id}`),
    create: (data: any) => apiFetch('/documents', { method: 'POST', body: JSON.stringify(data) }),
    upload: async (formData: FormData) => {
      const token = readHrmsToken();
      const apiBase = resolveHrmsApiBase();
      const response = await fetch(`${apiBase}/documents/upload`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401 && typeof window !== 'undefined') {
        clearClientAuth();
      }
      if (!response.ok) {
        throw new Error(data.message || 'Document upload failed');
      }
      return data;
    },
    replace: async (id: string, formData: FormData) => {
      const token = readHrmsToken();
      const apiBase = resolveHrmsApiBase();
      const response = await fetch(`${apiBase}/documents/${encodeURIComponent(id)}/replace`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401 && typeof window !== 'undefined') {
        clearClientAuth();
      }
      if (!response.ok) {
        throw new Error(data.message || 'Document replace failed');
      }
      return data;
    },
    downloadBlob: async (id: string) => {
      const token = readHrmsToken();
      const apiBase = resolveHrmsApiBase();
      const response = await fetch(`${apiBase}/documents/${encodeURIComponent(id)}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || 'Document download failed');
      }
      const disposition = response.headers.get('content-disposition') || '';
      const nameMatch = disposition.match(/filename="?([^"]+)"?/i);
      const blob = await response.blob();
      return { blob, fileName: nameMatch?.[1] || '' };
    },
    update: (id: string, data: any) => apiFetch(`/documents/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    archive: (id: string) => apiFetch(`/documents/${id}/archive`, { method: 'PATCH' }),
    delete: (id: string) => apiFetch(`/documents/${id}`, { method: 'DELETE' }),
  },

  // ── Performance ──
  performance: {
    getConfig: () => apiFetch('/performance/config'),
    // Review cycles (HR)
    listCycles: () => apiFetch('/performance/cycles'),
    createCycle: (data: any) => apiFetch('/performance/cycles', { method: 'POST', body: JSON.stringify(data) }),
    updateCycle: (id: string, data: any) =>
      apiFetch(`/performance/cycles/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    deleteCycle: (id: string) => apiFetch(`/performance/cycles/${id}`, { method: 'DELETE' }),
    startCycle: (id: string) => apiFetch(`/performance/cycles/${id}/start`, { method: 'POST' }),
    cycleSummary: (id: string) => apiFetch(`/performance/cycles/${id}/summary`),
    remindCycle: (id: string) => apiFetch(`/performance/cycles/${id}/remind`, { method: 'POST' }),
    publishCycle: (id: string) => apiFetch(`/performance/cycles/${id}/publish`, { method: 'POST' }),
    closeCycle: (id: string) => apiFetch(`/performance/cycles/${id}/close`, { method: 'POST' }),
    // Review steps
    submitReviewerReview: (id: string, data: { rating: number; comments: string }) =>
      apiFetch(`/performance/${id}/reviewer-review`, { method: 'PATCH', body: JSON.stringify(data) }),
    acknowledge: (id: string, data: { response: 'AGREE' | 'DISAGREE'; comment?: string }) =>
      apiFetch(`/performance/${id}/acknowledge`, { method: 'POST', body: JSON.stringify(data) }),
    calibrate: (id: string, data: { rating: number; reason: string }) =>
      apiFetch(`/performance/${id}/calibrate`, { method: 'POST', body: JSON.stringify(data) }),
    openGoalSetting: (cycleId: string) => apiFetch(`/performance/cycles/${cycleId}/open-goals`, { method: 'POST' }),
    // Goals / KRAs
    getGoalSheet: (cycleId: string, employeeId?: string) => {
      const p = new URLSearchParams({ cycleId });
      if (employeeId) p.set('employeeId', employeeId);
      return apiFetch(`/performance/goals/sheet?${p}`);
    },
    getGoalTeam: (cycleId: string) => apiFetch(`/performance/goals/team?cycleId=${cycleId}`),
    addGoal: (sheetId: string, data: any) =>
      apiFetch(`/performance/goals/sheets/${sheetId}/goals`, { method: 'POST', body: JSON.stringify(data) }),
    updateGoal: (goalId: string, data: any) =>
      apiFetch(`/performance/goals/${goalId}`, { method: 'PUT', body: JSON.stringify(data) }),
    deleteGoal: (goalId: string) => apiFetch(`/performance/goals/${goalId}`, { method: 'DELETE' }),
    getLinkableTasks: (sheetId: string) => apiFetch(`/performance/goals/sheets/${sheetId}/tasks`),
    setGoalTasks: (goalId: string, taskIds: string[]) =>
      apiFetch(`/performance/goals/${goalId}/tasks`, { method: 'PUT', body: JSON.stringify({ taskIds }) }),
    submitGoalSheet: (sheetId: string) => apiFetch(`/performance/goals/sheets/${sheetId}/submit`, { method: 'POST' }),
    approveGoalSheet: (sheetId: string) => apiFetch(`/performance/goals/sheets/${sheetId}/approve`, { method: 'POST' }),
    requestGoalChanges: (sheetId: string, note: string) =>
      apiFetch(`/performance/goals/sheets/${sheetId}/request-changes`, { method: 'POST', body: JSON.stringify({ note }) }),
    // Library & templates (HR)
    listLibrary: () => apiFetch('/performance/library'),
    seedLibrary: () => apiFetch('/performance/library/seed', { method: 'POST' }),
    saveLibraryItem: (id: string | null, data: any) =>
      apiFetch(id ? `/performance/library/${id}` : '/performance/library', { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) }),
    deleteLibraryItem: (id: string) => apiFetch(`/performance/library/${id}`, { method: 'DELETE' }),
    listTemplates: () => apiFetch('/performance/templates'),
    saveTemplate: (id: string | null, data: any) =>
      apiFetch(id ? `/performance/templates/${id}` : '/performance/templates', { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) }),
    setDefaultTemplate: (id: string) => apiFetch(`/performance/templates/${id}/default`, { method: 'POST' }),
    deleteTemplate: (id: string) => apiFetch(`/performance/templates/${id}`, { method: 'DELETE' }),
    skipStage: (id: string, note: string) =>
      apiFetch(`/performance/${id}/skip-stage`, { method: 'POST', body: JSON.stringify({ note }) }),
    getAll: (filters?: { employeeId?: string; status?: string; cycleType?: string; cycleId?: string }) => {
      const params = new URLSearchParams();
      if (filters?.cycleId) params.set('cycleId', filters.cycleId);
      if (filters?.employeeId) params.set('employeeId', filters.employeeId);
      if (filters?.status) params.set('status', filters.status);
      if (filters?.cycleType) params.set('cycleType', filters.cycleType);
      const qs = params.toString();
      return apiFetch(`/performance${qs ? `?${qs}` : ''}`);
    },
    getById: (id: string) => apiFetch(`/performance/${id}`),
    getMyReviews: () => apiFetch('/performance/my'),
    create: (data: any) => apiFetch('/performance', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) => apiFetch(`/performance/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    submitSelfReview: (id: string, data: { rating: number; comments: string; items?: any[] }) =>
      apiFetch(`/performance/${id}/self-review`, { method: 'PATCH', body: JSON.stringify(data) }),
    submitManagerReview: (
      id: string,
      data: { rating: number; feedback: string; items?: any[]; recommendPromotion?: boolean; promotionComment?: string }
    ) =>
      apiFetch(`/performance/${id}/manager-review`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id: string) => apiFetch(`/performance/${id}`, { method: 'DELETE' }),
    compute: (data: { employeeId: string; cycle: string; cycleType?: string; managerScore?: number }) =>
      apiFetch('/performance/compute', { method: 'POST', body: JSON.stringify(data) }),
    refresh: (id: string) => apiFetch(`/performance/${id}/refresh`, { method: 'POST' }),
    getAnalytics: (cycle: string, cycleType?: string) => {
      const params = new URLSearchParams({ cycle });
      if (cycleType) params.set('cycleType', cycleType);
      return apiFetch(`/performance/analytics?${params}`);
    },
  },

  // ── Onboarding ──
  onboarding: {
    getAll: (status?: string) => apiFetch(`/onboarding${status ? `?status=${status}` : ''}`),
    getPlacementCandidates: () => apiFetch('/onboarding/placement-candidates'),
    getById: (id: string) => apiFetch(`/onboarding/${id}`),
    create: (data: any) => apiFetch('/onboarding', { method: 'POST', body: JSON.stringify(data) }),
    parseOfferLetter: async (file: File) => {
      const token = readHrmsToken();
      const base = resolveHrmsApiBase();
      const form = new FormData();
      form.append('file', file);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 60_000);
      try {
        const response = await fetch(`${base}/onboarding/parse-offer-letter`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
          signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || 'Offer letter extraction failed.');
        return data;
      } finally {
        clearTimeout(timer);
      }
    },
    bulkImport: (candidates: any[], source = 'BULK_IMPORT') =>
      apiFetch('/onboarding/bulk', { method: 'POST', body: JSON.stringify({ candidates, source }), timeoutMs: 120_000 }),
    update: (id: string, data: any) => apiFetch(`/onboarding/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    updateTask: (id: string, taskLabel: string, done: boolean) =>
      apiFetch(`/onboarding/${id}/task`, { method: 'PATCH', body: JSON.stringify({ taskLabel, done }) }),
    complete: (id: string, options?: {
      createLogin?: boolean;
      password?: string;
      role?: string;
      sendWelcomeEmail?: boolean;
      locationId?: string;
      orgUnitId?: string;
      employeeCode?: string;
    }) => apiFetch(`/onboarding/${id}/complete`, { method: 'POST', body: JSON.stringify(options || {}) }),
    delete: (id: string) => apiFetch(`/onboarding/${id}`, { method: 'DELETE' }),
  },

  compensation: {
    listProfiles: (country?: string) =>
      apiFetch(`/compensation/profiles${country ? `?country=${encodeURIComponent(country)}` : ''}`),
    matchProfile: (params: { country?: string; region?: string; city?: string; locality?: string }) => {
      const q = new URLSearchParams()
      if (params.country) q.set('country', params.country)
      if (params.region) q.set('region', params.region)
      if (params.city) q.set('city', params.city)
      if (params.locality) q.set('locality', params.locality)
      const qs = q.toString()
      return apiFetch(`/compensation/profiles/match${qs ? `?${qs}` : ''}`)
    },
    getProfile: (id: string) => apiFetch(`/compensation/profiles/${id}`),
    createProfile: (data: any) => apiFetch('/compensation/profiles', { method: 'POST', body: JSON.stringify(data) }),
    updateProfile: (id: string, data: any) =>
      apiFetch(`/compensation/profiles/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    deleteProfile: (id: string) => apiFetch(`/compensation/profiles/${id}`, { method: 'DELETE' }),
    calculate: (data: any) => apiFetch('/compensation/calculate', { method: 'POST', body: JSON.stringify(data) }),
    getEmployee: (employeeId: string) => apiFetch(`/compensation/employee/${employeeId}`),
    updateEmployee: (employeeId: string, data: any) =>
      apiFetch(`/compensation/employee/${employeeId}`, { method: 'PUT', body: JSON.stringify(data) }),
    getOnboarding: (onboardingId: string) => apiFetch(`/compensation/onboarding/${onboardingId}`),
    updateOnboarding: (onboardingId: string, data: any) =>
      apiFetch(`/compensation/onboarding/${onboardingId}`, { method: 'PUT', body: JSON.stringify(data) }),
  },

  masterData: {
    getAll: () => apiFetch('/master-data'),
    upsertDepartment: (data: any) =>
      apiFetch('/master-data/departments', { method: 'POST', body: JSON.stringify(data) }),
    deleteDepartment: (id: string) =>
      apiFetch(`/master-data/departments/${id}`, { method: 'DELETE' }),
    upsertDesignation: (data: any) =>
      apiFetch('/master-data/designations', { method: 'POST', body: JSON.stringify(data) }),
    deleteDesignation: (id: string) =>
      apiFetch(`/master-data/designations/${id}`, { method: 'DELETE' }),
    upsertGrade: (data: any) =>
      apiFetch('/master-data/grades', { method: 'POST', body: JSON.stringify(data) }),
    deleteGrade: (id: string) =>
      apiFetch(`/master-data/grades/${id}`, { method: 'DELETE' }),
    upsertCostCentre: (data: any) =>
      apiFetch('/master-data/cost-centres', { method: 'POST', body: JSON.stringify(data) }),
    deleteCostCentre: (id: string) =>
      apiFetch(`/master-data/cost-centres/${id}`, { method: 'DELETE' }),
  },

  customFields: {
    list: (includeInactive?: boolean) =>
      apiFetch(`/custom-fields${includeInactive ? '?includeInactive=true' : ''}`),
    create: (data: any) =>
      apiFetch('/custom-fields', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) =>
      apiFetch(`/custom-fields/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) =>
      apiFetch(`/custom-fields/${id}`, { method: 'DELETE' }),
    seedDefaults: () =>
      apiFetch('/custom-fields/seed-defaults', { method: 'POST' }),
    updateEmployeeValues: (employeeId: string, values: any) =>
      apiFetch(`/custom-fields/employee/${employeeId}`, { method: 'PUT', body: JSON.stringify(values) }),
  },

  // ── HR Setup Templates ──
  templates: {
    getAll: (type?: string) =>
      apiFetch(`/templates${type ? `?type=${encodeURIComponent(type)}` : ''}`),
    getById: (id: string) => apiFetch(`/templates/${id}`),
    create: (data: any) => apiFetch('/templates', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) =>
      apiFetch(`/templates/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id: string) => apiFetch(`/templates/${id}`, { method: 'DELETE' }),
    duplicate: (id: string, data?: { newName?: string; newCode?: string }) =>
      apiFetch(`/templates/${id}/duplicate`, { method: 'POST', body: JSON.stringify(data || {}) }),
    apply: (id: string, data: { employeeIds?: string[]; targetType?: string; targetId?: string }) =>
      apiFetch(`/templates/${id}/apply`, { method: 'POST', body: JSON.stringify(data) }),
    seedStandards: () => apiFetch('/templates/seed-standards', { method: 'POST' }),
  },

  // ── Compliance & Terms/Privacy Acceptance ──
  compliance: {
    listDocuments: (country?: string) =>
      apiFetch(`/compliance/documents${country && country !== 'ALL' ? `?country=${encodeURIComponent(country)}` : ''}`),
    getPending: () => apiFetch('/compliance/pending'),
    accept: (documentId: string, metadata?: any) =>
      apiFetch('/compliance/accept', { method: 'POST', body: JSON.stringify({ documentId, metadata }) }),
    acceptAll: () =>
      apiFetch('/compliance/accept-all', { method: 'POST' }),
    createDocument: (data: {
      type: string
      title: string
      version?: string
      content: string
      summary?: string
      effectiveDate?: string
      country?: string
      assignmentMode?: string
      assignedEmployeeIds?: string[]
      isMandatory?: boolean
      isActive?: boolean
    }) => apiFetch('/compliance/documents', { method: 'POST', body: JSON.stringify(data) }),
    updateDocument: (documentId: string, data: {
      title?: string
      content?: string
      summary?: string
      effectiveDate?: string
      country?: string
      assignmentMode?: string
      assignedEmployeeIds?: string[]
      isMandatory?: boolean
      isActive?: boolean
    }) => apiFetch(`/compliance/documents/${documentId}`, { method: 'PUT', body: JSON.stringify(data) }),
    duplicateDocument: (documentId: string, data: { targetCountry: string; title?: string; version?: string }) =>
      apiFetch(`/compliance/documents/${documentId}/duplicate`, { method: 'POST', body: JSON.stringify(data) }),
    assignDocument: (documentId: string, data: { country?: string; assignmentMode: string; assignedEmployeeIds: string[] }) =>
      apiFetch(`/compliance/documents/${documentId}/assign`, { method: 'POST', body: JSON.stringify(data) }),
    deleteDocument: (documentId: string) =>
      apiFetch(`/compliance/documents/${documentId}`, { method: 'DELETE' }),
    seedPack: (pack: 'STANDARD' | 'CM' | 'IN') =>
      apiFetch('/compliance/seed-pack', { method: 'POST', body: JSON.stringify({ pack }) }),
    publishNewVersion: (documentId: string, data: { newVersion: string; title?: string; content?: string; summary?: string; effectiveDate?: string; isMandatory?: boolean }) =>
      apiFetch(`/compliance/documents/${documentId}/publish-version`, { method: 'POST', body: JSON.stringify(data) }),
    getAuditTrail: (params?: { documentId?: string; documentType?: string; userId?: string; page?: number; limit?: number }) => {
      const q = new URLSearchParams();
      if (params?.documentId) q.set('documentId', params.documentId);
      if (params?.documentType) q.set('documentType', params.documentType);
      if (params?.userId) q.set('userId', params.userId);
      if (params?.page) q.set('page', String(params.page));
      if (params?.limit) q.set('limit', String(params.limit));
      const qs = q.toString();
      return apiFetch(`/compliance/audit-trail${qs ? `?${qs}` : ''}`);
    },
    getOverview: () => apiFetch('/compliance/overview'),
    seedStandards: () => apiFetch('/compliance/seed-standards', { method: 'POST' }),
  },

  // ── Training & Statutory Courses (POSH, Safety) ──
  training: {
    listCourses: (category?: string) =>
      apiFetch(`/training/courses${category ? `?category=${encodeURIComponent(category)}` : ''}`),
    getMyAssignments: () => apiFetch('/training/my-assignments'),
    listAssignments: (params?: { courseId?: string; category?: string; department?: string; status?: string; isOverdue?: boolean; page?: number; limit?: number }) => {
      const q = new URLSearchParams();
      if (params?.courseId) q.set('courseId', params.courseId);
      if (params?.category) q.set('category', params.category);
      if (params?.department) q.set('department', params.department);
      if (params?.status) q.set('status', params.status);
      if (params?.isOverdue !== undefined) q.set('isOverdue', String(params.isOverdue));
      if (params?.page) q.set('page', String(params.page));
      if (params?.limit) q.set('limit', String(params.limit));
      const qs = q.toString();
      return apiFetch(`/training/assignments${qs ? `?${qs}` : ''}`);
    },
    assign: (data: { courseId: string; employeeIds?: string[]; department?: string; targetAll?: boolean; dueInDays?: number; notes?: string }) =>
      apiFetch('/training/assign', { method: 'POST', body: JSON.stringify(data) }),
    updateProgress: (assignmentId: string, data: { status?: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED'; score?: number; certificateUrl?: string; notes?: string }) =>
      apiFetch(`/training/assignments/${assignmentId}/progress`, { method: 'POST', body: JSON.stringify(data) }),
    sendReminders: (courseId?: string) =>
      apiFetch('/training/reminders', { method: 'POST', body: JSON.stringify({ courseId }) }),
    getComplianceDashboard: () => apiFetch('/training/compliance-dashboard'),
    seedStandards: () => apiFetch('/training/seed-standards', { method: 'POST' }),
  },

  // ── Compensation Planning & Increment Cycles ──
  compensationPlanning: {
    listCycles: () => apiFetch('/compensation/planning/cycles'),
    createCycle: (data: any) =>
      apiFetch('/compensation/planning/cycles', { method: 'POST', body: JSON.stringify(data) }),
    getCycleDashboard: (cycleId: string) =>
      apiFetch(`/compensation/planning/cycles/${cycleId}/dashboard`),
    allocatePool: (data: { cycleId: string; department: string; allocatedBudget: number }) =>
      apiFetch('/compensation/planning/pools', { method: 'POST', body: JSON.stringify(data) }),
    generateRecommendations: (cycleId: string) =>
      apiFetch(`/compensation/planning/cycles/${cycleId}/generate-recommendations`, { method: 'POST' }),
    updateRecommendation: (id: string, data: any) =>
      apiFetch(`/compensation/planning/recommendations/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    applyCycle: (cycleId: string) =>
      apiFetch(`/compensation/planning/cycles/${cycleId}/apply`, { method: 'POST' }),
    seedDemo: () => apiFetch('/compensation/planning/demo/seed', { method: 'POST' }),
  },

  // ── Succession Planning, Skill Matrix & 9-Box Grid ──
  talentSuccession: {
    seedSkills: () => apiFetch('/performance/succession/skills/seed-standards', { method: 'POST' }),
    seedDemo: (year?: string) =>
      apiFetch('/performance/succession/demo/seed', {
        method: 'POST',
        body: JSON.stringify({ year: year || '2026' }),
      }),
    listSkills: (category?: string) =>
      apiFetch(`/performance/succession/skills${category ? `?category=${encodeURIComponent(category)}` : ''}`),
    getEmployeeSkillMatrix: (employeeId: string) =>
      apiFetch(`/performance/succession/employees/${employeeId}/skills`),
    recordSkillProficiency: (employeeId: string, skillId: string, proficiencyLevel: number) =>
      apiFetch(`/performance/succession/employees/${employeeId}/skills`, {
        method: 'POST',
        body: JSON.stringify({ skillId, proficiencyLevel }),
      }),
    assessTalent: (employeeId: string, data: any) =>
      apiFetch(`/performance/succession/employees/${employeeId}/assess`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    getNineBoxMatrix: (year?: string) =>
      apiFetch(`/performance/succession/nine-box${year ? `?year=${encodeURIComponent(year)}` : ''}`),
    listPlans: (department?: string) =>
      apiFetch(`/performance/succession/plans${department ? `?department=${encodeURIComponent(department)}` : ''}`),
    createPlan: (data: any) =>
      apiFetch('/performance/succession/plans', { method: 'POST', body: JSON.stringify(data) }),
    addCandidate: (planId: string, data: any) =>
      apiFetch(`/performance/succession/plans/${planId}/candidates`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },

  // ── People analytics (attrition / headcount / cost / diversity) + home pulse ──
  analytics: {
    people: (params?: { department?: string; months?: number }) => {
      const q = new URLSearchParams()
      if (params?.department) q.set('department', params.department)
      if (params?.months) q.set('months', String(params.months))
      const qs = q.toString()
      return apiFetch(`/analytics/people${qs ? `?${qs}` : ''}`)
    },
    homePulse: () => apiFetch('/analytics/home-pulse'),
  },

  // ── Workforce Planning (Headcount Budget vs Actual) ──
  workforce: {
    seedHeadcountPlans: (fiscalYear?: string) =>
      apiFetch('/workforce/headcount-plans/seed-standards', {
        method: 'POST',
        body: JSON.stringify({ fiscalYear }),
      }),
    getBudgetVsActual: (fiscalYear?: string) =>
      apiFetch(`/workforce/headcount-budget-vs-actual${fiscalYear ? `?fiscalYear=${encodeURIComponent(fiscalYear)}` : ''}`),
    setHeadcountPlan: (data: any) =>
      apiFetch('/workforce/headcount-plans', { method: 'POST', body: JSON.stringify(data) }),
    listRequisitions: (params?: { department?: string; status?: string }) => {
      const q = new URLSearchParams();
      if (params?.department) q.set('department', params.department);
      if (params?.status) q.set('status', params.status);
      const qs = q.toString();
      return apiFetch(`/workforce/requisitions${qs ? `?${qs}` : ''}`);
    },
    createRequisition: (data: any) =>
      apiFetch('/workforce/requisitions', { method: 'POST', body: JSON.stringify(data) }),
    approveRequisition: (id: string, approvalNotes?: string) =>
      apiFetch(`/workforce/requisitions/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ approvalNotes }),
      }),
  },

  // ── Continuous feedback, kudos, 1:1s, 360 ──
  feedback: {
    seedDemo: () => apiFetch('/feedback/demo/seed', { method: 'POST' }),
    listFeed: (params?: { kind?: string; employeeId?: string; mine?: boolean }) => {
      const q = new URLSearchParams()
      if (params?.kind) q.set('kind', params.kind)
      if (params?.employeeId) q.set('employeeId', params.employeeId)
      if (params?.mine) q.set('mine', '1')
      const qs = q.toString()
      return apiFetch(`/feedback/feed${qs ? `?${qs}` : ''}`)
    },
    createFeedItem: (data: {
      kind: 'KUDOS' | 'PEER' | 'NOTE'
      toEmployeeId: string
      message: string
      visibility?: 'PUBLIC' | 'MANAGER' | 'PRIVATE'
      tags?: string[]
    }) => apiFetch('/feedback/feed', { method: 'POST', body: JSON.stringify(data) }),
    listOneOnOnes: (params?: { employeeId?: string; status?: string }) => {
      const q = new URLSearchParams()
      if (params?.employeeId) q.set('employeeId', params.employeeId)
      if (params?.status) q.set('status', params.status)
      const qs = q.toString()
      return apiFetch(`/feedback/one-on-ones${qs ? `?${qs}` : ''}`)
    },
    scheduleOneOnOne: (data: { employeeId: string; scheduledAt: string; agenda?: string }) =>
      apiFetch('/feedback/one-on-ones', { method: 'POST', body: JSON.stringify(data) }),
    updateOneOnOne: (id: string, data: any) =>
      apiFetch(`/feedback/one-on-ones/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
    list360Cycles: () => apiFetch('/feedback/360/cycles'),
    create360Cycle: (data: { name: string; description?: string; dueAt?: string }) =>
      apiFetch('/feedback/360/cycles', { method: 'POST', body: JSON.stringify(data) }),
    open360Cycle: (id: string) => apiFetch(`/feedback/360/cycles/${id}/open`, { method: 'POST' }),
    close360Cycle: (id: string) => apiFetch(`/feedback/360/cycles/${id}/close`, { method: 'POST' }),
    add360Assignments: (
      id: string,
      data: { subjectEmployeeId: string; raters: { userId: string; relationship?: string }[] }
    ) => apiFetch(`/feedback/360/cycles/${id}/assignments`, { method: 'POST', body: JSON.stringify(data) }),
    cycle360Summary: (id: string) => apiFetch(`/feedback/360/cycles/${id}/summary`),
    my360Assignments: () => apiFetch('/feedback/360/mine'),
    submit360Response: (
      id: string,
      data: { overallRating: number; strengths: string; improvements?: string; comments?: string }
    ) => apiFetch(`/feedback/360/assignments/${id}/submit`, { method: 'POST', body: JSON.stringify(data) }),
  },

  // ── Notifications (persisted inbox + email / in-app switches) ──
  notifications: {
    list: (opts?: { unread?: boolean; limit?: number }) => {
      const q = new URLSearchParams();
      if (opts?.unread) q.set('unread', 'true');
      if (opts?.limit) q.set('limit', String(opts.limit));
      const qs = q.toString();
      return apiFetch(`/notifications${qs ? `?${qs}` : ''}`);
    },
    markRead: (id: string) => apiFetch(`/notifications/${id}/read`, { method: 'POST' }),
    markAllRead: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    getSettings: () => apiFetch('/notifications/settings'),
    updateSettings: (data: {
      inAppEnabled?: boolean;
      emailEnabled?: boolean;
      events?: Record<string, { inApp?: boolean; email?: boolean }>;
    }) => apiFetch('/notifications/settings', { method: 'PUT', body: JSON.stringify(data) }),
    getMyPreferences: () => apiFetch('/notifications/preferences/me'),
    updateMyPreferences: (data: {
      inApp?: boolean;
      email?: boolean;
      events?: Record<string, { inApp?: boolean; email?: boolean }>;
    }) => apiFetch('/notifications/preferences/me', { method: 'PUT', body: JSON.stringify(data) }),
  },

  // ── HR Letters (templates, issue, history) ──
  letters: {
    catalog: () => apiFetch('/letters/catalog'),
    listTemplates: () => apiFetch('/letters/templates'),
    seedTemplates: () => apiFetch('/letters/templates/seed-standards', { method: 'POST', body: JSON.stringify({}) }),
    resetTemplate: (id: string) =>
      apiFetch(`/letters/templates/${id}/reset-default`, { method: 'POST', body: JSON.stringify({}) }),
    createTemplate: (data: any) =>
      apiFetch('/letters/templates', { method: 'POST', body: JSON.stringify(data) }),
    updateTemplate: (id: string, data: any) =>
      apiFetch(`/letters/templates/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    preview: (data: { templateId?: string; draft?: any; employeeId?: string; extra?: Record<string, string> }) =>
      apiFetch('/letters/preview', { method: 'POST', body: JSON.stringify(data) }),
    issue: (data: {
      templateId: string;
      employeeId: string;
      extra?: Record<string, string>;
      sendEmail?: boolean;
      allowMissing?: boolean;
    }) => apiFetch('/letters/issue', { method: 'POST', body: JSON.stringify(data) }),
    listIssued: (params?: { employeeId?: string; letterType?: string }) => {
      const q = new URLSearchParams();
      if (params?.employeeId) q.set('employeeId', params.employeeId);
      if (params?.letterType) q.set('letterType', params.letterType);
      const qs = q.toString();
      return apiFetch(`/letters/issued${qs ? `?${qs}` : ''}`);
    },
    listMine: () => apiFetch('/letters/mine'),
    getIssued: (id: string) => apiFetch(`/letters/issued/${id}`),
    resendEmail: (id: string) => apiFetch(`/letters/issued/${id}/send-email`, { method: 'POST' }),
  },

  // ── Payroll & Statutory (PAY-01 … PAY-10) ──
  payroll: {
    seedDemo: () => apiFetch('/payroll/demo/seed', { method: 'POST' }),
    listProfiles: () => apiFetch('/payroll/profiles'),
    upsertProfile: (data: any) => apiFetch('/payroll/profiles', { method: 'PUT', body: JSON.stringify(data) }),
    listEmployeeSummaries: () => apiFetch('/payroll/employee-summaries'),
    getEmployeeDossier: (employeeId: string) =>
      apiFetch(`/payroll/employees/${encodeURIComponent(employeeId)}/dossier`),
    listRevisions: (employeeId?: string) =>
      apiFetch(`/payroll/revisions${employeeId ? `?employeeId=${encodeURIComponent(employeeId)}` : ''}`),
    createRevision: (data: {
      employeeId: string
      newCtc: number
      effectiveFrom: string
      arrearsMonths?: number
      reason?: string
    }) => apiFetch('/payroll/revisions', { method: 'POST', body: JSON.stringify(data) }),
    listInvestments: (financialYear?: string) =>
      apiFetch(`/payroll/investments${financialYear ? `?financialYear=${encodeURIComponent(financialYear)}` : ''}`),
    upsertInvestment: (data: any) =>
      apiFetch('/payroll/investments', { method: 'POST', body: JSON.stringify(data) }),
    verifyInvestment: (id: string, approve: boolean, hrNote?: string) =>
      apiFetch(`/payroll/investments/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ approve, hrNote }),
      }),
    listClaims: (status?: string) =>
      apiFetch(`/payroll/claims${status ? `?status=${encodeURIComponent(status)}` : ''}`),
    createClaim: (data: any) => apiFetch('/payroll/claims', { method: 'POST', body: JSON.stringify(data) }),
    decideClaim: (id: string, approve: boolean) =>
      apiFetch(`/payroll/claims/${id}/decide`, { method: 'POST', body: JSON.stringify({ approve }) }),
    listLoans: (status?: string) =>
      apiFetch(`/payroll/loans${status ? `?status=${encodeURIComponent(status)}` : ''}`),
    createLoan: (data: any) => apiFetch('/payroll/loans', { method: 'POST', body: JSON.stringify(data) }),
    getOtConfig: () => apiFetch('/payroll/ot-config'),
    upsertOtConfig: (data: any) => apiFetch('/payroll/ot-config', { method: 'PUT', body: JSON.stringify(data) }),
    checklist: (period?: string) =>
      apiFetch(`/payroll/checklist${period ? `?period=${encodeURIComponent(period)}` : ''}`),
    listRuns: () => apiFetch('/payroll/runs'),
    getRun: (id: string) => apiFetch(`/payroll/runs/${id}`),
    generateAllPayslips: (runId: string) =>
      apiFetch(`/payroll/runs/${runId}/payslips/generate-all`, { method: 'POST', body: JSON.stringify({}), timeoutMs: 90_000 }),
    combinedPayslipsHtml: (runId: string) =>
      apiFetch(`/payroll/runs/${runId}/payslips/combined-html`, { timeoutMs: 90_000 }),
    clients: {
      list: () => apiFetch('/payroll/clients'),
      listImportSources: (source: 'CRM' | 'RECRUITMENT') =>
        apiFetch(`/payroll/clients/import-sources?source=${encodeURIComponent(source)}`, { timeoutMs: 45_000 }),
      create: (data: any) => apiFetch('/payroll/clients', { method: 'POST', body: JSON.stringify(data) }),
      update: (id: string, data: any) =>
        apiFetch(`/payroll/clients/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
      remove: (id: string) => apiFetch(`/payroll/clients/${id}`, { method: 'DELETE' }),
      bulkDelete: (ids: string[]) =>
        apiFetch('/payroll/clients/bulk-delete', {
          method: 'POST',
          body: JSON.stringify({ ids }),
          timeoutMs: 60_000,
        }),
      assignEmployees: (id: string, employeeIds: string[]) =>
        apiFetch(`/payroll/clients/${id}/assign-employees`, {
          method: 'POST',
          body: JSON.stringify({ employeeIds }),
        }),
      importCrm: (payload?: { source?: 'CRM' | 'RECRUITMENT'; externalIds?: string[] }) =>
        apiFetch('/payroll/clients/import-crm', {
          method: 'POST',
          body: JSON.stringify(payload || {}),
          timeoutMs: 90_000,
        }),
    },
    runPayroll: (
      period: string,
      force?: boolean,
      extra?: { runType?: string; bonusAmount?: number; employeeIds?: string[]; notes?: string; code?: string }
    ) =>
      apiFetch('/payroll/runs', {
        method: 'POST',
        body: JSON.stringify({ period, force, ...(extra || {}) }),
      }),
    markPaid: (id: string) => apiFetch(`/payroll/runs/${id}/mark-paid`, { method: 'POST' }),

    // PAY-11…24
    listHolds: (period?: string) =>
      apiFetch(`/payroll/holds${period ? `?period=${encodeURIComponent(period)}` : ''}`),
    createHold: (data: { employeeId: string; period: string; reason: string }) =>
      apiFetch('/payroll/holds', { method: 'POST', body: JSON.stringify(data) }),
    releaseHold: (id: string) => apiFetch(`/payroll/holds/${id}/release`, { method: 'POST' }),
    listLocks: () => apiFetch('/payroll/locks'),
    lockPeriod: (period: string) =>
      apiFetch('/payroll/locks/lock', { method: 'POST', body: JSON.stringify({ period }) }),
    unlockPeriod: (period: string, reason: string) =>
      apiFetch('/payroll/locks/unlock', { method: 'POST', body: JSON.stringify({ period, reason }) }),
    listAudit: (limit?: number) =>
      apiFetch(`/payroll/audit${limit ? `?limit=${limit}` : ''}`),
    runOffcycle: (data: {
      period: string
      runType?: string
      bonusAmount?: number
      employeeIds?: string[]
      notes?: string
    }) => apiFetch('/payroll/runs/offcycle', { method: 'POST', body: JSON.stringify(data) }),
    getVariance: (runId: string) => apiFetch(`/payroll/runs/${runId}/variance`),
    runStatutoryDue: (runId: string) => apiFetch(`/payroll/runs/${runId}/statutory-due`),
    runClientSheet: (runId: string) => apiFetch(`/payroll/runs/${runId}/client-sheet`),
    runChecks: (runId: string) => apiFetch(`/payroll/runs/${runId}/checks`),
    enginePacks: () => apiFetch('/payroll/engine/packs'),
    enginePreview: (data: any) => apiFetch('/payroll/engine/preview', { method: 'POST', body: JSON.stringify(data) }),
    getTemplate: () => apiFetch('/payroll/payslip-template'),
    upsertTemplate: (data: any) =>
      apiFetch('/payroll/payslip-template', { method: 'PUT', body: JSON.stringify(data) }),
    generatePayslip: (payslipId: string) =>
      apiFetch(`/payroll/payslips/${payslipId}/generate`, { method: 'POST' }),
    emailPayslip: (payslipId: string) =>
      apiFetch(`/payroll/payslips/${payslipId}/email`, { method: 'POST' }),
    exportBank: (runId: string, bank?: string) =>
      apiFetch(`/payroll/runs/${runId}/bank-file${bank ? `?bank=${encodeURIComponent(bank)}` : ''}`),
    exportPf: (runId: string) => apiFetch(`/payroll/runs/${runId}/pf-ecr`),
    exportEsic: (runId: string) => apiFetch(`/payroll/runs/${runId}/esic`),
    exportTally: (runId: string) => apiFetch(`/payroll/runs/${runId}/tally`),
    yearEndForms: (financialYear?: string) =>
      apiFetch(
        `/payroll/year-end-forms${financialYear ? `?financialYear=${encodeURIComponent(financialYear)}` : ''}`
      ),
    exitBenefits: (employeeId: string, params?: { lastWorkingDay?: string; leaveEncashDays?: number }) => {
      const q = new URLSearchParams()
      if (params?.lastWorkingDay) q.set('lastWorkingDay', params.lastWorkingDay)
      if (params?.leaveEncashDays != null) q.set('leaveEncashDays', String(params.leaveEncashDays))
      const qs = q.toString()
      return apiFetch(`/payroll/exit-benefits/${employeeId}${qs ? `?${qs}` : ''}`)
    },
    listFnf: () => apiFetch('/payroll/fnf'),
    createFnf: (data: any) => apiFetch('/payroll/fnf', { method: 'POST', body: JSON.stringify(data) }),
    approveFnf: (id: string) => apiFetch(`/payroll/fnf/${id}/approve`, { method: 'POST' }),

    // International packs (common workflows; params/docs change)
    listCountryPacks: () => apiFetch('/payroll/country-packs'),
    getCountryPack: (code: string) => apiFetch(`/payroll/country-packs/${encodeURIComponent(code)}`),
    createCountryPack: (data: {
      code: string
      name: string
      currency: string
      currencySymbol?: string
      cloneFrom?: string
      baseEngine?: string
      structureHint?: string
      documents?: any[]
      statutoryNotes?: string[]
    }) => apiFetch('/payroll/country-packs', { method: 'POST', body: JSON.stringify(data) }),
    deleteCountryPack: (id: string) =>
      apiFetch(`/payroll/country-packs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    autoSyncCountryPack: (code: string) =>
      apiFetch(`/payroll/country-packs/${encodeURIComponent(code)}/auto-sync`, { method: 'POST', body: JSON.stringify({}) }),
    createCountryPackFromDocument: async (form: FormData) => {
      const token = readHrmsToken()
      const base = resolveHrmsApiBase()
      let response: Response
      try {
        response = await fetch(`${base}/payroll/country-packs/from-document`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        })
      } catch {
        throw new Error(`Unable to reach HRMS backend at ${base}.`)
      }
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.message || 'Upload failed')
      return data
    },
    listPayrollDocuments: (params?: { employeeId?: string; countryCode?: string }) => {
      const q = new URLSearchParams()
      if (params?.employeeId) q.set('employeeId', params.employeeId)
      if (params?.countryCode) q.set('countryCode', params.countryCode)
      const qs = q.toString()
      return apiFetch(`/payroll/documents${qs ? `?${qs}` : ''}`)
    },
    upsertPayrollDocument: (data: any) =>
      apiFetch('/payroll/documents', { method: 'POST', body: JSON.stringify(data) }),
    employeeDocChecklist: (employeeId: string) =>
      apiFetch(`/payroll/employees/${employeeId}/doc-checklist`),
  },

  // ── Demo Data & Cameroon Setup ──
  demoData: {
    clear: () =>
      apiFetch('/demo-data/clear', {
        method: 'POST',
        body: JSON.stringify({}),
        timeoutMs: 60_000,
      }),
    loadCameroon: () =>
      apiFetch('/demo-data/load-cameroon', {
        method: 'POST',
        body: JSON.stringify({}),
        timeoutMs: 120_000,
      }),
  },

  // ── Interactive Tutorial Progress & Live Verification ──
  tutorial: {
    getProgress: (track = 'full-workflow') =>
      apiFetch(`/tutorial/progress?track=${encodeURIComponent(track)}`),
    saveProgress: (payload: {
      track?: string;
      lang?: 'en' | 'fr';
      currentStepId?: string | null;
      skippedSteps?: string[];
      dismissed?: boolean;
    }) => apiFetch('/tutorial/progress', { method: 'PUT', body: JSON.stringify(payload) }),
    verifyStep: (stepId: string, track = 'full-workflow') =>
      apiFetch(`/tutorial/verify/${encodeURIComponent(stepId)}`, {
        method: 'POST',
        body: JSON.stringify({ track }),
      }),
    reset: (track = 'full-workflow') =>
      apiFetch('/tutorial/reset', {
        method: 'POST',
        body: JSON.stringify({ track }),
      }),
  },
};
