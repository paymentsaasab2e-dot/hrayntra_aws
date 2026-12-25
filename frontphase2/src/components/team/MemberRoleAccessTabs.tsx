'use client';

import React, { useRef } from 'react';
import { Briefcase, Shield, Users } from 'lucide-react';

export type MemberAccessTab = 'crm' | 'recruitment' | 'hrms';

export type AccessTabItem<T extends string = MemberAccessTab> = {
  id: T;
  label: string;
  hint: string;
  icon: typeof Briefcase;
};

const MEMBER_TABS: AccessTabItem[] = [
  { id: 'crm', label: 'CRM', hint: 'Leads, clients, contacts, and CRM dashboard', icon: Briefcase },
  { id: 'recruitment', label: 'Recruitment', hint: 'Jobs, candidates, pipeline, and placements', icon: Users },
  { id: 'hrms', label: 'HRMS', hint: 'People access, role, and module permissions', icon: Shield },
];

export const ROLE_ACCESS_TABS: AccessTabItem<'crm' | 'recruitment' | 'hrms'>[] = [
  { id: 'crm', label: 'CRM', hint: 'Leads, clients, contacts, and shared workspace access', icon: Briefcase },
  { id: 'recruitment', label: 'Recruitment', hint: 'Jobs, candidates, pipeline, and placements', icon: Users },
  { id: 'hrms', label: 'HRMS', hint: 'Default People access for members on this role', icon: Shield },
];

export function RoleTabSelectBox({
  checked,
  disabled,
  title,
  hint,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  title: string;
  hint: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={`flex items-start gap-3 rounded-xl border px-3 py-3 ${
        checked ? 'border-violet-200 bg-violet-50/70' : 'border-slate-200 bg-white'
      } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-violet-200'}`}
    >
      <input
        type="checkbox"
        className="mt-1 size-4 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-slate-900">{title}</span>
        <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>
      </span>
    </label>
  );
}

export function MemberRoleAccessTabs<T extends string = MemberAccessTab>({
  tab,
  onTabChange,
  children,
  items,
}: {
  tab: T;
  onTabChange: (tab: T) => void;
  children: React.ReactNode;
  items?: AccessTabItem<T>[];
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const tabs = items || (MEMBER_TABS as AccessTabItem<T>[]);
  const active = tabs.find((item) => item.id === tab) || tabs[0];

  const changeTab = (next: T) => {
    onTabChange(next);
    requestAnimationFrame(() => {
      rootRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  };

  return (
    <div ref={rootRef} className="space-y-3 scroll-mt-2">
      <div className="sticky top-0 z-20 -mx-1 bg-white px-1 py-2">
        <div
          className={`grid gap-1 rounded-2xl border border-slate-200 bg-slate-100/90 p-1 ${
            tabs.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
          }`}
        >
          {tabs.map((item) => {
            const selected = item.id === tab;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => changeTab(item.id)}
                className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold transition-all ${
                  selected
                    ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200'
                    : 'text-slate-500 hover:bg-white/70 hover:text-slate-800'
                }`}
              >
                <Icon size={15} className={selected ? 'text-violet-600' : 'text-slate-400'} />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>
      <p className="px-1 text-xs text-slate-500">{active.hint}</p>
      <div>{children}</div>
    </div>
  );
}

export const CRM_ACCESS_GROUPS = ['CRM', 'Workspace', 'Insights & Finance', 'Administration'];
export const RECRUITMENT_ACCESS_GROUPS = ['Recruitment'];
