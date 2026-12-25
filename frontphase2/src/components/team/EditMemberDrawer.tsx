'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Trash2, User, Shield } from 'lucide-react';
import { toast } from 'sonner';
import useSWR from 'swr';
import {
  DrawerFieldLabel,
  DrawerSectionCard,
  DRAWER_FORM_INPUT,
} from '../drawers/drawerFormUi';
import { DrawerFormShell, DrawerFormCancelButton } from '../drawers/DrawerFormShell';
import {
  updateTeamMember,
  getRoles,
  getDepartments,
  getDepartmentReportingManagers,
  getAllTeamMembersForDirectory,
  getTeamMemberById,
  deleteTeamMember,
  getAllPermissions,
  getMemberPermissions,
  updateMemberPermissions,
  updateRole,
} from '../../lib/api/teamApi';
import { requestConfirm } from '../../lib/appDialog';
import type {
  TeamMember,
  Role,
  UpdateMemberPayload,
  UserStatus,
  Permission,
  SystemRole,
  RoleCompanyAccess,
} from '../../types/team';
import { emptyRoleCompanyAccess } from '../../types/team';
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
import { PermissionPicker, selectedSetHasSwitchCompanies, companyAccessHasPicks } from './PermissionPicker';
import {
  buildFallbackPermissionsMap,
  mergePermissionMaps,
  permissionIdsForGroups,
} from './permissionCatalog';
import { PeopleAccessSection } from './PeopleAccessSection';
import {
  defaultPeoplePermissionsForRole,
  isSuperAdminRoleName,
  peopleAccessFromRole,
} from '../../lib/peoplePermissions';
import {
  CRM_ACCESS_GROUPS,
  MemberRoleAccessTabs,
  RECRUITMENT_ACCESS_GROUPS,
  RoleTabSelectBox,
  type MemberAccessTab,
} from './MemberRoleAccessTabs';

/** Map API permission ids/names onto the catalog ids used by PermissionPicker checkboxes. */
function normalizeSelectedPermissionIds(
  selectedIds: Iterable<string> | null | undefined,
  selectedNames: Iterable<string> | null | undefined,
  permissionsByModule: Record<string, Permission[]>,
): Set<string> {
  const all = Object.values(permissionsByModule || {}).flat();
  const byId = new Map(all.map((permission) => [String(permission.id), permission]));
  const byName = new Map(
    all.map((permission) => [String(permission.permissionName || '').trim(), permission]),
  );
  const next = new Set<string>();

  for (const raw of selectedIds || []) {
    const key = String(raw || '').trim();
    if (!key) continue;
    if (byId.has(key)) {
      next.add(key);
      continue;
    }
    const byPermissionName = byName.get(key);
    if (byPermissionName?.id) next.add(String(byPermissionName.id));
  }

  for (const raw of selectedNames || []) {
    const key = String(raw || '').trim();
    if (!key || key === 'all') continue;
    const byPermissionName = byName.get(key);
    if (byPermissionName?.id) {
      next.add(String(byPermissionName.id));
      continue;
    }
    if (byId.has(key)) next.add(key);
  }

  return next;
}

function companyAccessFromRole(role?: SystemRole | Role | null): RoleCompanyAccess {
  if (!role?.companyAccess) return emptyRoleCompanyAccess();
  return {
    crm: [...(role.companyAccess.crm || [])],
    recruitment: [...(role.companyAccess.recruitment || [])],
  };
}

function selectedIdsFromRole(
  role: SystemRole | Role | null | undefined,
  permissionsByModule: Record<string, Permission[]>,
): Set<string> {
  const ids: string[] = [];
  const names: string[] = [];
  const rolePerms = (role as SystemRole | undefined)?.rolePermissions || [];
  rolePerms.forEach((rp) => {
    if (rp.permission?.id) ids.push(String(rp.permission.id));
    if (rp.permission?.permissionName) names.push(String(rp.permission.permissionName));
  });
  return normalizeSelectedPermissionIds(ids, names, permissionsByModule);
}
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

interface EditMemberDrawerProps {
  isOpen: boolean;
  member: TeamMember;
  onClose: () => void;
  onSuccess: (member?: TeamMember) => void;
}

export const EditMemberDrawer: React.FC<EditMemberDrawerProps> = ({ isOpen, member, onClose, onSuccess }) => {
  const memberId = String(member?.id || '').trim();

  const [formData, setFormData] = useState<UpdateMemberPayload>({
    firstName: member.firstName || '',
    lastName: member.lastName || '',
    email: member.email || '',
    phone: member.phone || '',
    designation: member.designation || '',
    location: member.location || '',
    departmentId: member.department?.id || '',
    roleId: member.role?.id || '',
    managerId: member.manager?.id || '',
    status: member.status || 'ACTIVE',
    peopleAccess: member.peopleAccess || { enabled: false, hrmsRole: 'EMPLOYEE', permissions: null },
  });

  const [departments, setDepartments] = useState<DepartmentWithRoles[]>([]);
  const [loadingDepartments, setLoadingDepartments] = useState(false);
  const [teamDirectory, setTeamDirectory] = useState<TeamMember[]>([]);
  const [reportingManagers, setReportingManagers] = useState<TeamMember[]>([]);
  const [loadingReporting, setLoadingReporting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [roleChanged, setRoleChanged] = useState(false);
  const [selectedPermissions, setSelectedPermissions] = useState<Set<string>>(new Set());
  const [companyAccess, setCompanyAccess] = useState<RoleCompanyAccess>(emptyRoleCompanyAccess());
  const [overrideCount, setOverrideCount] = useState(0);
  const [permissionsLoading, setPermissionsLoading] = useState(false);
  const [memberIsSuperAdmin, setMemberIsSuperAdmin] = useState(false);
  const [permissionsHydratedFor, setPermissionsHydratedFor] = useState('');
  const [peopleAccessDirty, setPeopleAccessDirty] = useState(false);
  const [peopleAccessKnown, setPeopleAccessKnown] = useState(Boolean(member.peopleAccess));
  const [accessTab, setAccessTab] = useState<MemberAccessTab>('crm');
  const [revealedTabs, setRevealedTabs] = useState({ crm: false, recruitment: false, hrms: false });

  // Same shared catalog as Roles tab — avoids slow re-fetch and keeps permission ids aligned.
  const fetchRolesAndPermissions = useCallback(async () => {
    const [rolesRes, permsRes] = await Promise.all([getRoles(), getAllPermissions()]);
    return {
      roles: rolesRes.data || [],
      permissions: mergePermissionMaps(permsRes.data || {}),
    };
  }, []);

  const { data: catalogData, isLoading: catalogLoading } = useSWR(
    isOpen ? 'team:roles:permissions' : null,
    fetchRolesAndPermissions,
    {
      revalidateOnFocus: false,
      dedupingInterval: 60_000,
      shouldRetryOnError: true,
      errorRetryCount: 2,
      onError: (error) => {
        toast.error((error as Error)?.message || 'Failed to load permissions catalog');
      },
    },
  );

  const roles = useMemo(
    () => mergeRolesWithDepartmentEmbedded(catalogData?.roles || [], departments),
    [catalogData?.roles, departments],
  );

  const permissionsByModule = useMemo(
    () =>
      mergePermissionMaps(
        catalogData?.permissions && Object.keys(catalogData.permissions).length > 0
          ? catalogData.permissions
          : buildFallbackPermissionsMap(),
      ),
    [catalogData?.permissions],
  );

  const loadingOptions = catalogLoading && !catalogData;

  // Form basics + departments (soft-fail so drawer still opens).
  useEffect(() => {
    if (!isOpen || !memberId) return;
    let cancelled = false;

    setFormData({
      firstName: member.firstName || '',
      lastName: member.lastName || '',
      email: member.email || '',
      phone: member.phone || '',
      designation: member.designation || '',
      location: member.location || '',
      departmentId: member.department?.id || '',
      roleId: getMemberRoleId(member) || '',
      managerId: member.manager?.id || member.managerRelation?.id || '',
      status: member.status || 'ACTIVE',
      peopleAccess: member.peopleAccess || { enabled: false, hrmsRole: 'EMPLOYEE', permissions: null },
    });
    setRoleChanged(false);
    setPeopleAccessDirty(false);
    setPeopleAccessKnown(Boolean(member.peopleAccess));
    setAccessTab('crm');
    setRevealedTabs({ crm: false, recruitment: false, hrms: false });
    setPermissionsHydratedFor('');
    setSelectedPermissions(new Set());
    setCompanyAccess(emptyRoleCompanyAccess());
    setOverrideCount(0);

    setLoadingDepartments(true);
    void getDepartments()
      .then((deptsRes) => {
        if (!cancelled) setDepartments((deptsRes.data || []) as DepartmentWithRoles[]);
      })
      .catch(() => {
        if (!cancelled) setDepartments([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDepartments(false);
      });

    void getTeamMemberById(memberId)
      .then((detailRes) => {
        if (cancelled) return;
        const detail = (detailRes as { data?: TeamMember })?.data;
        if (!detail?.peopleAccess) return;
        setPeopleAccessKnown(true);
        setFormData((prev) => ({ ...prev, peopleAccess: detail.peopleAccess || undefined }));
      })
      .catch(() => {
        /* list payload is enough when detail is briefly unavailable */
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, memberId]);

  // Hydrate ticks the same way as Roles tab (role.rolePermissions), then overlay member effective grants.
  useEffect(() => {
    if (!isOpen || !memberId || !catalogData) return;
    if (permissionsHydratedFor === memberId) return;

    let cancelled = false;
    setPermissionsLoading(true);

    void (async () => {
      const roleId = getMemberRoleId(member) || '';
      const role =
        (roles.find((item) => String(item.id) === String(roleId)) as SystemRole | undefined) || null;
      const roleSelected = selectedIdsFromRole(role, permissionsByModule);
      const roleCompany = companyAccessFromRole(role);
      let detailOk = false;
      let fromApi = new Set<string>();

      try {
        const detailRes = await getMemberPermissions(memberId);
        if (cancelled) return;
        detailOk = true;
        const detail = detailRes.data;
        setMemberIsSuperAdmin(Boolean(detail?.isSuperAdmin));
        setOverrideCount(Number(detail?.overrideCount || 0));
        fromApi = normalizeSelectedPermissionIds(
          detail?.effectivePermissionIds,
          detail?.effectivePermissionNames,
          permissionsByModule,
        );
        setSelectedPermissions(fromApi.size > 0 ? fromApi : roleSelected);
        setCompanyAccess(roleCompany);
      } catch {
        if (cancelled) return;
        setMemberIsSuperAdmin(false);
        setOverrideCount(0);
        setSelectedPermissions(roleSelected);
        setCompanyAccess(roleCompany);
      } finally {
        if (!cancelled) {
          setPermissionsLoading(false);
          // Wait until we have role ticks or a successful member permissions response.
          if (detailOk || roleSelected.size > 0 || roles.length > 0) {
            setPermissionsHydratedFor(memberId);
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, memberId, catalogData, permissionsByModule, roles, member, permissionsHydratedFor]);

  const availableRoles = useMemo(
    () => getRolesForDepartment(formData.departmentId, departments, roles),
    [formData.departmentId, departments, roles],
  );

  const selectedRole =
    (availableRoles.find((r) => String(r.id) === String(formData.roleId)) ||
      roles.find((r) => String(r.id) === String(formData.roleId))) as SystemRole | undefined;
  const selectedIsSuperAdmin =
    memberIsSuperAdmin || isSuperAdminRoleName(selectedRole?.roleName);

  const effectivePermissions = permissionsByModule;

  const seedPermissionsFromRole = (role?: SystemRole | null) => {
    setSelectedPermissions(selectedIdsFromRole(role, effectivePermissions));
    setCompanyAccess(companyAccessFromRole(role));
    setOverrideCount(0);
  };

  const handlePermissionToggle = (permissionId: string) => {
    if (memberIsSuperAdmin) return;
    setSelectedPermissions((prev) => {
      const next = new Set(prev);
      if (next.has(permissionId)) next.delete(permissionId);
      else next.add(permissionId);
      return next;
    });
  };

  const handleModuleSelectAll = (module: string) => {
    if (memberIsSuperAdmin) return;
    const modulePermissions = effectivePermissions[module] || [];
    setSelectedPermissions((prev) => {
      const next = new Set(prev);
      const allSelected = modulePermissions.every((p) => next.has(p.id));
      modulePermissions.forEach((p) => {
        if (allSelected) next.delete(p.id);
        else next.add(p.id);
      });
      return next;
    });
  };

  const groupIds = (groups: string[]) => permissionIdsForGroups(effectivePermissions, groups);
  const groupFullySelected = (groups: string[]) => {
    const ids = groupIds(groups);
    return ids.length > 0 && ids.every((id) => selectedPermissions.has(id));
  };
  const groupAnySelected = (groups: string[]) => groupIds(groups).some((id) => selectedPermissions.has(id));
  const setGroupSelected = (groups: string[], selected: boolean) => {
    if (memberIsSuperAdmin) return;
    const ids = groupIds(groups);
    setSelectedPermissions((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => {
        if (selected) next.add(id);
        else next.delete(id);
      });
      return next;
    });
  };
  const setHrmsSelected = (selected: boolean) => {
    if (selectedIsSuperAdmin) return;
    setPeopleAccessDirty(true);
    setPeopleAccessKnown(true);
    setFormData((prev) => ({
      ...prev,
      peopleAccess: selected
        ? {
            enabled: true,
            hrmsRole: 'ADMIN',
            permissions: defaultPeoplePermissionsForRole('ADMIN'),
            fromRole: false,
          }
        : { enabled: false, hrmsRole: null, permissions: null, fromRole: false },
    }));
  };

  useEffect(() => {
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
        excludeMemberId: member.id,
        memberRank,
        departmentRoleOptions: availableRoles,
      });
    };

    getDepartmentReportingManagers(formData.departmentId, formData.roleId, member.id)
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
    formData.departmentId,
    formData.roleId,
    availableRoles,
    departments,
    teamDirectory,
    member.id,
    selectedRole?.rank,
  ]);

  const handleChange = (field: keyof UpdateMemberPayload, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (field === 'roleId') {
      setRoleChanged(value !== (member.role?.id || ''));
    }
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

    if (!formData.firstName?.trim()) newErrors.firstName = 'First name is required';
    if (!formData.lastName?.trim()) newErrors.lastName = 'Last name is required';
    if (!formData.email?.trim()) {
      newErrors.email = 'Email is required';
    } else {
      const result = validateEmail(formData.email);
      if (!result.valid) {
        newErrors.email = result.message;
      }
    }
    if (!formData.roleId) newErrors.roleId = 'Role is required';
    if (!memberIsSuperAdmin && selectedPermissions.size === 0) {
      newErrors.permissions = 'At least one permission is required';
      setAccessTab('crm');
    }
    if (
      !memberIsSuperAdmin &&
      selectedSetHasSwitchCompanies(selectedPermissions, effectivePermissions) &&
      !companyAccessHasPicks(companyAccess)
    ) {
      newErrors.permissions =
        'Switch companies needs at least one CRM or Recruitment organization ticked below it';
      setAccessTab('crm');
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!validate()) return;

    setIsSubmitting(true);
    try {
      // Build payload - always include all fields so backend can clear them if needed
      const payload: UpdateMemberPayload = {
        firstName: (formData.firstName || '').trim(),
        lastName: (formData.lastName || '').trim(),
        email: (formData.email || '').trim(),
        status: formData.status,
        phone: formData.phone?.trim() || undefined,
        designation: formData.designation?.trim() || undefined,
        location: formData.location?.trim() || undefined,
        departmentId: formData.departmentId || undefined,
        roleId: formData.roleId || undefined,
        managerId: formData.managerId || undefined,
        ...(selectedIsSuperAdmin
          ? { peopleAccess: { enabled: true, hrmsRole: 'ADMIN' as const } }
          : peopleAccessDirty || peopleAccessKnown
            ? {
                peopleAccess: formData.peopleAccess || {
                  enabled: false,
                  hrmsRole: null,
                  permissions: null,
                },
              }
            : {}),
      };

      console.log('📝 Updating team member:', member.id, payload);
      const result = await updateTeamMember(member.id, payload);
      if (!memberIsSuperAdmin) {
        await updateMemberPermissions(member.id, Array.from(selectedPermissions));
        if (
          formData.roleId &&
          selectedSetHasSwitchCompanies(selectedPermissions, effectivePermissions)
        ) {
          try {
            await updateRole(formData.roleId, { companyAccess });
          } catch {
            /* organization access is role-scoped; member permissions still saved */
          }
        }
      }
      console.log('✅ Update result:', result);
      toast.success('Team member updated successfully');
      onSuccess((result as any)?.data || member);
      handleClose();
    } catch (error: any) {
      const errorMessage = error?.message || 'Failed to update team member';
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
    setErrors({});
    setRoleChanged(false);
    onClose();
  };

  const handleDelete = async () => {
    if (!(await requestConfirm(`Are you sure you want to permanently delete ${member.firstName} ${member.lastName}? This action cannot be undone and will remove all associated data.`))) {
      return;
    }
    try {
      setIsSubmitting(true);
      await deleteTeamMember(member.id);
      toast.success('Team member deleted successfully');
      onSuccess();
      handleClose();
    } catch (error: any) {
      toast.error(error.message || 'Failed to delete team member');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <DrawerFormShell
      isOpen={isOpen}
      onClose={handleClose}
      title="Edit Team Member"
      subtitle={`${member.firstName} ${member.lastName}`}
      headerIcon={User}
      zBackdrop={200}
      zPanel={210}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void handleDelete()}
            disabled={isSubmitting}
            className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Trash2 size={16} />
            Delete Member
          </button>
          <div className="flex items-center gap-3">
            <DrawerFormCancelButton />
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={isSubmitting}
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <div className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Saving...
                </>
              ) : (
                'Save Changes'
              )}
            </button>
          </div>
        </div>
      }
    >
              <DrawerSectionCard title="Basic Information" subtitle="Name and contact details" icon={User} accent="blue">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <DrawerFieldLabel label="First Name" required />
                    <input
                      type="text"
                      value={formData.firstName || ''}
                      onChange={(e) => handleChange('firstName', e.target.value)}
                      className={`${DRAWER_FORM_INPUT} ${errors.firstName ? 'border-red-300' : ''}`}
                    />
                    {errors.firstName && <p className="text-xs text-red-600">{errors.firstName}</p>}
                  </div>
                  <div>
                    <DrawerFieldLabel label="Last Name" required />
                    <input
                      type="text"
                      value={formData.lastName || ''}
                      onChange={(e) => handleChange('lastName', e.target.value)}
                      className={`${DRAWER_FORM_INPUT} ${errors.lastName ? 'border-red-300' : ''}`}
                    />
                    {errors.lastName && <p className="text-xs text-red-600">{errors.lastName}</p>}
                  </div>
                  <div className="sm:col-span-2">
                    <DrawerFieldLabel label="Work Email" required />
                    <input
                      type="email"
                      value={formData.email || ''}
                      onChange={(e) => handleChange('email', e.target.value)}
                      onBlur={() => {
                        if (!formData.email?.trim()) {
                          setErrors((prev) => ({ ...prev, email: 'Email is required' }));
                          return;
                        }
                        const result = validateEmail(formData.email);
                        if (!result.valid) {
                          setErrors((prev) => ({ ...prev, email: result.message }));
                        }
                      }}
                      className={`${DRAWER_FORM_INPUT} ${errors.email ? 'border-red-300' : ''}`}
                    />
                    {errors.email && <p className="text-xs text-red-600">{errors.email}</p>}
                  </div>
                  <div>
                    <DrawerFieldLabel label="Phone" />
                    <input
                      type="tel"
                      value={formData.phone || ''}
                      onChange={(e) => handleChange('phone', e.target.value)}
                      className={DRAWER_FORM_INPUT}
                    />
                  </div>
                  <div>
                    <DrawerFieldLabel label="Designation" />
                    <input
                      type="text"
                      value={formData.designation || ''}
                      onChange={(e) => handleChange('designation', e.target.value)}
                      className={DRAWER_FORM_INPUT}
                    />
                  </div>
                </div>
              </DrawerSectionCard>

              <DrawerSectionCard title="Role & Access" subtitle="Department, role, reporting line, and CRM, Recruitment, and HRMS permissions" icon={Shield} accent="violet" allowSticky>
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <DrawerFieldLabel label="Department" />
                    <select
                      value={formData.departmentId || ''}
                      onChange={(e) =>
                        setFormData((prev) => ({
                          ...prev,
                          departmentId: e.target.value || '',
                          roleId: '',
                          managerId: '',
                        }))
                      }
                      className={DRAWER_FORM_INPUT}
                      disabled={loadingDepartments}
                    >
                      <option value="">
                        {loadingDepartments ? 'Loading departments…' : 'Select department'}
                      </option>
                      {departments.map((dept) => (
                        <option key={dept.id} value={dept.id}>
                          {dept.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <DrawerFieldLabel label="Department Role" required />
                    <select
                      value={formData.roleId || ''}
                      onChange={(e) => {
                        const nextRoleId = e.target.value;
                        const nextRole =
                          (availableRoles.find((r) => String(r.id) === String(nextRoleId)) ||
                            roles.find((r) => String(r.id) === String(nextRoleId))) as
                            | SystemRole
                            | undefined;
                        const followsRole =
                          !peopleAccessDirty &&
                          (!peopleAccessKnown || formData.peopleAccess?.fromRole === true);
                        setFormData((prev) => ({
                          ...prev,
                          roleId: nextRoleId,
                          managerId: '',
                          peopleAccess: followsRole ? peopleAccessFromRole(nextRole) : prev.peopleAccess,
                        }));
                        setRoleChanged(nextRoleId !== (getMemberRoleId(member) || ''));
                        if (followsRole) setPeopleAccessKnown(true);
                        seedPermissionsFromRole(nextRole);
                      }}
                      className={`${DRAWER_FORM_INPUT} ${errors.roleId ? 'border-red-300' : ''}`}
                      disabled={!formData.departmentId || (loadingOptions && availableRoles.length === 0)}
                    >
                      <option value="">
                        {!formData.departmentId
                          ? 'Select department first'
                          : loadingOptions && availableRoles.length === 0
                            ? 'Loading roles…'
                            : 'Select role'}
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
                  <div className="space-y-1.5 md:col-span-2">
                    <DrawerFieldLabel label="Reports To" />
                    <select
                      value={formData.managerId || ''}
                      onChange={(e) => handleChange('managerId', e.target.value || '')}
                      className={DRAWER_FORM_INPUT}
                      disabled={loadingReporting || !formData.roleId}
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
                    <p className="text-[11px] text-slate-500">
                      Higher rank only. Super Admin stays available if no one else qualifies yet.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <DrawerFieldLabel label="Location" />
                    <input
                      type="text"
                      value={formData.location || ''}
                      onChange={(e) => handleChange('location', e.target.value)}
                      className={DRAWER_FORM_INPUT}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <DrawerFieldLabel label="Status" />
                    <select
                      value={formData.status || 'ACTIVE'}
                      onChange={(e) => handleChange('status', e.target.value as UserStatus)}
                      className={DRAWER_FORM_INPUT}
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="INACTIVE">Inactive</option>
                    </select>
                  </div>
                  </div>
                  {roleChanged ? (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                      <p className="text-xs text-amber-800">
                        Changing this role resets personal permission tweaks and starts from the new role&apos;s defaults.
                      </p>
                    </div>
                  ) : null}

                  <MemberRoleAccessTabs tab={accessTab} onTabChange={setAccessTab}>
                    {accessTab === 'hrms' ? (
                      <div className="space-y-3">
                        <RoleTabSelectBox
                          checked={Boolean(
                            selectedIsSuperAdmin ||
                              (formData.peopleAccess?.enabled && formData.peopleAccess?.hrmsRole === 'ADMIN'),
                          )}
                          disabled={selectedIsSuperAdmin || isSubmitting}
                          title="Select all HRMS"
                          hint="Tick this to give the member full HRMS access. The HRMS fields open below so you can change them."
                          onChange={(checked) => {
                            setRevealedTabs((prev) => ({ ...prev, hrms: checked }));
                            setHrmsSelected(checked);
                          }}
                        />
                        {selectedIsSuperAdmin || revealedTabs.hrms || formData.peopleAccess?.enabled ? (
                          <PeopleAccessSection
                            embedded
                            crmRoleName={selectedIsSuperAdmin ? 'Super Admin' : selectedRole?.roleName}
                            value={formData.peopleAccess}
                            disabled={isSubmitting}
                            hideEnableToggle
                            onChange={(peopleAccess) => {
                              setPeopleAccessDirty(true);
                              setFormData((prev) => ({ ...prev, peopleAccess }));
                            }}
                          />
                        ) : null}
                      </div>
                    ) : memberIsSuperAdmin ? (
                      <p className="text-sm text-slate-600">
                        Super Admin always has full {accessTab === 'crm' ? 'CRM' : 'Recruitment'} access.
                        Per-member permission edits are not applied.
                      </p>
                    ) : permissionsLoading || loadingOptions ? (
                      <p className="text-sm text-slate-500">Loading permissions…</p>
                    ) : (
                      <div className="space-y-3">
                        <RoleTabSelectBox
                          checked={groupFullySelected(
                            accessTab === 'recruitment' ? RECRUITMENT_ACCESS_GROUPS : CRM_ACCESS_GROUPS,
                          )}
                          disabled={isSubmitting}
                          title={accessTab === 'recruitment' ? 'Select all Recruitment' : 'Select all CRM'}
                          hint={
                            accessTab === 'recruitment'
                              ? 'Tick this to give the member every Recruitment permission. The fields open below so you can change them.'
                              : 'Tick this to give the member every CRM permission. The fields open below so you can change them.'
                          }
                          onChange={(checked) => {
                            const key = accessTab === 'recruitment' ? 'recruitment' : 'crm';
                            const groups = key === 'recruitment' ? RECRUITMENT_ACCESS_GROUPS : CRM_ACCESS_GROUPS;
                            setRevealedTabs((prev) => ({
                              ...prev,
                              [key]: checked || groupAnySelected(groups),
                            }));
                            setGroupSelected(groups, checked);
                          }}
                        />
                        {revealedTabs[accessTab === 'recruitment' ? 'recruitment' : 'crm'] ||
                        groupAnySelected(
                          accessTab === 'recruitment' ? RECRUITMENT_ACCESS_GROUPS : CRM_ACCESS_GROUPS,
                        ) ? (
                          <>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span>
                                Role baseline: {selectedRole?.roleName || '—'} · {selectedPermissions.size}{' '}
                                selected
                              </span>
                              {overrideCount > 0 && !roleChanged ? (
                                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800 border border-amber-200">
                                  {overrideCount} personal override{overrideCount === 1 ? '' : 's'}
                                </span>
                              ) : (
                                <span className="rounded-full bg-slate-50 px-2 py-0.5 text-slate-600 border border-slate-200">
                                  Using role defaults
                                </span>
                              )}
                              <button
                                type="button"
                                className="ml-auto text-blue-600 hover:underline"
                                onClick={() => seedPermissionsFromRole(selectedRole)}
                              >
                                Reset to role defaults
                              </button>
                            </div>
                            {errors.permissions ? (
                              <p className="text-xs text-red-600">{errors.permissions}</p>
                            ) : null}
                            <PermissionPicker
                              permissionsByModule={effectivePermissions}
                              selectedIds={selectedPermissions}
                              onToggle={handlePermissionToggle}
                              onModuleSelectAll={handleModuleSelectAll}
                              onSelectionChange={setSelectedPermissions}
                              companyAccess={companyAccess}
                              onCompanyAccessChange={setCompanyAccess}
                              disabled={isSubmitting}
                              flush
                              dense
                              showDashboardLevel={accessTab === 'crm'}
                              visibleGroups={
                                accessTab === 'recruitment' ? RECRUITMENT_ACCESS_GROUPS : CRM_ACCESS_GROUPS
                              }
                            />
                          </>
                        ) : null}
                      </div>
                    )}
                  </MemberRoleAccessTabs>
                </div>
              </DrawerSectionCard>
    </DrawerFormShell>
  );
};
