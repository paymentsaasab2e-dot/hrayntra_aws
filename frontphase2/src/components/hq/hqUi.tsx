'use client';
import type { AppIcon } from '@/types/appIcon';

import React from 'react';
import { Loader2 } from 'lucide-react';
import { CrmFigureText } from '@/components/dashboard/crm/crmStatNumber';
import {
  HQ_PRIMARY_BUTTON_CLASS,
  HQ_SECONDARY_BUTTON_CLASS,
  HQ_TABLE_BODY_SCROLL_CLASS,
  HQ_TABLE_CARD_CLASS,
  HQ_TOOLBAR_ROW_CLASS,
  HQ_PAGE_HEADER_BRAND_CLASS,
  HQ_PAGE_HEADER_ICON_TILE_CLASS,
  HQ_PAGE_HEADER_TITLE_CLASS,
  HQ_HEADER_PILL,
  HQ_HEADER_PILL_PRIMARY,
} from './HqModulePageLayout';

/**
 * Legacy wrappers — prefer `HqModulePageLayout` for new / refactored HQ pages.
 * Kept so existing dashboard panels keep working; chrome matches Phase 2 premium UI.
 */
export function HqPageMain({ children }: { children: React.ReactNode }) {
  return <div className="ph2-main-surface min-h-0 flex-1">{children}</div>;
}

export function HqPageContainer({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col px-2 py-1.5 sm:px-3 sm:py-2 lg:px-4">
      {children}
    </div>
  );
}

export function HqPageHeader({
  title,
  subtitle,
  actions,
  icon,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <header className="no-scrollbar mb-3 flex min-h-0 shrink-0 flex-nowrap items-center justify-between gap-2 overflow-x-auto bg-transparent px-0 py-2 sm:gap-3 sm:py-2.5">
      <div className={HQ_PAGE_HEADER_BRAND_CLASS}>
        {icon ? <div className={HQ_PAGE_HEADER_ICON_TILE_CLASS}>{icon}</div> : null}
        <div className="min-w-0">
          <h1 className={HQ_PAGE_HEADER_TITLE_CLASS}>{title}</h1>
          {subtitle ? (
            <p className="mt-1 max-w-2xl text-xs font-medium leading-snug text-slate-500 sm:text-[13px]">
              {subtitle}
            </p>
          ) : null}
        </div>
      </div>
      {actions ? (
        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>
      ) : null}
    </header>
  );
}

export function HqStatCard({
  label,
  value,
  delta,
  active,
}: {
  label: string;
  value: string | number;
  delta?: string;
  active?: boolean;
}) {
  return (
    <div
      className={`hry-kpi-card rounded-2xl border bg-white/70 px-4 py-3 shadow-[0_12px_32px_-18px_rgba(56,103,255,0.28)] backdrop-blur-sm transition ${
        active
          ? 'border-[#3867ff]/40 ring-2 ring-[#3867ff]/20'
          : 'border-white/70 hover:border-[#7864ff]/35'
      }`}
    >
      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">{label}</p>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <p className="text-2xl font-bold tracking-tight text-[#101B35] sm:text-[1.65rem]">
          <CrmFigureText value={value} />
        </p>
        {delta ? (
          <span className="mb-0.5 inline-flex rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200/80">
            <CrmFigureText value={delta} />
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function HqPanel({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`hry-glass overflow-hidden rounded-2xl p-5 ${className}`.trim()}
    >
      {children}
    </div>
  );
}

export function HqPanelTitle({
  title,
  meta,
}: {
  title: string;
  meta?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h3 className="text-sm font-bold tracking-tight text-[#101B35]">{title}</h3>
      {meta}
    </div>
  );
}

/** Phase 2–style table card shell for HQ lists. */
export function HqTableShell({
  children,
  toolbar,
  className = '',
}: {
  children: React.ReactNode;
  toolbar?: React.ReactNode;
  className?: string;
}) {
  if (toolbar) {
    return (
      <div className="mb-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className={HQ_TOOLBAR_ROW_CLASS}>{toolbar}</div>
        <section className={`${HQ_TABLE_CARD_CLASS} ${className}`.trim()}>
          <div className={HQ_TABLE_BODY_SCROLL_CLASS}>{children}</div>
        </section>
      </div>
    );
  }

  return (
    <section className={`${HQ_TABLE_CARD_CLASS} ${className}`.trim()}>
      <div className={HQ_TABLE_BODY_SCROLL_CLASS}>{children}</div>
    </section>
  );
}

export function HqSecondaryButton({
  children,
  onClick,
  disabled,
  type = 'button',
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`${HQ_SECONDARY_BUTTON_CLASS} ${className}`.trim()}
    >
      {children}
    </button>
  );
}

export function HqPrimaryButton({
  children,
  onClick,
  disabled,
  loading,
  type = 'button',
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  type?: 'button' | 'submit';
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      className={`${HQ_PRIMARY_BUTTON_CLASS} ${className}`.trim()}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : children}
    </button>
  );
}

export function HqAlert({
  type,
  message,
}: {
  type: 'success' | 'error';
  message: string;
}) {
  return (
    <div
      className={`mt-4 flex items-start gap-3 rounded-2xl border p-4 text-[13px] font-semibold leading-relaxed ${
        type === 'success'
          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
          : 'border-rose-200 bg-rose-50 text-rose-800'
      }`}
    >
      <span>{message}</span>
    </div>
  );
}

export const HQ_SELECT_CLASS =
  'rounded-full border border-white/70 bg-white/80 px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm outline-none transition focus:border-[#3867FF]/40 focus:ring-2 focus:ring-[#3867FF]/25 disabled:opacity-50';

export { HQ_HEADER_PILL, HQ_HEADER_PILL_PRIMARY };

export function HqFieldText({
  label,
  icon: Icon,
  type = 'text',
  value,
  onChange,
  placeholder,
  minLength,
}: {
  label: string;
  icon: AppIcon;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  minLength?: number;
}) {
  return (
    <div className="space-y-2">
      <label className="ml-1 text-[11px] font-bold uppercase tracking-[0.08em] text-slate-500">{label}</label>
      <div className="group/input relative">
        <Icon className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-colors group-focus-within/input:text-[#3867ff]" />
        <input
          type={type}
          required
          minLength={minLength}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-2xl border border-white/70 bg-white/80 py-3.5 pl-12 pr-4 text-sm font-medium text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#3867FF]/40 focus:bg-white focus:ring-2 focus:ring-[#3867FF]/25"
        />
      </div>
    </div>
  );
}
