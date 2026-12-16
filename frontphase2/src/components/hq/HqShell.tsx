'use client';

import { Suspense } from 'react';

import { HqCurrencyProvider } from './HqCurrencyProvider';
import { HqSidebar, HQ_SIDEBAR_W } from './HqSidebar';

function HqSidebarFallback() {
  return (
    <aside
      className="ph2-sidenav-aside h-full shrink-0 border-r border-white/[0.06] bg-[#0b1220]"
      style={{ width: HQ_SIDEBAR_W }}
    />
  );
}

/**
 * HQ shell — same Phase 2 main surface + sidenav family as CRM.
 * List pages use `.ph2-page-shell` so only the table card scrolls.
 */
export function HqShell({ children }: { children: React.ReactNode }) {
  return (
    <HqCurrencyProvider>
      <div className="flex h-[100dvh] min-h-0 overflow-hidden text-slate-900">
        <Suspense fallback={<HqSidebarFallback />}>
          <HqSidebar />
        </Suspense>
        <div className="ph2-main-surface min-h-0 min-w-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </HqCurrencyProvider>
  );
}
