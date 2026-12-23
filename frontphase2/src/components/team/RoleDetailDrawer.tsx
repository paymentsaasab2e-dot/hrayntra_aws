'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Edit, Users, Shield, UserCog, Check } from 'lucide-react';
import type { SystemRole, Permission } from '../../types/team';
import { isSuperAdminRoleName, peopleAccessFromRole } from '../../lib/peoplePermissions';
import { PeopleAccessSection } from './PeopleAccessSection';
import {
  mergePermissionMaps,
  RBAC_CATALOG_TOTAL,
  formatModuleLabel,
  formatPermissionLabel,
  formatPermissionDescription,
  rbacGroupForModule,
  sortModules,
} from './permissionCatalog';
import { DrawerFormShell } from '../drawers/DrawerFormShell';
import { DrawerSectionCard, DrawerFieldLabel } from '../drawers/drawerFormUi';
import {
  CRM_ACCESS_GROUPS,
  MemberRoleAccessTabs,
  RECRUITMENT_ACCESS_GROUPS,
  ROLE_ACCESS_TABS,
} from './MemberRoleAccessTabs';

interface RoleDetailDrawerProps {
  isOpen: boolean;
  role: SystemRole | null;
  permissions: Record<string, Permission[]>;
  onClose: () => void;
  onEdit: (role: SystemRole) => void;
  onMembers: (role: SystemRole) => void;
}

export const RoleDetailDrawer: React.FC<RoleDetailDrawerProps> = ({
  isOpen,
  role,
  permissions,
  onClose,
  onEdit,
  onMembers,
}) => {
  const isSuperAdmin = isSuperAdminRoleName(role?.roleName);
  const [accessTab, setAccessTab] = useState<'crm' | 'recruitment' | 'hrms'>('crm');

  useEffect(() => {
    if (isOpen) setAccessTab('crm');
  }, [isOpen, role?.id]);

  const effectivePermissions = useMemo(() => mergePermissionMaps(permissions || {}), [permissions]);

  const assignedByModule = useMemo(() => {
    if (!role) return {} as Record<string, Permission[]>;
    if (isSuperAdmin) return effectivePermissions;

    const map: Record<string, Permission[]> = {};
    (role.rolePermissions || []).forEach((rp) => {
      const p = rp.permission;
      if (!p?.module) return;
      if (!map[p.module]) map[p.module] = [];
      map[p.module].push({
        ...p,
        id: p.id || p.permissionName,
        permissionName: p.permissionName,
        module: p.module,
      });
    });
    return map;
  }, [role, isSuperAdmin, effectivePermissions]);

  const visibleGroups = accessTab === 'recruitment' ? RECRUITMENT_ACCESS_GROUPS : CRM_ACCESS_GROUPS;

  const modules = useMemo(
    () =>
      sortModules(Object.keys(assignedByModule)).filter((module) => {
        if (!(assignedByModule[module] || []).length) return false;
        const group = rbacGroupForModule(module);
        return Boolean(group && visibleGroups.includes(group));
      }),
    [assignedByModule, visibleGroups],
  );

  const assignedCount = isSuperAdmin
    ? RBAC_CATALOG_TOTAL
    : role?.rolePermissions?.length || 0;
  const memberCount = role?._count?.users ?? 0;

  if (!role) return null;

  return (
    <DrawerFormShell
      isOpen={isOpen}
      onClose={onClose}
      title={role.roleName}
      subtitle={role.description || 'Role details'}
      headerIcon={UserCog}
      guardUnsaved={false}
      zBackdrop={200}
      zPanel={210}
      footer={
        <>
          <button
            type="button"
            onClick={() => onMembers(role)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            <Users className="h-4 w-4" />
            Members
          </button>
          {!isSuperAdmin ? (
            <button
              type="button"
              onClick={() => onEdit(role)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700"
            >
              <Edit className="h-4 w-4" />
              Edit role
            </button>
          ) : null}
        </>
      }
    >
      {isSuperAdmin ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm text-red-800">
            Super Admin has all <strong>{RBAC_CATALOG_TOTAL}</strong> CRM and Recruitment permissions, plus full HRMS access, and cannot be modified.
          </p>
        </div>
      ) : null}

      <DrawerSectionCard
        title="Overview"
        subtitle="Permissions and members on this role"
        icon={UserCog}
        accent="blue"
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 px-4 py-3">
            <p className="text-xl font-bold tabular-nums text-slate-900">{assignedCount}</p>
            <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Permissions
            </p>
          </div>
          <button
            type="button"
            onClick={() => onMembers(role)}
            className="rounded-xl border border-indigo-100 bg-indigo-50/80 px-4 py-3 text-left transition hover:bg-indigo-50"
          >
            <p className="text-xl font-bold tabular-nums text-indigo-800">{memberCount}</p>
            <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-400">
              Members
            </p>
          </button>
        </div>
      </DrawerSectionCard>

      <DrawerSectionCard
        title="Permissions"
        subtitle="CRM, Recruitment, and HRMS access for this role"
        icon={Shield}
        accent="violet"
        allowSticky
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <DrawerFieldLabel label="Assigned" />
            <span className="text-xs text-slate-500">
              {assignedCount} of {RBAC_CATALOG_TOTAL} permissions
            </span>
          </div>

          <MemberRoleAccessTabs tab={accessTab} onTabChange={setAccessTab} items={ROLE_ACCESS_TABS}>
            {accessTab === 'hrms' ? (
              <PeopleAccessSection
                embedded
                scope="role"
                crmRoleName={role.roleName}
                value={peopleAccessFromRole(role)}
                disabled
                onChange={() => {}}
              />
            ) : modules.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">
                No permissions assigned in this tab
              </div>
            ) : (
              <div className="space-y-3">
                {modules.map((module) => {
                  const perms = assignedByModule[module] || [];
                  return (
                    <div key={module} className="rounded-xl border border-slate-200 bg-white p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900">
                          {formatModuleLabel(module)}
                        </p>
                        <span className="text-[11px] font-medium text-slate-500">
                          {perms.length} selected
                        </span>
                      </div>
                      <ul className="grid gap-1 md:grid-cols-2">
                        {perms.map((p) => {
                          const description = formatPermissionDescription(p.permissionName, p.description);
                          return (
                            <li
                              key={p.id}
                              className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-700"
                            >
                              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={2.5} />
                              <span className="min-w-0">
                                <span className="block font-medium text-slate-800">
                                  {formatPermissionLabel(p.permissionName)}
                                </span>
                                {description ? (
                                  <span className="block text-[11px] text-slate-500">{description}</span>
                                ) : null}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </MemberRoleAccessTabs>
        </div>
      </DrawerSectionCard>
    </DrawerFormShell>
  );
};
