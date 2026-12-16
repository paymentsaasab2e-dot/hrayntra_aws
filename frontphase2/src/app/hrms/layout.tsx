'use client';

import { Suspense } from 'react';
import { Sidenav } from '../../components/Sidenav';
import PermissionRouteGuard from '../../components/PermissionRouteGuard';

export default function HrmsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 font-['Arimo',sans-serif]">
      <Sidenav>
        <PermissionRouteGuard hqModuleId="hrms" anyPermissions={[]}>
          <Suspense
            fallback={<div className="min-h-[50vh] w-full animate-pulse rounded-xl bg-white/90" />}
          >
            {children}
          </Suspense>
        </PermissionRouteGuard>
      </Sidenav>
    </div>
  );
}