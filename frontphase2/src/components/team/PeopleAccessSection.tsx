'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Shield } from 'lucide-react';
import { DrawerFieldLabel, DrawerSectionCard, DRAWER_FORM_INPUT } from '../drawers/drawerFormUi';
import type { PeopleAccessPayload } from '../../types/team';
import {
  HRMS_ROLE_OPTIONS,
  PEOPLE_ACTION_LABELS,
  PEOPLE_PERMISSION_MODULES,
  defaultPeoplePermissionsForRole,
  isSuperAdminRoleName,
  normalizePeoplePermissions,
  type HrmsPeopleRole,
  type PeopleActionKey,
  type PeoplePermissions,
  type PeopleTabKey,
} from '../../lib/peoplePermissions';

type PeopleAccessSectionProps = {
  crmRoleName?: string | null;
  value?: PeopleAccessPayload | null;
  disabled?: boolean;
  embedded?: boolean;
  scope?: 'member' | 'role';
  hideEnableToggle?: boolean;
  onChange: (next: PeopleAccessPayload) => void;
};

export function PeopleAccessSection({
  crmRoleName,
  value,
  disabled = false,
  embedded = false,
  scope = 'member',
  hideEnableToggle = false,
  onChange,
}: PeopleAccessSectionProps) {
  const selectedIsSuperAdmin = isSuperAdminRoleName(crmRoleName);
  const enabled = selectedIsSuperAdmin || Boolean(value?.enabled);
  const hrmsRole: HrmsPeopleRole = selectedIsSuperAdmin ? 'ADMIN' : value?.hrmsRole || 'EMPLOYEE';
  const permissionsLocked = selectedIsSuperAdmin || hrmsRole === 'ADMIN' || disabled;
  const permissions = useMemo(
    () =>
      selectedIsSuperAdmin
        ? defaultPeoplePermissionsForRole('ADMIN')
        : normalizePeoplePermissions(hrmsRole, value?.permissions),
    [selectedIsSuperAdmin, hrmsRole, value?.permissions],
  );
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const emit = (next: PeopleAccessPayload) => {
    if (disabled) return;
    onChange(next);
  };

  const setRole = (role: HrmsPeopleRole) => {
    emit({
      enabled: true,
      hrmsRole: role,
      permissions: defaultPeoplePermissionsForRole(role),
    });
  };

  const setPermissions = (next: PeoplePermissions) => {
    emit({
      enabled: true,
      hrmsRole,
      permissions: normalizePeoplePermissions(hrmsRole, next),
    });
  };

  const body = (
      <div className="space-y-4">
        {hideEnableToggle ? null : (
        <label
          className={`flex items-start gap-3 rounded-xl border px-3 py-3 ${
            selectedIsSuperAdmin
              ? 'cursor-default border-emerald-200 bg-emerald-50/80'
              : 'cursor-pointer border-slate-200 bg-white hover:border-emerald-200'
          }`}
        >
          <input
            type="checkbox"
            className="mt-1 size-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            checked={enabled}
            disabled={selectedIsSuperAdmin || disabled}
            onChange={(e) =>
              emit({
                enabled: e.target.checked,
                hrmsRole: e.target.checked ? hrmsRole : null,
                permissions: e.target.checked ? defaultPeoplePermissionsForRole(hrmsRole) : null,
              })
            }
          />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-900">
              {scope === 'role' ? 'Give this role People / HRMS access' : 'Also give People / HRMS access'}
            </span>
            <span className="mt-0.5 block text-xs text-slate-500">
              {selectedIsSuperAdmin
                ? 'Tenant Super Admin always has full CRM, Recruitment, and People access.'
                : scope === 'role'
                  ? 'Members assigned this role start with this People access. You can still change it on the member.'
                  : value?.legacy
                    ? 'This member already has a People login. Save this section to keep it as a Team grant, or turn it off to revoke access.'
                    : 'Off by default. Turn on to let this member open People, then pick a role and permissions.'}
            </span>
          </span>
        </label>
        )}

        {enabled ? (
          <div className="space-y-3">
            <div>
              <DrawerFieldLabel label="People role" />
              <select
                value={hrmsRole}
                disabled={selectedIsSuperAdmin || disabled}
                onChange={(e) => setRole(e.target.value as HrmsPeopleRole)}
                className={`${DRAWER_FORM_INPUT} disabled:bg-slate-50`}
              >
                {HRMS_ROLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} — {opt.hint}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={permissionsLocked}
                onClick={() =>
                  setPermissions(defaultPeoplePermissionsForRole('ADMIN'))
                }
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Grant all
              </button>
              <button
                type="button"
                disabled={permissionsLocked}
                onClick={() => setPermissions(defaultPeoplePermissionsForRole(hrmsRole))}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Reset to {hrmsRole} template
              </button>
              <span className="ml-auto text-[11px] text-slate-500">
                Same modules as People → Users
              </span>
            </div>

            <div className="grid items-start gap-2 md:grid-cols-2">
              {PEOPLE_PERMISSION_MODULES.map((module) => {
                const tabEnabled = permissions.tabs[module.tab] === true;
                const isExpanded = expanded[module.tab] ?? tabEnabled;
                const enabledActions = module.actions.filter((action) => permissions.actions[action] === true).length;
                return (
                  <div key={module.tab} className="rounded-xl border border-slate-200 bg-white">
                    <div className="flex items-center gap-3 px-3 py-2.5">
                      {module.actions.length ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpanded((prev) => ({ ...prev, [module.tab]: !isExpanded }))
                          }
                          className="text-slate-400 hover:text-slate-700"
                        >
                          {isExpanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </button>
                      ) : (
                        <span className="w-4" />
                      )}
                      <label className="flex flex-1 cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          className="size-4 rounded border-slate-300 text-emerald-600"
                          checked={tabEnabled}
                          disabled={permissionsLocked}
                          onChange={(e) => {
                            const next = {
                              tabs: { ...permissions.tabs, [module.tab]: e.target.checked },
                              actions: { ...permissions.actions },
                            };
                            if (!e.target.checked) {
                              module.actions.forEach((action) => {
                                next.actions[action] = false;
                              });
                            }
                            setPermissions(next);
                          }}
                        />
                        <span className="text-sm font-semibold text-slate-800">{module.label}</span>
                      </label>
                      {module.actions.length ? (
                        <span className="text-[11px] text-slate-500">
                          {enabledActions}/{module.actions.length}
                        </span>
                      ) : null}
                    </div>
                    {module.actions.length && isExpanded ? (
                      <div className={`grid gap-2 px-3 pb-3 pl-11 ${tabEnabled ? '' : 'opacity-50'}`}>
                        {module.actions.map((action: PeopleActionKey) => (
                          <label key={action} className="flex cursor-pointer items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              className="size-4 rounded border-slate-300 text-emerald-600"
                              checked={permissions.actions[action] === true}
                              disabled={permissionsLocked || !tabEnabled}
                              onChange={(e) =>
                                setPermissions({
                                  tabs: {
                                    ...permissions.tabs,
                                    [module.tab as PeopleTabKey]: e.target.checked
                                      ? true
                                      : permissions.tabs[module.tab],
                                  },
                                  actions: { ...permissions.actions, [action]: e.target.checked },
                                })
                              }
                            />
                            <span className="text-slate-700">{PEOPLE_ACTION_LABELS[action]}</span>
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
  );

  if (embedded) return body;

  return (
    <DrawerSectionCard
      title="People / HRMS access"
      subtitle="Super Admin always has full People access. Other members start with access off."
      icon={Shield}
      accent="emerald"
    >
      {body}
    </DrawerSectionCard>
  );
}
