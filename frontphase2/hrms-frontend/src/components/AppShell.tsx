"use client"
import * as React from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { StoreProvider, useStore, UserRole } from '../store/StoreProvider'
import {
  LayoutDashboard, Users, CheckSquare, Clock, CalendarDays, CalendarRange, Target, CheckCircle2,
  Boxes, FileText, BarChart3, Settings, Search, Sparkles, LogOut, Shield, MapPin, Building2, Globe2,
  ScrollText, DoorOpen, UserMinus, Menu, Navigation, CreditCard, Megaphone, Network,
  ShieldCheck, GraduationCap, Coins, Award, Briefcase, Bell, UserCheck, FileSignature, MessageSquareHeart, Clock3, Wallet, HelpCircle,
} from 'lucide-react'
import { NotificationDropdown } from '@/modules/notifications/components/NotificationDropdown'
import { WebClockInHeaderWidget } from '@/modules/attendance/components/WebClockInHeaderWidget'
import { TermsAcceptanceModal } from '@/modules/compliance/components/TermsAcceptanceModal'
import { HrmsDialogHost } from '@/shared/HrmsDialogHost'
import { HrmsTutorialController, openHrmsTutorialHub } from '@/shared/HrmsTutorial'
import { Button, Input } from '@hryantra/ui'
import { LoginScreen } from '@/modules/auth/components/LoginScreen'
import { TabKey } from '@/shared/permissions'

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <StoreProvider>
      <AppShellInner>{children}</AppShellInner>
    </StoreProvider>
  )
}

interface NavItem {
  tab?: TabKey
  label: string
  href: string
  icon: React.ComponentType<{ className?: string }>
  roles?: UserRole[]
}

interface NavSection {
  title?: string
  items: NavItem[]
}

const PLATFORM_NAV: NavItem[] = [
  { label: 'Dashboard', href: '/superadmin/dashboard', icon: LayoutDashboard },
  { label: 'Clients', href: '/superadmin/tenants', icon: Building2 },
  { label: 'Leads', href: '/superadmin/leads', icon: Megaphone },
  { label: 'Subscriptions', href: '/superadmin/subscriptions', icon: CreditCard },
]

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Dashboard',
    items: [
      { tab: 'dashboard', label: 'Dashboard', href: '/', icon: LayoutDashboard },
    ],
  },
  {
    title: 'People',
    items: [
      { tab: 'employees', label: 'Employees', href: '/employees', icon: Users },
      { label: 'Org Chart', href: '/org-chart', icon: Network },
      { tab: 'orgStructure', label: 'Org Structure', href: '/org-structure', icon: Building2 },
      { tab: 'onboarding', label: 'Onboarding', href: '/onboarding', icon: Sparkles },
    ],
  },
  {
    title: 'Time & work',
    items: [
      { tab: 'attendance', label: 'Attendance', href: '/attendance', icon: Clock },
      { tab: 'attendance', label: 'Roster & Shifts', href: '/roster', icon: CalendarRange },
      { tab: 'leave', label: 'Leave', href: '/leave', icon: CalendarDays },
      { tab: 'timeOff', label: 'Holidays', href: '/time-off', icon: CalendarRange },
      { tab: 'fieldVisits', label: 'Field Tracking', href: '/field-visits', icon: Navigation },
      { tab: 'tasks', label: 'Tasks', href: '/tasks', icon: CheckSquare },
      { label: 'Timesheets', href: '/timesheets', icon: Clock3 },
    ],
  },
  {
    title: 'Performance',
    items: [
      { tab: 'performance', label: 'Reviews & Goals', href: '/performance', icon: Target },
      { label: 'Feedback & 1:1s', href: '/feedback', icon: MessageSquareHeart },
      { label: 'Talent & 9-Box', href: '/talent-succession', icon: Award, roles: ['HR', 'Superadmin', 'Manager'] },
      { label: 'Comp Planning', href: '/compensation-planning', icon: Coins, roles: ['HR', 'Superadmin', 'Manager'] },
    ],
  },
  {
    title: 'Pay & exit',
    items: [
      { label: 'Payroll', href: '/payroll', icon: Wallet, roles: ['HR', 'Superadmin', 'Manager'] },
      { label: 'Workforce Planning', href: '/workforce-planning', icon: Briefcase, roles: ['HR', 'Superadmin', 'Manager'] },
      { label: 'Training (POSH)', href: '/training', icon: GraduationCap },
      { label: 'My Exit', href: '/my-exit', icon: DoorOpen },
      { label: 'Separations', href: '/separations', icon: UserMinus, roles: ['HR', 'Superadmin', 'Manager'] },
    ],
  },
  {
    title: 'Operations',
    items: [
      { tab: 'approvals', label: 'Approvals', href: '/approvals', icon: CheckCircle2 },
      { tab: 'assets', label: 'Assets', href: '/assets', icon: Boxes },
      { tab: 'documents', label: 'Documents', href: '/documents', icon: FileText },
      { label: 'HR Letters', href: '/letters', icon: FileSignature },
      { label: 'Compliance & Terms', href: '/compliance', icon: ShieldCheck, roles: ['HR', 'Superadmin', 'Manager'] },
      { label: 'Policy Center', href: '/policies', icon: ScrollText, roles: ['HR', 'Superadmin'] },
      { tab: 'reports', label: 'Reports', href: '/reports', icon: BarChart3 },
    ],
  },
  {
    title: 'Admin',
    items: [
      { tab: 'settings', label: 'Settings', href: '/settings', icon: Settings },
      { tab: 'userManagement', label: 'Users', href: '/users', icon: Shield },
      { tab: 'locations', label: 'Locations', href: '/locations', icon: MapPin },
    ],
  },
]

/** Extra routes that are role-gated in EXTRA_NAV — do not require a matching TabKey. */
const EXTRA_ROUTE_PREFIXES = [
  '/org-chart', '/my-exit', '/policies', '/separations', '/roster',
  '/compliance', '/training', '/compensation-planning', '/payroll', '/talent-succession', '/workforce-planning',
  '/feedback', '/timesheets', '/letters', '/notifications',
]

const PATH_TAB: { prefix: string; tab: TabKey }[] = [
  { prefix: '/org-chart', tab: 'employees' },
  { prefix: '/my-exit', tab: 'dashboard' },
  { prefix: '/policies', tab: 'settings' },
  { prefix: '/separations', tab: 'approvals' },
  { prefix: '/superadmin', tab: 'platformConsole' },
  { prefix: '/platform', tab: 'platformConsole' },
  { prefix: '/headquarters/org-structure', tab: 'orgStructure' },
  { prefix: '/headquarters/approvals', tab: 'approvals' },
  { prefix: '/headquarters', tab: 'dashboard' },
  { prefix: '/org-structure', tab: 'orgStructure' },
  { prefix: '/users', tab: 'userManagement' },
  { prefix: '/settings', tab: 'settings' },
  { prefix: '/locations', tab: 'locations' },
  { prefix: '/field-visits', tab: 'fieldVisits' },
  { prefix: '/reports', tab: 'reports' },
  { prefix: '/documents', tab: 'documents' },
  { prefix: '/approvals', tab: 'approvals' },
  { prefix: '/performance', tab: 'performance' },
  { prefix: '/assets', tab: 'assets' },
  { prefix: '/time-off', tab: 'timeOff' },
  { prefix: '/leave', tab: 'leave' },
  { prefix: '/roster', tab: 'attendance' },
  { prefix: '/attendance', tab: 'attendance' },
  { prefix: '/tasks', tab: 'tasks' },
  { prefix: '/onboarding', tab: 'onboarding' },
  { prefix: '/employees', tab: 'employees' },
]

const PAGE_TITLES: Record<string, string> = {
  '/': 'Executive Dashboard',
  '/roster': 'Roster & Shift Schedules',
  '/leave': 'Leave & Balance',
  '/attendance': 'Attendance & Time Logs',
  '/approvals': 'Workflow Approvals',
  '/org-structure': 'Organization Structure',
  '/org-chart': 'Visual Org Chart & Celebrations',
  '/onboarding': 'Employee Onboarding',
  '/time-off': 'Holidays & Calendar',
  '/field-visits': 'Field Tracking & Geo Visits',
  '/compliance': 'Compliance & Governance',
  '/letters': 'HR Letters & Certificates',
  '/training': 'Mandatory Training & Certs',
  '/compensation-planning': 'Compensation & Merit Cycles',
  '/payroll': 'Payroll & Statutory',
  '/talent-succession': 'Talent Succession & 9-Box',
  '/workforce-planning': 'Workforce Planning & Headcount',
  '/employees': 'Employee Directory',
  '/reports': 'Strategic Analytics & Reports',
  '/settings': 'System Settings & Templates',
  '/tasks': 'Task & Workflow Center',
  '/assets': 'Company Assets & Inventory',
  '/documents': 'Document Center & Templates',
  '/performance': 'Performance & OKRs',
  '/feedback': 'Feedback, Kudos & 1:1s',
  '/timesheets': 'Timesheets & Project Billing',
  '/policies': 'Company Policies & Handbooks',
  '/separations': 'Exit & Separation Management',
  '/users': 'User Management & Roles',
  '/my-exit': 'My Resignation & Exit',
  '/notifications': 'Notification Center',
  '/superadmin/dashboard': 'Platform Operations',
  '/superadmin/tenants': 'Tenant Clients',
  '/superadmin/leads': 'Prospect Leads',
  '/superadmin/subscriptions': 'SaaS Subscriptions',
  '/superadmin': 'Platform Console',
}

function roleLabel(role: UserRole) {
  if (role === 'Superadmin') return 'Tenant Admin'
  if (role === 'PlatformOwner') return 'Platform Owner'
  if (role === 'HR') return 'HR Leader'
  if (role === 'Manager') return 'Team Manager'
  return 'Employee'
}

function tabForPath(pathname: string): TabKey {
  if (pathname === '/') return 'dashboard'
  const match = PATH_TAB.find(entry => pathname.startsWith(entry.prefix))
  return match?.tab || 'dashboard'
}

function pageTitleForPath(pathname: string): string {
  const exact = PAGE_TITLES[pathname]
  if (exact) return exact
  if (pathname.startsWith('/superadmin')) return 'Platform Console'
  const match = Object.entries(PAGE_TITLES).find(([prefix]) => prefix !== '/' && pathname.startsWith(prefix))
  return match?.[1] || 'Headquarters'
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const {
    currentUserRole, activeEmployeeId, isAuthenticated, sessionReady,
    currentUserName, logout, employees, hasTab,
  } = useStore()

  // Phase 2 embeds HRMS under /hrms/* with ?embed=1 — hide the duplicate HRMS sidebar.
  const [embedded, setEmbedded] = React.useState(false)
  React.useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search)
      setEmbedded(params.get('embed') === '1' || window.self !== window.top)
    } catch {
      setEmbedded(false)
    }
  }, [pathname])

  /** Normalize paths for basePath `/hrms-app` (window.pathname includes it; usePathname does not). */
  const normalizeAppPath = React.useCallback((raw: string) => {
    let path = (raw || '/').trim() || '/'
    if (!path.startsWith('/')) path = `/${path}`
    if (path === '/hrms-app' || path.startsWith('/hrms-app/')) {
      path = path.slice('/hrms-app'.length) || '/'
    }
    // Common aliases → real App Router pages (longest keys first; avoid /employee matching /employees)
    const aliases: Record<string, string> = {
      '/holidays': '/time-off',
      '/holiday': '/time-off',
      '/shifts': '/roster',
      '/shift': '/roster',
      '/employees': '/employees',
      '/employee': '/employees',
      '/org-structure': '/org-structure',
      '/orgchart': '/org-chart',
      '/org': '/org-structure',
      '/my-exit': '/my-exit',
      '/exit': '/my-exit',
      '/separations': '/separations',
      '/separation': '/separations',
    }
    if (aliases[path]) return aliases[path]
    const keys = Object.keys(aliases).sort((a, b) => b.length - a.length)
    for (const from of keys) {
      if (path === from) return aliases[from]
      if (path.startsWith(`${from}/`)) {
        return `${aliases[from]}${path.slice(from.length)}`
      }
    }
    return path
  }, [])

  // Keep Phase 2 URL in sync when user navigates inside the iframe (employee profile, etc.).
  React.useEffect(() => {
    if (!embedded) return
    try {
      window.parent.postMessage(
        { type: 'hrms:path-changed', path: normalizeAppPath(pathname || '/') },
        '*',
      )
    } catch {
      /* ignore */
    }
  }, [pathname, embedded, normalizeAppPath])

  // Phase 2 keeps one iframe alive and posts route changes — client navigate here.
  React.useEffect(() => {
    function onParentNav(event: MessageEvent) {
      if (event.data?.type !== 'hrms:navigate') return
      const okOrigin =
        typeof event.origin === 'string' &&
        (event.origin.includes('localhost:3001') ||
          event.origin.includes('127.0.0.1:3001') ||
          event.origin.includes('hryantra.com') ||
          event.origin.includes('poyeso.com'))
      if (!okOrigin) return
      const path = normalizeAppPath(
        typeof event.data.path === 'string' ? event.data.path : '/',
      )
      // usePathname() is basePath-stripped; window.location.pathname is not — never compare raw.
      const current = normalizeAppPath(pathname || '/')
      if (current === path) return
      const params = new URLSearchParams(window.location.search)
      params.set('embed', '1')
      params.set('sso', '1')
      router.push(`${path}?${params.toString()}`)
    }
    window.addEventListener('message', onParentNav)
    return () => window.removeEventListener('message', onParentNav)
  }, [router, pathname, normalizeAppPath])

  const [now, setNow] = React.useState(() => new Date())

  React.useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const currentUser = React.useMemo(
    () => employees.find(employee => employee.id === activeEmployeeId) || employees[0],
    [activeEmployeeId, employees]
  )

  const navSections = React.useMemo(() => {
    if (currentUserRole === 'PlatformOwner') {
      return [
        {
          title: 'Platform Administration',
          items: PLATFORM_NAV,
        },
      ]
    }

    return NAV_SECTIONS.map((section) => ({
      title: section.title,
      items: section.items.filter((item) => {
        if (item.tab && !hasTab(item.tab)) return false
        if (item.roles && !item.roles.includes(currentUserRole)) return false
        return true
      }),
    })).filter((section) => section.items.length > 0)
  }, [currentUserRole, hasTab])

  const routeTab = tabForPath(pathname)
  const pageTitle = pageTitleForPath(pathname)
  const dateLabel = now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  const timeLabel = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })

  React.useEffect(() => {
    if (!isAuthenticated || !sessionReady) return
    if (currentUserRole === 'PlatformOwner') {
      if (
        pathname === '/' ||
        pathname === '/login' ||
        pathname === '/platform' ||
        pathname === '/superadmin/login' ||
        pathname === '/superadmin'
      ) {
        router.replace('/superadmin/dashboard')
        return
      }
      if (!pathname.startsWith('/superadmin') && pathname !== '/platform') {
        router.replace('/superadmin/dashboard')
        return
      }
      return
    }
    if (pathname === '/login' || pathname.startsWith('/superadmin/login')) {
      router.replace('/')
      return
    }
    if (pathname === '/') return
    const isExtraRoute = EXTRA_ROUTE_PREFIXES.some((prefix) => pathname.startsWith(prefix))
    if (isExtraRoute) return
    if (!hasTab(routeTab)) {
      router.replace('/')
    }
  }, [currentUserRole, hasTab, isAuthenticated, pathname, routeTab, router, sessionReady])

  if (!sessionReady) {
    return (
      <div className="flex min-h-screen items-center justify-center app-content-bg text-slate-600 text-sm">
        <div className="flex items-center gap-2">
          <div className="size-4 animate-spin rounded-full border-2 border-[#3867ff] border-t-transparent" />
          <span>Loading workspace session...</span>
        </div>
      </div>
    )
  }

  if (!isAuthenticated) {
    const platformLogin = pathname.startsWith('/superadmin')
    return <LoginScreen mode={platformLogin ? 'platform' : 'tenant'} />
  }

  // Standalone full-viewport printable payslip route (no sidebar/topbar)
  if (pathname.startsWith('/payroll/payslip/')) {
    return <>{children}</>
  }

  if (
    pathname !== '/' &&
    !pathname.startsWith('/superadmin') &&
    pathname !== '/login' &&
    !hasTab(routeTab)
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center app-content-bg text-slate-600 text-sm">
        Redirecting...
      </div>
    )
  }

  return (
    <div className="flex h-screen w-full overflow-hidden app-content-bg">
      {/* ─── Premium Obsidian-Indigo Sidebar (hidden when embedded in Phase 2) ─── */}
      {!embedded && (
      <aside className="glass-sidebar flex w-[260px] shrink-0 flex-col">
        {/* Brand Emblem */}
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/[0.08] px-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-cyan-500 text-white shadow-md shadow-indigo-500/25">
              <Building2 className="size-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold tracking-tight text-white">FRAMEWORK</div>
              <div className="truncate text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {currentUserRole === 'PlatformOwner' ? 'Platform Console' : 'Enterprise HRMS'}
              </div>
            </div>
          </div>
        </div>

        {/* Sectioned Navigation */}
        <div className="sidebar-nav-scroll flex-1 overflow-y-auto px-3 py-3">
          <div className="flex flex-col gap-4">
            {navSections.map((section, sIdx) => (
              <div key={section.title || sIdx} className="flex flex-col gap-1">
                {section.title && (
                  <div className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400/80">
                    {section.title}
                  </div>
                )}
                {section.items.map((item) => {
                  const isPreboardingNav = item.href.includes('tab=preboarding')
                  const active = isPreboardingNav
                    ? pathname === '/onboarding' && (typeof window !== 'undefined' && window.location.search.includes('tab=preboarding'))
                    : item.href === '/onboarding'
                    ? pathname === '/onboarding' && (typeof window === 'undefined' || !window.location.search.includes('tab=preboarding'))
                    : pathname === item.href ||
                      (item.href !== '/' && item.href !== '/superadmin' && pathname.startsWith(`${item.href}/`)) ||
                      (item.href === '/superadmin/dashboard' && (pathname === '/superadmin' || pathname === '/superadmin/dashboard'))
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`group relative flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition-all shrink-0 ${
                        active
                          ? 'glass-nav-item-active text-white font-semibold'
                          : 'glass-nav-item text-slate-400 hover:text-white'
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-gradient-to-b from-indigo-400 to-cyan-400 shadow-[0_0_10px_rgba(99,102,241,0.8)]" />
                      )}
                      <item.icon
                        className={`size-4 shrink-0 transition-transform group-hover:scale-105 ${
                          active ? 'text-indigo-400' : 'text-slate-400 group-hover:text-slate-200'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  )
                })}
              </div>
            ))}
          </div>
        </div>

        {/* Bottom User Pill */}
        <div className="shrink-0 p-3 border-t border-white/[0.08]">
          <div className="glass-profile-card flex items-center justify-between gap-2.5 rounded-xl p-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-cyan-500 text-xs font-bold text-white shadow-sm">
                {(currentUser?.name || currentUserName || 'User').charAt(0).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">{currentUser?.name || currentUserName || 'User'}</div>
                <div className="truncate text-[10px] text-slate-400 font-medium">
                  {roleLabel(currentUserRole)}
                </div>
              </div>
            </div>
            <button
              onClick={logout}
              title="Sign out"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
            >
              <LogOut className="size-3.5" />
            </button>
          </div>
        </div>
      </aside>
      )}

      {/* ─── Main Content Canvas ───────────────────────────────────────── */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden app-content-bg">
        <header
          className={`glass-header z-40 flex h-14 shrink-0 items-center justify-between px-4 sm:px-5 ${
            embedded ? 'border-b border-white/50' : ''
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {!embedded && (
              <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden">
                <Menu className="size-4" />
              </button>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-[#111827]" title={pageTitle}>
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="mx-3 hidden w-[240px] shrink-0 items-center md:flex lg:w-[280px]">
            <div className="relative w-full">
              <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                placeholder="Search…"
                className="h-9 w-full rounded-full border-white/70 bg-white/85 pl-8 pr-3 text-sm font-medium text-[#101B35] placeholder:text-slate-400 shadow-sm focus:border-[#3867FF]/40 focus:ring-2 focus:ring-[#3867FF]/20"
              />
            </div>
          </div>

          <div className="ml-auto flex shrink-0 items-center justify-end gap-2">
            {currentUserRole !== 'PlatformOwner' && <WebClockInHeaderWidget />}
            {currentUserRole !== 'PlatformOwner' && (
              <button
                type="button"
                onClick={() => openHrmsTutorialHub('full-workflow')}
                title="Open HRMS Interactive Tutorial & Guide"
                aria-label="Open HRMS Interactive Tutorial & Guide"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 px-2.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                <HelpCircle className="size-3.5" />
                <span className="hidden sm:inline">Guide</span>
              </button>
            )}
            {!embedded && (
              <div className="hidden items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-[#6B7280] xl:flex">
                <span>{dateLabel}</span>
                <span className="text-gray-300">•</span>
                <span className="font-semibold text-[#111827]">{timeLabel}</span>
              </div>
            )}
            <NotificationDropdown />
            {!embedded && (
              <>
                <div className="hidden h-6 w-px bg-gray-200 sm:block" />
                <div className="hidden items-center gap-2 sm:flex">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-rose-400 text-xs font-bold text-white">
                    {(currentUser?.name || 'User')
                      .split(' ')
                      .map((part) => part[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase()}
                  </div>
                  <div className="hidden max-w-[120px] text-left lg:block">
                    <div className="truncate text-xs font-semibold leading-tight text-[#111827]">
                      {currentUser?.name || currentUserName || 'User'}
                    </div>
                    <div className="truncate text-[10px] font-medium text-[#6B7280]">
                      {roleLabel(currentUserRole)}
                    </div>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={logout}
                  title="Sign out"
                  className="text-slate-500 hover:bg-[#eef2ff] hover:text-[#3867ff]"
                >
                  <LogOut className="size-4" />
                </Button>
              </>
            )}
          </div>
        </header>

        <div
          className={`app-content-bg min-h-0 flex-1 overflow-x-hidden overflow-y-auto ${
            embedded ? 'ph2-hrms-page' : ''
          }`}
        >
          <TermsAcceptanceModal />
          <HrmsDialogHost />
          <HrmsTutorialController />
          {children}
        </div>
      </main>
    </div>
  )
}
