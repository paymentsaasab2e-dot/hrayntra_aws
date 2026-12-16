'use client';

import React, { useState, useEffect, useRef, useCallback, useLayoutEffect } from 'react';
import Link from 'next/link';
import { createPortal } from 'react-dom';
import { usePathname, useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  NAV_ICON_ACCENTS,
  type HrmsNavGroup,
  type NavAccent,
  isHrmsGroupActive,
} from '../../lib/navConfig';

// ─── Nav Item ─────────────────────────────────────────────────────────────────
interface NavItemProps {
  icon: React.ElementType;
  label: string;
  href?: string;
  active?: boolean;
  collapsed: boolean;
  badge?: number;
  onNavigate?: () => void;
  /** Colored icon treatment in the dark sidebar */
  accent?: keyof typeof NAV_ICON_ACCENTS;
  /** Renders the row indented as a child of a collapsible group */
  nested?: boolean;
}

export const NavItem = ({ icon: Icon, label, href, active, collapsed, badge, onNavigate, accent = 'sky', nested = false }: NavItemProps) => {
  const pathname = usePathname();
  const isActive = active || (href && pathname === href);
  const tone = NAV_ICON_ACCENTS[accent] || NAV_ICON_ACCENTS.sky;

  const content = (
    <div
      data-sidenav-nav-item="true"
      data-active={isActive ? 'true' : 'false'}
      className={`relative flex items-center ${nested ? 'h-9' : 'h-10'} rounded-xl ${nested ? (collapsed ? 'mx-2' : 'ml-5 mr-2') : 'mx-2'} my-px ${collapsed ? 'px-2 justify-center' : 'pl-2 pr-2'} cursor-pointer transition-all duration-150 group
        ${isActive
          ? 'bg-white/[0.08] text-white border border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
          : 'text-[#8899AA] border border-transparent hover:bg-white/[0.04] hover:text-white'
        }`}
    >
      {isActive && (
        <div className="absolute -left-[3px] top-1/2 -translate-y-1/2 w-1 h-6 bg-emerald-400 rounded-r-full shadow-[0_0_10px_rgba(52,211,153,0.55)]" />
      )}

      <div
        className={`flex items-center justify-center shrink-0 rounded-lg transition-all duration-150 ${collapsed ? 'h-7 w-7' : 'mr-2 h-7 w-7'} ${
          isActive ? tone.activeWrap : `${tone.activeWrap} opacity-70`
        }`}
      >
        <Icon
          size={15}
          strokeWidth={isActive ? 1.9 : 1.5}
          className={isActive ? tone.activeIcon : tone.idle}
        />
      </div>

      {!collapsed && (
        <span className={`text-[12.5px] whitespace-nowrap overflow-hidden tracking-normal ${isActive ? 'font-medium text-white' : 'font-normal'}`}>
          {label}
        </span>
      )}

      {!collapsed && badge ? (
        <span className="ml-auto bg-orange-500/15 text-orange-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-orange-400/25">
          {badge}
        </span>
      ) : null}

      {/* Tooltip on collapsed */}
      {collapsed && (
        <div className="absolute left-full ml-3 px-2.5 py-1.5 bg-[#0A1929] text-white text-xs rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-150 z-50 whitespace-nowrap shadow-xl border border-white/10">
          {label}
          <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-[#0A1929]" />
        </div>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} onClick={onNavigate} className="block">
        {content}
      </Link>
    );
  }

  return content;
};
// ─── Collapsible Nav Group ────────────────────────────────────────────────────
interface NavFlyoutItemConfig {
  icon: React.ElementType;
  label: string;
  href: string;
  accent?: keyof typeof NAV_ICON_ACCENTS;
}

interface NavFlyoutSection {
  title: string;
  items: NavFlyoutItemConfig[];
}

interface NavGroupFlyoutProps {
  icon: React.ElementType;
  /** Optional PNG/SVG from `/public` — used instead of the Lucide icon when set. */
  imageSrc?: string;
  label: string;
  collapsed: boolean;
  accent?: keyof typeof NAV_ICON_ACCENTS;
  active?: boolean;
  items?: NavFlyoutItemConfig[];
  /** Optional grouped flyout (e.g. HRMS People / Time & work). */
  sections?: NavFlyoutSection[];
  onNavigate?: () => void;
  /** Mobile overlay: expand children in the drawer instead of a side flyout. */
  expandInline?: boolean;
}

const FLYOUT_PANEL_WIDTH = 196;
const FLYOUT_PANEL_WIDTH_SECTIONED = 212;
const FLYOUT_GAP = 8;
const FLYOUT_EDGE = 8;
/** Dense row height used for viewport clamping (label + py-1 + gap). */
const FLYOUT_ROW_H = 32;
const FLYOUT_HEADER_H = 28;
const FLYOUT_SECTION_H = 22;

function isFlyoutPathActive(pathname: string | null, itemPath: string) {
  if (!pathname) return false;
  // Exact match for HRMS root so Dashboard is not active on every /hrms/* page.
  if (itemPath === '/hrms') return pathname === '/hrms' || pathname === '/hrms/';
  return pathname === itemPath || pathname.startsWith(`${itemPath}/`);
}

function renderFlyoutLink({
  item,
  accent,
  tone,
  denseList,
  pathname,
  searchParams,
  onNavigate,
  setOpen,
}: {
  item: NavFlyoutItemConfig;
  accent: keyof typeof NAV_ICON_ACCENTS;
  tone: (typeof NAV_ICON_ACCENTS)[string];
  denseList: boolean;
  pathname: string | null;
  searchParams: ReturnType<typeof useSearchParams>;
  onNavigate?: () => void;
  setOpen: (open: boolean) => void;
}) {
  const ItemIcon = item.icon;
  const itemTone = NAV_ICON_ACCENTS[item.accent || accent] || tone;
  const [itemPath, itemQuery] = item.href.split('?');
  const pathActive = isFlyoutPathActive(pathname, itemPath);
  const wantedParams = new URLSearchParams(itemQuery || '');
  const wantedMailbox = wantedParams.get('mailbox');
  const wantedScope = wantedParams.get('scope');
  const currentMailbox = searchParams.get('mailbox');
  const currentScope = searchParams.get('scope');
  const isActive = wantedMailbox
    ? pathActive && (currentMailbox || 'gmail') === wantedMailbox
    : wantedScope
      ? pathActive && currentScope === wantedScope
      : pathActive && (itemPath === '/client' ? currentScope !== 'recruitment' : true);

  return (
    <Link
      key={item.href}
      href={item.href}
      data-flyout-active={isActive ? 'true' : 'false'}
      onClick={() => {
        onNavigate?.();
        setOpen(false);
      }}
      className={`group/item relative flex items-center gap-2 rounded-lg px-2 text-[12px] transition-all duration-150 ${
        denseList ? 'py-1' : 'py-1.5'
      } ${
        isActive
          ? 'bg-white/[0.1] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
          : 'text-[#94a3b8] hover:bg-white/[0.06] hover:text-white'
      }`}
    >
      {isActive && (
        <span className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.5)]" />
      )}
      <span
        className={`flex shrink-0 items-center justify-center rounded-md transition-all duration-150 ${
          denseList ? 'h-6 w-6' : 'h-7 w-7'
        } ${isActive ? itemTone.activeWrap : `${itemTone.activeWrap} opacity-70`}`}
      >
        <ItemIcon
          size={denseList ? 13 : 14}
          strokeWidth={isActive ? 1.85 : 1.5}
          className={isActive ? itemTone.activeIcon : itemTone.idle}
        />
      </span>
      <span className={`min-w-0 truncate ${isActive ? 'font-medium tracking-normal' : 'font-normal'}`}>
        {item.label}
      </span>
    </Link>
  );
}

export const NavGroupFlyout = ({
  icon: Icon,
  imageSrc,
  label,
  collapsed,
  accent = 'sky',
  active = false,
  items = [],
  sections,
  onNavigate,
  expandInline = false,
}: NavGroupFlyoutProps) => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [panelStyle, setPanelStyle] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const tone = NAV_ICON_ACCENTS[accent] || NAV_ICON_ACCENTS.sky;
  const flatItems = sections?.length
    ? sections.flatMap((section) => section.items)
    : items;
  const sectionCount = sections?.length || 0;
  const denseList = flatItems.length > 10;
  const panelWidth = sectionCount > 0 ? FLYOUT_PANEL_WIDTH_SECTIONED : FLYOUT_PANEL_WIDTH;

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const naturalHeight = Math.max(
      flatItems.length * FLYOUT_ROW_H + FLYOUT_HEADER_H + sectionCount * FLYOUT_SECTION_H + 12,
      80,
    );
    const maxHeight = Math.max(160, viewportH - FLYOUT_EDGE * 2);
    const panelHeight = Math.min(naturalHeight, maxHeight);
    // Prefer aligning to the trigger; if that would clip the bottom, shift up.
    const top = Math.max(
      FLYOUT_EDGE,
      Math.min(rect.top, viewportH - panelHeight - FLYOUT_EDGE),
    );
    const sidenavRight = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--ph2-sidenav-w') || '',
    );
    const besideLeft = Number.isFinite(sidenavRight) && sidenavRight > 0 ? sidenavRight + FLYOUT_GAP : rect.right + FLYOUT_GAP;
    const left = Math.max(FLYOUT_EDGE, Math.min(besideLeft, viewportW - panelWidth - FLYOUT_EDGE));
    setPanelStyle({ top, left, maxHeight: panelHeight });
  }, [flatItems.length, sectionCount, panelWidth]);

  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openFlyout = () => {
    if (!flatItems.length) return;
    clearCloseTimer();
    computePosition();
    setOpen(true);
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 120);
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
  }, [open, computePosition, collapsed]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => computePosition();
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, computePosition]);

  useEffect(() => () => clearCloseTimer(), []);

  // Keep the active HRMS/CRM tab visible inside the capped scroll panel.
  useLayoutEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>('[data-flyout-active="true"]');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [open, pathname]);

  const flyoutPanel =
    open && typeof window !== 'undefined' && panelStyle && flatItems.length
      ? createPortal(
          <div
            ref={panelRef}
            style={{
              position: 'fixed',
              top: panelStyle.top,
              left: panelStyle.left,
              width: panelWidth,
              maxHeight: panelStyle.maxHeight,
              zIndex: 1000,
            }}
            className="relative flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d1a2d]/95 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.4)] backdrop-blur-xl ring-1 ring-white/[0.04]"
            onMouseEnter={openFlyout}
            onMouseLeave={scheduleClose}
          >
            {/* Arrow pointing to sidebar */}
            <div
              className="pointer-events-none absolute -left-1.5 top-4 h-3 w-3 rotate-45 border-b border-l border-white/[0.08] bg-[#0d1a2d]/95"
              aria-hidden
            />
            <p className="shrink-0 px-2 pb-1 pt-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-slate-500">
              {label}
            </p>
            <div
              ref={listRef}
              className="sidenav-scrollbar flex min-h-0 flex-1 flex-col gap-px overflow-y-auto overscroll-contain pr-0.5"
            >
              {sections?.length
                ? sections.map((section) => (
                    <div key={section.title} className="mb-1">
                      <p className="px-2 pb-0.5 pt-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-slate-500/90">
                        {section.title}
                      </p>
                      <div className="flex flex-col gap-px">
                        {section.items.map((item) =>
                          renderFlyoutLink({
                            item,
                            accent,
                            tone,
                            denseList,
                            pathname,
                            searchParams,
                            onNavigate,
                            setOpen,
                          }),
                        )}
                      </div>
                    </div>
                  ))
                : items.map((item) =>
                    renderFlyoutLink({
                      item,
                      accent,
                      tone,
                      denseList,
                      pathname,
                      searchParams,
                      onNavigate,
                      setOpen,
                    }),
                  )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <div
        ref={triggerRef}
        onMouseEnter={expandInline ? undefined : openFlyout}
        onMouseLeave={expandInline ? undefined : scheduleClose}
        onClick={() => {
          if (expandInline) {
            setOpen((prev) => !prev);
            return;
          }
          if (open) {
            setOpen(false);
          } else {
            openFlyout();
          }
        }}
        className="relative"
      >
        <div
          className={[
            'relative mx-2 my-px flex h-10 cursor-pointer items-center rounded-xl transition-all duration-150 group',
            collapsed ? 'justify-center px-2' : 'pl-2 pr-2',
            active
              ? 'border border-transparent bg-gradient-to-r from-[#3867FF] to-[#7864FF] text-white shadow-[0_10px_22px_-8px_rgba(56,103,255,0.85)]'
              : open
                ? 'border border-white/20 bg-white/[0.08] text-white'
                : 'border border-transparent text-[#8899AA] hover:bg-white/[0.04] hover:text-white',
          ].join(' ')}
        >
          {active ? (
            <div className="absolute left-0 top-1/2 h-6 w-0.5 -translate-y-1/2 rounded-full bg-white/85" />
          ) : null}
          <div
            className={[
              'flex shrink-0 items-center justify-center rounded-lg transition-all duration-150',
              collapsed ? 'h-7 w-7' : 'mr-2 h-7 w-7',
              active ? 'bg-white/20' : open ? tone.activeWrap : `${tone.activeWrap} opacity-70`,
            ].join(' ')}
          >
            {imageSrc ? (
              <img
                src={imageSrc}
                alt=""
                aria-hidden
                className="h-[18px] w-[18px] object-contain"
              />
            ) : (
              <Icon
                size={17}
                strokeWidth={active || open ? 2 : 1.6}
                className={active ? 'text-white' : open ? tone.activeIcon : tone.idle}
              />
            )}
          </div>

          {!collapsed && (
            <span className={`overflow-hidden whitespace-nowrap text-[12.5px] tracking-normal ${active || open ? 'font-medium text-white' : 'font-normal'}`}>
              {label}
            </span>
          )}

          {collapsed && !open && (
            <div className="pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-lg border border-white/10 bg-[#0A1929] px-2.5 py-1.5 text-xs text-white opacity-0 shadow-xl transition-all duration-150 group-hover:opacity-100">
              {label}
              <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-[#0A1929]" />
            </div>
          )}
        </div>
      </div>
      {expandInline && open
        ? (
            <div
              className={`sidenav-scrollbar mx-1 overflow-y-auto overscroll-contain ${
                denseList ? 'max-h-[min(52vh,420px)]' : 'max-h-[min(60vh,480px)]'
              }`}
            >
              {sections?.length
                ? sections.map((section) => (
                    <div key={section.title}>
                      <p className="ml-5 mr-2 mt-2 px-1 text-[9px] font-semibold uppercase tracking-[0.1em] text-[#6B7C8C]">
                        {section.title}
                      </p>
                      {section.items.map((item) => (
                        <NavItem
                          key={item.href}
                          icon={item.icon}
                          label={item.label}
                          href={item.href}
                          collapsed={false}
                          onNavigate={onNavigate}
                          accent={item.accent || accent}
                          nested
                        />
                      ))}
                    </div>
                  ))
                : items.map((item) => (
                    <NavItem
                      key={item.href}
                      icon={item.icon}
                      label={item.label}
                      href={item.href}
                      collapsed={false}
                      onNavigate={onNavigate}
                      accent={item.accent || accent}
                      nested
                    />
                  ))}
            </div>
          )
        : flyoutPanel}
    </>
  );
};
interface NavGroupProps {
  icon: React.ElementType;
  label: string;
  collapsed: boolean;
  accent?: keyof typeof NAV_ICON_ACCENTS;
  /** Opens the group automatically when one of its routes is active */
  forceOpen?: boolean;
  children: React.ReactNode;
}

export const NavGroup = ({ icon: Icon, label, collapsed, accent = 'sky', forceOpen = false, children }: NavGroupProps) => {
  const [isOpen, setIsOpen] = useState(forceOpen);
  const tone = NAV_ICON_ACCENTS[accent] || NAV_ICON_ACCENTS.sky;

  useEffect(() => {
    if (forceOpen) setIsOpen(true);
  }, [forceOpen]);

  return (
    <>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        className="block w-full text-left focus:outline-none"
      >
        <div
          className={`relative flex items-center h-10 rounded-xl mx-2 my-px ${collapsed ? 'px-2 justify-center' : 'pl-2 pr-2'} cursor-pointer transition-all duration-150 group
            ${isOpen
              ? 'bg-white/[0.05] text-white border border-white/10'
              : 'text-[#8899AA] border border-transparent hover:bg-white/[0.04] hover:text-white'
            }`}
        >
          <div
            className={`flex items-center justify-center shrink-0 rounded-lg transition-all duration-150 ${collapsed ? 'h-7 w-7' : 'mr-2 h-7 w-7'} ${
              isOpen ? tone.activeWrap : `${tone.activeWrap} opacity-70`
            }`}
          >
            <Icon
              size={15}
              strokeWidth={isOpen ? 1.9 : 1.5}
              className={isOpen ? tone.activeIcon : tone.idle}
            />
          </div>

          {!collapsed && (
            <>
              <span className={`text-[12.5px] whitespace-nowrap overflow-hidden tracking-normal ${isOpen ? 'font-medium text-white' : 'font-normal'}`}>
                {label}
              </span>
              <ChevronDown
                size={14}
                className={`ml-auto shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-0 text-white' : '-rotate-90 text-[#4A6070]'}`}
              />
            </>
          )}

          {collapsed && (
            <div className="absolute left-full ml-3 px-2.5 py-1.5 bg-[#0A1929] text-white text-xs rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-150 z-50 whitespace-nowrap shadow-xl border border-white/10">
              {label}
              <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-[#0A1929]" />
            </div>
          )}
        </div>
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.4, 0, 0.2, 1] }}
            className="overflow-hidden"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

// ─── HRMS cascading flyout: HRMS → groups → sub-tabs ─────────────────────────
const HRMS_L1_WIDTH = 176;
const HRMS_L2_WIDTH = 196;

interface HrmsCascadingFlyoutProps {
  icon: React.ElementType;
  label?: string;
  collapsed: boolean;
  accent?: NavAccent;
  active?: boolean;
  groups: HrmsNavGroup[];
  onNavigate?: () => void;
  expandInline?: boolean;
}

export const HrmsCascadingFlyout = ({
  icon: Icon,
  label = 'HRMS',
  collapsed,
  accent = 'indigo',
  active = false,
  groups,
  onNavigate,
  expandInline = false,
}: HrmsCascadingFlyoutProps) => {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null);
  const [inlineOpenGroup, setInlineOpenGroup] = useState<string | null>(null);
  const [l1Style, setL1Style] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const [l2Style, setL2Style] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const l1Ref = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<number | null>(null);
  const tone = NAV_ICON_ACCENTS[accent] || NAV_ICON_ACCENTS.indigo;
  const hoveredGroup = groups.find((g) => g.label === hoveredLabel) || null;

  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
      setHoveredLabel(null);
    }, 140);
  };

  const computeL1 = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const naturalHeight = Math.max(groups.length * FLYOUT_ROW_H + FLYOUT_HEADER_H + 12, 80);
    const maxHeight = Math.max(160, viewportH - FLYOUT_EDGE * 2);
    const panelHeight = Math.min(naturalHeight, maxHeight);
    const top = Math.max(FLYOUT_EDGE, Math.min(rect.top, viewportH - panelHeight - FLYOUT_EDGE));
    const sidenavRight = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--ph2-sidenav-w') || '',
    );
    const besideLeft =
      Number.isFinite(sidenavRight) && sidenavRight > 0 ? sidenavRight + FLYOUT_GAP : rect.right + FLYOUT_GAP;
    const left = Math.max(FLYOUT_EDGE, Math.min(besideLeft, viewportW - HRMS_L1_WIDTH - FLYOUT_EDGE));
    setL1Style({ top, left, maxHeight: panelHeight });
  }, [groups.length]);

  const computeL2 = useCallback(
    (groupLabel: string) => {
      const l1 = l1Ref.current;
      if (!l1) return;
      const group = groups.find((g) => g.label === groupLabel);
      if (!group?.items.length) {
        setL2Style(null);
        return;
      }
      const row = Array.from(l1.querySelectorAll<HTMLElement>('[data-hrms-group]')).find(
        (el) => el.getAttribute('data-hrms-group') === groupLabel,
      );
      const anchor = row?.getBoundingClientRect() || l1.getBoundingClientRect();
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      const naturalHeight = Math.max(group.items.length * FLYOUT_ROW_H + FLYOUT_HEADER_H + 12, 80);
      const maxHeight = Math.max(140, viewportH - FLYOUT_EDGE * 2);
      const panelHeight = Math.min(naturalHeight, maxHeight);
      const top = Math.max(FLYOUT_EDGE, Math.min(anchor.top, viewportH - panelHeight - FLYOUT_EDGE));
      const preferredLeft = (l1Style?.left || 0) + HRMS_L1_WIDTH + FLYOUT_GAP;
      const left = Math.max(
        FLYOUT_EDGE,
        Math.min(preferredLeft, viewportW - HRMS_L2_WIDTH - FLYOUT_EDGE),
      );
      setL2Style({ top, left, maxHeight: panelHeight });
    },
    [groups, l1Style?.left],
  );

  const openFlyout = () => {
    clearCloseTimer();
    computeL1();
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    computeL1();
  }, [open, computeL1, collapsed]);

  useLayoutEffect(() => {
    if (!open || !hoveredLabel) {
      setL2Style(null);
      return;
    }
    computeL2(hoveredLabel);
  }, [open, hoveredLabel, computeL2]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => {
      computeL1();
      if (hoveredLabel) computeL2(hoveredLabel);
    };
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, hoveredLabel, computeL1, computeL2]);

  useEffect(() => () => clearCloseTimer(), []);

  const closeAll = () => {
    setOpen(false);
    setHoveredLabel(null);
  };

  const l1Panel =
    open && !expandInline && typeof window !== 'undefined' && l1Style
      ? createPortal(
          <div
            ref={l1Ref}
            style={{
              position: 'fixed',
              top: l1Style.top,
              left: l1Style.left,
              width: HRMS_L1_WIDTH,
              maxHeight: l1Style.maxHeight,
              zIndex: 1000,
            }}
            className="relative flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d1a2d]/95 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.4)] backdrop-blur-xl ring-1 ring-white/[0.04]"
            onMouseEnter={openFlyout}
            onMouseLeave={scheduleClose}
          >
            <div
              className="pointer-events-none absolute -left-1.5 top-4 h-3 w-3 rotate-45 border-b border-l border-white/[0.08] bg-[#0d1a2d]/95"
              aria-hidden
            />
            <p className="shrink-0 px-2 pb-1 pt-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-slate-500">
              {label}
            </p>
            <div className="sidenav-scrollbar flex min-h-0 flex-1 flex-col gap-px overflow-y-auto overscroll-contain">
              {groups.map((group) => {
                const GroupIcon = group.icon;
                const groupTone = NAV_ICON_ACCENTS[group.accent] || tone;
                const groupActive = isHrmsGroupActive(pathname || '', group);
                const hasChildren = group.items.length > 0;
                const isHot = hoveredLabel === group.label;

                if (group.href && !hasChildren) {
                  return (
                    <Link
                      key={group.label}
                      href={group.href}
                      data-hrms-group={group.label}
                      onMouseEnter={() => setHoveredLabel(null)}
                      onClick={() => {
                        onNavigate?.();
                        closeAll();
                      }}
                      className={`relative flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] transition-all duration-150 ${
                        groupActive
                          ? 'bg-white/[0.1] text-white'
                          : 'text-[#94a3b8] hover:bg-white/[0.06] hover:text-white'
                      }`}
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                          groupActive ? groupTone.activeWrap : `${groupTone.activeWrap} opacity-70`
                        }`}
                      >
                        <GroupIcon
                          size={13}
                          strokeWidth={groupActive ? 1.85 : 1.5}
                          className={groupActive ? groupTone.activeIcon : groupTone.idle}
                        />
                      </span>
                      <span className={`min-w-0 truncate ${groupActive ? 'font-medium' : ''}`}>
                        {group.label}
                      </span>
                    </Link>
                  );
                }

                return (
                  <button
                    key={group.label}
                    type="button"
                    data-hrms-group={group.label}
                    onMouseEnter={() => setHoveredLabel(group.label)}
                    className={`relative flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-all duration-150 ${
                      groupActive || isHot
                        ? 'bg-white/[0.1] text-white'
                        : 'text-[#94a3b8] hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    {(groupActive || isHot) && (
                      <span className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-emerald-400" />
                    )}
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                        groupActive || isHot
                          ? groupTone.activeWrap
                          : `${groupTone.activeWrap} opacity-70`
                      }`}
                    >
                      <GroupIcon
                        size={13}
                        strokeWidth={groupActive || isHot ? 1.85 : 1.5}
                        className={
                          groupActive || isHot ? groupTone.activeIcon : groupTone.idle
                        }
                      />
                    </span>
                    <span className={`min-w-0 flex-1 truncate ${groupActive || isHot ? 'font-medium' : ''}`}>
                      {group.label}
                    </span>
                    <ChevronRight size={12} className="shrink-0 text-slate-500" />
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )
      : null;

  const l2Panel =
    open &&
    !expandInline &&
    typeof window !== 'undefined' &&
    l2Style &&
    hoveredGroup?.items.length
      ? createPortal(
          <div
            style={{
              position: 'fixed',
              top: l2Style.top,
              left: l2Style.left,
              width: HRMS_L2_WIDTH,
              maxHeight: l2Style.maxHeight,
              zIndex: 1001,
            }}
            className="relative flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#0d1a2d]/95 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.4)] backdrop-blur-xl ring-1 ring-white/[0.04]"
            onMouseEnter={() => {
              clearCloseTimer();
              setHoveredLabel(hoveredGroup.label);
            }}
            onMouseLeave={scheduleClose}
          >
            <p className="shrink-0 px-2 pb-1 pt-0.5 text-[10px] font-medium uppercase tracking-[0.08em] text-slate-500">
              {hoveredGroup.label}
            </p>
            <div className="sidenav-scrollbar flex min-h-0 flex-1 flex-col gap-px overflow-y-auto overscroll-contain">
              {hoveredGroup.items.map((item) => {
                const ItemIcon = item.icon;
                const itemTone = NAV_ICON_ACCENTS[item.accent] || tone;
                const isActive = isFlyoutPathActive(pathname, item.href.split('?')[0]);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => {
                      onNavigate?.();
                      closeAll();
                    }}
                    className={`relative flex items-center gap-2 rounded-lg px-2 py-1 text-[12px] transition-all duration-150 ${
                      isActive
                        ? 'bg-white/[0.1] text-white'
                        : 'text-[#94a3b8] hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-emerald-400" />
                    )}
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                        isActive ? itemTone.activeWrap : `${itemTone.activeWrap} opacity-70`
                      }`}
                    >
                      <ItemIcon
                        size={13}
                        strokeWidth={isActive ? 1.85 : 1.5}
                        className={isActive ? itemTone.activeIcon : itemTone.idle}
                      />
                    </span>
                    <span className={`min-w-0 truncate ${isActive ? 'font-medium' : ''}`}>
                      {item.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <div
        ref={triggerRef}
        onMouseEnter={expandInline ? undefined : openFlyout}
        onMouseLeave={expandInline ? undefined : scheduleClose}
        onClick={() => {
          if (expandInline) {
            setOpen((prev) => !prev);
            return;
          }
          if (open) closeAll();
          else openFlyout();
        }}
        className="relative"
      >
        <div
          className={[
            'relative mx-2 my-px flex h-10 cursor-pointer items-center rounded-xl transition-all duration-150 group',
            collapsed ? 'justify-center px-2' : 'pl-2 pr-2',
            active
              ? 'border border-transparent bg-gradient-to-r from-[#3867FF] to-[#7864FF] text-white shadow-[0_10px_22px_-8px_rgba(56,103,255,0.85)]'
              : open
                ? 'border border-white/20 bg-white/[0.08] text-white'
                : 'border border-transparent text-[#8899AA] hover:bg-white/[0.04] hover:text-white',
          ].join(' ')}
        >
          {active ? (
            <div className="absolute left-0 top-1/2 h-6 w-0.5 -translate-y-1/2 rounded-full bg-white/85" />
          ) : null}
          <div
            className={[
              'flex shrink-0 items-center justify-center rounded-lg transition-all duration-150',
              collapsed ? 'h-7 w-7' : 'mr-2 h-7 w-7',
              active ? 'bg-white/20' : open ? tone.activeWrap : `${tone.activeWrap} opacity-70`,
            ].join(' ')}
          >
            <Icon
              size={17}
              strokeWidth={active || open ? 2 : 1.6}
              className={active ? 'text-white' : open ? tone.activeIcon : tone.idle}
            />
          </div>
          {!collapsed && (
            <span
              className={`overflow-hidden whitespace-nowrap text-[12.5px] tracking-normal ${
                active || open ? 'font-medium text-white' : 'font-normal'
              }`}
            >
              {label}
            </span>
          )}
          {collapsed && !open && (
            <div className="pointer-events-none absolute left-full z-50 ml-3 whitespace-nowrap rounded-lg border border-white/10 bg-[#0A1929] px-2.5 py-1.5 text-xs text-white opacity-0 shadow-xl transition-all duration-150 group-hover:opacity-100">
              {label}
              <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-[#0A1929]" />
            </div>
          )}
        </div>
      </div>

      {expandInline && open ? (
        <div className="sidenav-scrollbar mx-1 max-h-[min(52vh,420px)] overflow-y-auto overscroll-contain">
          {groups.map((group) => {
            const hasChildren = group.items.length > 0;
            if (group.href && !hasChildren) {
              return (
                <NavItem
                  key={group.label}
                  icon={group.icon}
                  label={group.label}
                  href={group.href}
                  collapsed={false}
                  onNavigate={onNavigate}
                  accent={group.accent}
                  nested
                />
              );
            }
            const expanded = inlineOpenGroup === group.label;
            return (
              <div key={group.label}>
                <button
                  type="button"
                  onClick={() =>
                    setInlineOpenGroup((prev) => (prev === group.label ? null : group.label))
                  }
                  className="mx-2 my-px flex h-9 w-[calc(100%-1rem)] items-center gap-2 rounded-xl px-2 text-left text-[12px] text-[#8899AA] hover:bg-white/[0.04] hover:text-white"
                >
                  <span className="min-w-0 flex-1 truncate font-medium">{group.label}</span>
                  <ChevronDown
                    size={12}
                    className={`shrink-0 transition-transform ${expanded ? 'rotate-0' : '-rotate-90'}`}
                  />
                </button>
                {expanded &&
                  group.items.map((item) => (
                    <NavItem
                      key={item.href}
                      icon={item.icon}
                      label={item.label}
                      href={item.href}
                      collapsed={false}
                      onNavigate={onNavigate}
                      accent={item.accent || group.accent}
                      nested
                    />
                  ))}
              </div>
            );
          })}
        </div>
      ) : (
        <>
          {l1Panel}
          {l2Panel}
        </>
      )}
    </>
  );
};

