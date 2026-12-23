'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Check, Minus, KeyRound, Shield, User } from 'lucide-react';
import { toast } from 'sonner';
import {
  DrawerFieldLabel,
  DrawerSectionCard,
  DrawerSelectDropdown,
  DRAWER_FORM_INPUT,
} from '../drawers/drawerFormUi';
import { DrawerFormShell, DrawerFormCancelButton } from '../drawers/DrawerFormShell';
import {
  createTeamMember,
  getRoles,
  getDepartments,
  getDepartmentReportingManagers,
  getAllTeamMembersForDirectory,
  getAllPermissions,
} from '../../lib/api/teamApi';
import type { Permission, Role, CreateMemberPayload, TeamMember } from '../../types/team';
import {
  filterReportingManagers,
  getRoleRankInDepartment,
  getRolesForDepartment,
  getMemberRoleId,
  pickDefaultManagerId,
  mergeReportingManagerLists,
  mergeRolesWithDepartmentEmbedded,
  type DepartmentWithRoles,
} from '../../lib/teamReporting';
import { startAsyncLoad } from '../../lib/asyncLoadGuard';
import {
  buildFallbackPermissionsMap,
  formatModuleLabel,
  mergePermissionMaps,
} from './permissionCatalog';
import { PeopleAccessSection } from './PeopleAccessSection';
import { isSuperAdminRoleName, peopleAccessFromRole } from '../../lib/peoplePermissions';
import { PermissionPicker } from './PermissionPicker';
import {
  CRM_ACCESS_GROUPS,
  MemberRoleAccessTabs,
  RECRUITMENT_ACCESS_GROUPS,
  type MemberAccessTab,
} from './MemberRoleAccessTabs';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const KNOWN_DOMAINS = [
  'gmail.com',
  'yahoo.com',
  'outlook.com',
  'hotmail.com',
  'icloud.com',
  'rediffmail.com',
  'mail.com',
  'live.com',
];

function levenshtein(a: string, b: string) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) =>
    Array(n + 1).fill(0).map((_, j) => (j === 0 ? i : 0))
  );

  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
    }
  }

  return dp[m][n];
}

function validateEmail(email: string) {
  const value = String(email || '').trim();

  if (!EMAIL_REGEX.test(value)) {
    return { valid: false, message: 'Invalid email format' };
  }

  const domain = value.split('@')[1]?.toLowerCase() || '';
  if (!KNOWN_DOMAINS.includes(domain)) {
    let best: string | null = null;
    let bestDist = Infinity;

    for (const known of KNOWN_DOMAINS) {
      const dist = levenshtein(domain, known);
      if (dist < bestDist) {
        bestDist = dist;
        best = known;
      }
    }

    if (bestDist <= 3 && best) {
      return { valid: false, message: `Did you mean @${best}?` };
    }
  }

  return { valid: true, message: 'Valid email' };
}

interface AddMemberDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (member?: TeamMember) => void;
}

const INITIAL_FORM_DATA: CreateMemberPayload = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  designation: '',
  location: '',
  departmentId: '',
  roleId: '',
  managerId: '',
  status: 'ACTIVE',
  generateCredentials: true,
  sendInvite: true,
  peopleAccess: { enabled: false, hrmsRole: 'EMPLOYEE', permissions: null },
};

export const AddMemberDrawer: React.FC<AddMemberDrawerProps> = ({ isOpen, onClose, onSuccess }) => {
  const [formData, setFormData] = useState<CreateMemberPayload>(INITIAL_FORM_DATA);

  const [roles, setRoles] = useState<Role[]>([]);
  const [departments, setDepartments] = useState<DepartmentWithRoles[]>([]);
  const [teamDirectory, setTeamDirectory] = useState<TeamMember[]>([]);
  const [reportingManagers, setReportingManagers] = useState<TeamMember[]>([]);
  const [loadingReporting, setLoadingReporting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [createdMember, setCreatedMember] = useState<TeamMember | null>(null);
  const [accessTab, setAccessTab] = useState<MemberAccessTab>('crm');
  const [peopleAccessTouched, setPeopleAccessTouched] = useState(false);
  const [permissionsByModule, setPermissionsByModule] = useState<Record<string, Permission[]>>(
    buildFallbackPermissionsMap(),
  );

  // Reset form when opening; parent may close without calling handleClose (e.g. onSuccess).
  useEffect(() => {
    if (!isOpen) return;
    setFormData({ ...INITIAL_FORM_DATA });
    setErrors({});
    setCreatedMember(null);
    setIsSubmitting(false);
    setAccessTab('crm');
    setPeopleAccessTouched(false);
    loadOptions();
  }, [isOpen]);

  const loadOptions = async () => {
    setLoadingOptions(true);
    try {
      const [rolesRes, deptsRes, directory, permissionsRes] = await Promise.all([
        getRoles(),
        getDepartments(),
        getAllTeamMembersForDirectory(),
        getAllPermissions(),
      ]);
      const departmentList = deptsRes.data || [];
      const mergedRoles = mergeRolesWithDepartmentEmbedded(rolesRes.data || [], departmentList);

      setRoles(mergedRoles);
      setDepartments(departmentList);
      setTeamDirectory(directory);
      setPermissionsByModule(mergePermissionMaps(permissionsRes.data || {}));
      setReportingManagers([]);
    } catch (error: any) {
      toast.error('Failed to load options');
    } finally {
      setLoadingOptions(false);
    }
  };

  // Generate loginId preview
  const loginIdPreview = formData.firstName && formData.lastName
    ? `${formData.firstName.toLowerCase().replace(/[^a-z0-9]/g, '')}.${formData.lastName.toLowerCase().replace(/[^a-z0-9]/g, '')}@hryantra`
    : '';

  const availableRoles = useMemo(
    () => getRolesForDepartment(formData.departmentId, departments, roles),
    [formData.departmentId, departments, roles],
  );

  // Get selected role (includes rank from department config)
  const selectedRole =
    availableRoles.find((r) => String(r.id) === String(formData.roleId)) ||
    roles.find((r) => String(r.id) === String(formData.roleId));
  const selectedIsSuperAdmin = isSuperAdminRoleName(selectedRole?.roleName);

  useEffect(() => {
    if (loadingOptions) return;
    if (!formData.departmentId) {
      setReportingManagers([]);
      setLoadingReporting(false);
      return;
    }
    if (
      formData.roleId &&
      availableRoles.length > 0 &&
      !availableRoles.some((r) => String(r.id) === String(formData.roleId))
    ) {
      setFormData((prev) => ({ ...prev, roleId: '', managerId: '' }));
      setReportingManagers([]);
      setLoadingReporting(false);
      return;
    }
    if (!formData.roleId) {
      setReportingManagers([]);
      setLoadingReporting(false);
      return;
    }

    const load = startAsyncLoad(setLoadingReporting);
    const memberRank = selectedRole?.rank ?? null;

    const applyList = (list: TeamMember[], defaultId?: string) => {
      if (!load.isActive()) return;
      setReportingManagers(list);
      const resolvedDefault = defaultId || pickDefaultManagerId(list, formData.managerId);
      if (resolvedDefault) {
        setFormData((prev) => ({
          ...prev,
          managerId:
            prev.managerId && list.some((m) => m.id === prev.managerId)
              ? prev.managerId
              : resolvedDefault,
        }));
      }
    };

    const clientFallback = async () => {
      let directory = teamDirectory;
      if (!directory.length) {
        directory = await getAllTeamMembersForDirectory();
        if (load.isActive()) setTeamDirectory(directory);
      }
      return filterReportingManagers({
        managers: directory,
        departmentId: formData.departmentId,
        roleId: formData.roleId,
        departments,
        memberRank,
        departmentRoleOptions: availableRoles,
      });
    };

    getDepartmentReportingManagers(formData.departmentId, formData.roleId)
      .then(async (res) => {
        if (!load.isActive()) return;
        const apiList = res.data || [];
        const fallback = await clientFallback();
        const list = mergeReportingManagerLists(apiList, fallback);
        applyList(list, res.defaultManagerId || pickDefaultManagerId(list));
      })
      .catch(async () => {
        if (!load.isActive()) return;
        try {
          applyList(await clientFallback());
        } catch {
          if (load.isActive()) setReportingManagers([]);
        }
      })
      .finally(() => {
        load.finish();
      });

    return () => {
      load.abort();
    };
  }, [
    loadingOptions,
    formData.departmentId,
    formData.roleId,
    availableRoles,
    departments,
    teamDirectory,
    selectedRole?.rank,
  ]);

  // Get modules from role permissions
  const getModules = () => {
    if (!selectedRole || !('rolePermissions' in selectedRole)) return [];
    const roleWithPerms = selectedRole as any;
    if (!roleWithPerms.rolePermissions) return [];
    const modules = new Set<string>();
    roleWithPerms.rolePermissions.forEach((rp: any) => {
      if (rp.permission?.module) {
        modules.add(rp.permission.module);
      }
    });
    return Array.from(modules).sort();
  };

  const modules = getModules();
  const selectedPermissionIds = useMemo(() => {
    const ids = new Set<string>();
    const roleWithPerms = selectedRole as Role | undefined;
    for (const row of roleWithPerms?.rolePermissions || []) {
      const permission = row.permission;
      if (!permission) continue;
      const match = Object.values(permissionsByModule)
        .flat()
        .find(
          (item) =>
            item.id === permission.id ||
            item.permissionName === permission.permissionName ||
            item.id === permission.permissionName,
        );
      ids.add(String(match?.id || permission.id || permission.permissionName));
    }
    return ids;
  }, [selectedRole, permissionsByModule]);

  const handleChange = (field: keyof CreateMemberPayload, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const newErrors = { ...prev };
        delete newErrors[field];
        return newErrors;
      });
    }
  };

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.firstName.trim()) newErrors.firstName = 'First name is required';
    if (!formData.lastName.trim()) newErrors.lastName = 'Last name is required';
    if (!formData.email.trim()) {
      newErrors.email = 'Email is required';
    } else {
      const result = validateEmail(formData.email);
      if (!result.valid) {
        newErrors.email = result.message;
      }
    }
    if (!formData.roleId) newErrors.roleId = 'Role is required';

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!validate()) return;

    setIsSubmitting(true);
    try {
      const payload: CreateMemberPayload = {
        ...formData,
        departmentId: formData.departmentId || undefined,
        managerId: formData.managerId || undefined,
        phone: formData.phone || undefined,
        designation: formData.designation || undefined,
        location: formData.location || undefined,
        peopleAccess: selectedIsSuperAdmin
          ? { enabled: true, hrmsRole: 'ADMIN' }
          : peopleAccessTouched
            ? formData.peopleAccess || { enabled: false, hrmsRole: null, permissions: null }
            : peopleAccessFromRole(selectedRole),
      };

      const response = await createTeamMember(payload);
      const member = response.data as TeamMember;
      setCreatedMember(member);
      toast.success(
        member?.credentialData?.loginId
          ? 'Team member created and credentials generated successfully'
          : 'Team member created successfully'
      );
      onSuccess(member);
    } catch (error: any) {
      const errorMessage = error?.message || 'Failed to create team member';
      if (errorMessage.toLowerCase().includes('email')) {
        setErrors({ email: errorMessage });
      } else {
        toast.error(errorMessage);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    setFormData({ ...INITIAL_FORM_DATA });
    setErrors({});
    setCreatedMember(null);
    setIsSubmitting(false);
    onClose();
  };

  return (
    <DrawerFormShell
      isOpen={isOpen}
      onClose={handleClose}
      title="Add Team Member"
      subtitle="Invite someone and set their role and access"
      headerIcon={User}
      guardUnsaved={!createdMember}
      zBackdrop={200}
      zPanel={210}
      footer={
        <>
          <DrawerFormCancelButton>
            {createdMember?.credentialData ? 'Close' : 'Cancel'}
          </DrawerFormCancelButton>
          {createdMember?.credentialData ? (
            <DrawerFormCancelButton className="rounded-xl bg-green-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-green-700">
              Done
            </DrawerFormCancelButton>
          ) : (
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={
                isSubmitting ||
                !formData.firstName.trim() ||
                !formData.lastName.trim() ||
                !formData.email.trim() ||
                !validateEmail(formData.email).valid ||
                !formData.roleId
              }
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <div className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Creating...
                </>
              ) : (
                'Create Member'
              )}
            </button>
          )}
        </>
      }
    >
              <DrawerSectionCard title="Basic Information" subtitle="Name and contact details" icon={User} accent="blue">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <DrawerFieldLabel label="First Name" required />
                    <input
                      type="text"
                      value={formData.firstName}
                      onChange={(e) => handleChange('firstName', e.target.value)}
                      className={`${DRAWER_FORM_INPUT} ${errors.firstName ? 'border-red-300' : ''}`}
                      placeholder="John"
                    />
                    {errors.firstName && <p className="text-xs text-red-600">{errors.firstName}</p>}
                  </div>
                  <div>
                    <DrawerFieldLabel label="Last Name" required />
                    <input
                      type="text"
                      value={formData.lastName}
                      onChange={(e) => handleChange('lastName', e.target.value)}
                      className={`${DRAWER_FORM_INPUT} ${errors.lastName ? 'border-red-300' : ''}`}
                      placeholder="Doe"
                    />
                    {errors.lastName && <p className="text-xs text-red-600">{errors.lastName}</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <DrawerFieldLabel label="Work Email" required />
                    <input
                      type="email"
                      value={formData.email}
                      onChange={(e) => handleChange('email', e.target.value)}
                      onBlur={() => {
                        if (!formData.email.trim()) {
                          setErrors((prev) => ({ ...prev, email: 'Email is required' }));
                          return;
                        }
                        const result = validateEmail(formData.email);
                        if (!result.valid) {
                          setErrors((prev) => ({ ...prev, email: result.message }));
                        }
                      }}
                      className={`${DRAWER_FORM_INPUT} ${errors.email ? 'border-red-300' : ''}`}
                      placeholder="john.doe@company.com"
                    />
                    {errors.email && <p className="text-xs text-red-600">{errors.email}</p>}
                  </div>
                  <div>
                    <DrawerFieldLabel label="Phone" />
                    <input
                      type="tel"
                      value={formData.phone}
                      onChange={(e) => handleChange('phone', e.target.value)}
                      className={DRAWER_FORM_INPUT}
                      placeholder="+1 234 567 8900"
                    />
                  </div>
                  <div>
                    <DrawerFieldLabel label="Designation" />
                    <input
                      type="text"
                      value={formData.designation}
                      onChange={(e) => handleChange('designation', e.target.value)}
                      className={DRAWER_FORM_INPUT}
                      placeholder="Senior Recruiter"
                    />
                  </div>
                </div>
              </DrawerSectionCard>

              <DrawerSectionCard title="Role & Access" subtitle="Department, role, reporting line, and CRM, Recruitment, and HRMS permissions" icon={Shield} accent="violet" allowSticky>
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <DrawerFieldLabel label="Department" />
                    <select
                      value={formData.departmentId || ''}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          departmentId: e.target.value || '',
                          roleId: '',
                          managerId: '',
                          peopleAccess: peopleAccessTouched
                            ? prev.peopleAccess
                            : { enabled: false, hrmsRole: null, permissions: null },
                        }))
                      }
                      className={DRAWER_FORM_INPUT}
                      disabled={loadingOptions}
                    >
                      <option value="">Select department</option>
                      {departments.map((dept) => (
                        <option key={dept.id} value={dept.id}>
                          {dept.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <DrawerFieldLabel label="Department Role" required />
                    <select
                      value={formData.roleId}
                      onChange={(e) => {
                        const nextRoleId = e.target.value;
                        const nextRole =
                          availableRoles.find((r) => String(r.id) === String(nextRoleId)) ||
                          roles.find((r) => String(r.id) === String(nextRoleId));
                        setFormData((prev) => ({
                          ...prev,
                          roleId: nextRoleId,
                          managerId: '',
                          peopleAccess: peopleAccessTouched
                            ? prev.peopleAccess
                            : peopleAccessFromRole(nextRole),
                        }));
                      }}
                      className={`${DRAWER_FORM_INPUT} ${errors.roleId ? 'border-red-300' : ''}`}
                      disabled={loadingOptions || !formData.departmentId}
                    >
                      <option value="">
                        {formData.departmentId ? 'Select role' : 'Select department first'}
                      </option>
                      {availableRoles.map((role) => (
                        <option key={role.id} value={role.id}>
                          {role.roleName}
                          {'rank' in role && role.rank != null ? ` (Rank ${role.rank})` : ''}
                        </option>
                      ))}
                    </select>
                    {errors.roleId && <p className="text-xs text-red-600">{errors.roleId}</p>}
                  </div>
                  <div className="md:col-span-2">
                    <DrawerFieldLabel label="Reports To" />
                    <select
                      value={formData.managerId || ''}
                      onChange={(e) => handleChange('managerId', e.target.value || '')}
                      className={DRAWER_FORM_INPUT}
                      disabled={loadingOptions || loadingReporting || !formData.roleId}
                    >
                      <option value="">
                        {formData.roleId ? 'Select manager' : 'Select role first'}
                      </option>
                      {reportingManagers.map((mgr) => {
                        const mgrRank = getRoleRankInDepartment(
                          formData.departmentId,
                          getMemberRoleId(mgr),
                          departments,
                          mgr.role?.roleName,
                        );
                        return (
                          <option key={mgr.id} value={mgr.id}>
                            {mgr.firstName} {mgr.lastName}
                            {mgr.role?.roleName ? ` — ${mgr.role.roleName}` : ''}
                            {mgrRank != null ? ` (Rank ${mgrRank})` : ''}
                          </option>
                        );
                      })}
                    </select>
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Higher rank only. Super Admin stays available if no one else qualifies yet.
                    </p>
                  </div>
                  <div>
                    <DrawerFieldLabel label="Location" />
                    <input
                      type="text"
                      value={formData.location}
                      onChange={(e) => handleChange('location', e.target.value)}
                      className={DRAWER_FORM_INPUT}
                      placeholder="New York, USA"
                    />
                  </div>
                  <div>
                    <DrawerFieldLabel label="Status" />
                    <select
                      value={formData.status}
                      onChange={(e) => handleChange('status', e.target.value)}
                      className={DRAWER_FORM_INPUT}
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>
                  </div>
                  </div>

                  <MemberRoleAccessTabs tab={accessTab} onTabChange={setAccessTab}>
                    {accessTab === 'hrms' ? (
                      <PeopleAccessSection
                        embedded
                        crmRoleName={selectedRole?.roleName}
                        value={
                          peopleAccessTouched || selectedIsSuperAdmin
                            ? formData.peopleAccess
                            : peopleAccessFromRole(selectedRole)
                        }
                        disabled={isSubmitting}
                        onChange={(peopleAccess) => {
                          setPeopleAccessTouched(true);
                          setFormData((prev) => ({ ...prev, peopleAccess }));
                        }}
                      />
                    ) : !formData.roleId ? (
                      <p className="text-sm text-slate-500">Select a department role to see these permissions.</p>
                    ) : selectedIsSuperAdmin ? (
                      <p className="text-sm text-slate-600">
                        Super Admin always has full {accessTab === 'crm' ? 'CRM' : 'Recruitment'} access.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[11px] text-slate-500">
                          These ticks come from the selected department role. Adjust them later from Edit Member.
                        </p>
                        <PermissionPicker
                          permissionsByModule={permissionsByModule}
                          selectedIds={selectedPermissionIds}
                          onToggle={() => undefined}
                          onModuleSelectAll={() => undefined}
                          disabled
                          flush
                          dense
                          showDashboardLevel={accessTab === 'crm'}
                          visibleGroups={
                            accessTab === 'recruitment' ? RECRUITMENT_ACCESS_GROUPS : CRM_ACCESS_GROUPS
                          }
                        />
                      </div>
                    )}
                  </MemberRoleAccessTabs>
                </div>
              </DrawerSectionCard>

              <DrawerSectionCard title="Login Credentials" subtitle="Auto-generate login access" icon={KeyRound} accent="sky">
                <div className="space-y-4">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.generateCredentials}
                      onChange={(e) => handleChange('generateCredentials', e.target.checked)}
                      className="size-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    <span className="text-sm font-medium text-slate-700">Generate login credentials</span>
                  </label>

                  {formData.generateCredentials && (
                    <div className="space-y-4 pl-7">
                      <div>
                        <DrawerFieldLabel label="Login ID" />
                        <div className={`${DRAWER_FORM_INPUT} bg-slate-50 font-mono text-slate-600`}>
                          {loginIdPreview || 'Will be generated automatically'}
                        </div>
                      </div>

                      {selectedRole && modules.length > 0 && (
                        <div className="space-y-2">
                          <DrawerFieldLabel label="Portal Access" />
                          <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                            {modules.map((module) => (
                              <div key={module} className="flex items-center gap-2 text-sm text-slate-700">
                                <Check size={14} className="text-green-600" />
                                <span>{formatModuleLabel(module)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formData.sendInvite}
                          onChange={(e) => handleChange('sendInvite', e.target.checked)}
                          className="size-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="text-sm font-medium text-slate-700">Send invite email</span>
                      </label>
                    </div>
                  )}

                  {formData.generateCredentials && (
                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
                      <p className="text-xs text-amber-800">
                        User will be required to set a new password on first login.
                      </p>
                    </div>
                  )}
                </div>
              </DrawerSectionCard>

              {createdMember?.credentialData ? (
                <DrawerSectionCard title="Generated Credentials" subtitle="Share securely with the new member" icon={KeyRound} accent="emerald">
                  <div className="rounded-2xl border border-green-200 bg-green-50 p-4 space-y-4">
                    <p className="text-sm font-medium text-green-900">
                      Credentials created for {createdMember.firstName} {createdMember.lastName}
                    </p>
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs font-semibold text-green-900/80">Login ID</label>
                        <div className="mt-1 rounded-lg border border-green-200 bg-white px-3 py-2 text-sm font-mono text-slate-800">
                          {createdMember.credentialData.loginId}
                        </div>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-green-900/80">Temporary Password</label>
                        <div className="mt-1 rounded-lg border border-green-200 bg-white px-3 py-2 text-sm font-mono text-slate-800">
                          {createdMember.credentialData.tempPassword}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(
                            `Login ID: ${createdMember.credentialData?.loginId}\nTemporary Password: ${createdMember.credentialData?.tempPassword}`
                          );
                          toast.success('Credentials copied');
                        }}
                        className="px-4 py-2 text-sm font-medium text-green-900 bg-white border border-green-200 rounded-lg hover:bg-green-100 transition-colors"
                      >
                        Copy Credentials
                      </button>
                    </div>
                  </div>
                </DrawerSectionCard>
              ) : null}
    </DrawerFormShell>
  );
};
