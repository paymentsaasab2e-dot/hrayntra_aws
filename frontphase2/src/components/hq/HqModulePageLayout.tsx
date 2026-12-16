'use client';

import React from 'react';
import {
  PH2_PAGE_HEADER_BRAND_CLASS,
  PH2_PAGE_HEADER_CLASS,
  PH2_PAGE_HEADER_ICON_TILE_CLASS,
  PH2_PAGE_HEADER_TITLE_CLASS,
  PH2_KPI_ROW_CLASS,
  PH2_TABLE_BODY_SCROLL_CLASS,
  PH2_TABLE_CARD_CLASS,
  PH2_TABLE_CARD_FOOTER_CLASS,
  PH2_TABLE_CLASS,
  PH2_TOOLBAR_ROW_CLASS,
  PH2_TOOLBAR_SELECT_CLASS,
  PH2_HEADER_PILL,
  PH2_HEADER_PILL_PRIMARY,
} from '@/components/layout/Ph2ModulePageLayout';

/** Re-export Phase 2 surface tokens so HQ pages share the same chrome. */
export {
  PH2_TOOLBAR_SELECT_CLASS as HQ_TOOLBAR_SELECT_CLASS,
  PH2_TABLE_CARD_CLASS as HQ_TABLE_CARD_CLASS,
  PH2_TOOLBAR_ROW_CLASS as HQ_TOOLBAR_ROW_CLASS,
  PH2_TABLE_CARD_FOOTER_CLASS as HQ_TABLE_CARD_FOOTER_CLASS,
  PH2_TABLE_BODY_SCROLL_CLASS as HQ_TABLE_BODY_SCROLL_CLASS,
  PH2_TABLE_CLASS as HQ_TABLE_CLASS,
  PH2_KPI_ROW_CLASS as HQ_KPI_ROW_CLASS,
  PH2_PAGE_HEADER_BRAND_CLASS as HQ_PAGE_HEADER_BRAND_CLASS,
  PH2_PAGE_HEADER_TITLE_CLASS as HQ_PAGE_HEADER_TITLE_CLASS,
  PH2_PAGE_HEADER_ICON_TILE_CLASS as HQ_PAGE_HEADER_ICON_TILE_CLASS,
  PH2_PAGE_HEADER_CLASS as HQ_PAGE_HEADER_CLASS,
  PH2_HEADER_PILL as HQ_HEADER_PILL,
  PH2_HEADER_PILL_PRIMARY as HQ_HEADER_PILL_PRIMARY,
  PH2_PAGE_HEADER_CLASS,
};

/** Same Phase 2 title icon (blue → violet). */
export const HQ_HEADER_ICON_TILE_CLASS = PH2_PAGE_HEADER_ICON_TILE_CLASS;

/** Phase 2 primary CTA — blue → violet pill. */
export const HQ_PRIMARY_BUTTON_CLASS =
  'hry-btn-primary inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';

/** Phase 2 glass secondary. */
export const HQ_SECONDARY_BUTTON_CLASS =
  'hry-btn-glass inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-slate-700 transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';

type HqModulePageLayoutProps = {
  title: string;
  /** Icon inside the gradient tile (e.g. `<UsersRound className="h-5 w-5" />`). */
  icon: React.ReactNode;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  /** Drawers/portals rendered after the scroll region. */
  belowScroll?: React.ReactNode;
  /** When false, content area scrolls (dashboards). Default true = viewport-locked list. */
  locked?: boolean;
};

/**
 * HQ page chrome = Phase 2 `Ph2ModulePageLayout` (aurora + glass header + same tokens).
 * Height fills the HQ main surface (shell already locks to 100dvh).
 */
export function HqModulePageLayout({
  title,
  icon,
  subtitle,
  actions,
  children,
  belowScroll,
  locked = true,
}: HqModulePageLayoutProps) {
  return (
    <div
      className={`ph2-page-shell flex h-full max-h-full min-h-0 w-full flex-col overflow-hidden text-slate-900 ${
        locked ? '' : 'ph2-page-shell--scroll'
      }`}
    >
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="hry-aurora" aria-hidden />
        <header className={PH2_PAGE_HEADER_CLASS}>
          <div className={PH2_PAGE_HEADER_BRAND_CLASS}>
            <div className={PH2_PAGE_HEADER_ICON_TILE_CLASS}>{icon}</div>
            <div className="min-w-0">
              <h1 className={PH2_PAGE_HEADER_TITLE_CLASS}>{title}</h1>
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
        <div
          className={`flex min-h-0 min-w-0 flex-1 flex-col px-2 py-1.5 sm:px-3 sm:py-2 lg:px-4 ${
            locked ? 'overflow-hidden' : 'overflow-y-auto overscroll-y-contain custom-scrollbar'
          }`}
        >
          <div
            className={`mx-auto flex w-full min-w-0 max-w-[1600px] flex-col ${
              locked ? 'min-h-0 flex-1' : 'pb-10'
            }`}
          >
            {children}
          </div>
        </div>
        {belowScroll}
      </main>
    </div>
  );
}
