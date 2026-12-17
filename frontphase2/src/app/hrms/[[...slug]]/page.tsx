'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { getAccessToken, getTenantDbName, resolveApiBase } from '@/lib/api/core';

/**
 * HRMS module in Phase 2 (same product line as CRM / Recruitment).
 * Phase 2 login only (SSO).
 *
 * Local: iframe → :3002 directly so Next HMR WebSocket works
 * (proxying via :3001/hrms-app cannot upgrade ws://…/webpack-hmr).
 * Deployed: same-origin `/hrms-app` rewrite.
 */
function resolveHrmsEmbed() {
  const configured = (
    typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_HRMS_ORIGIN || '' : ''
  )
    .trim()
    .replace(/\/$/, '');

  if (configured) {
    if (configured.endsWith('/hrms-app')) {
      return {
        origin: configured.slice(0, -'/hrms-app'.length) || configured,
        basePath: '/hrms-app',
      };
    }
    // Bare host (e.g. http://127.0.0.1:3002) — HRMS always uses basePath /hrms-app in Phase 2.
    return { origin: configured, basePath: '/hrms-app' };
  }

  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    const isLocal = host === 'localhost' || host === '127.0.0.1';
    if (isLocal) {
      const port = String(process.env.NEXT_PUBLIC_HRMS_FE_PORT || '3002').replace(/\D/g, '') || '3002';
      return { origin: `http://127.0.0.1:${port}`, basePath: '/hrms-app' };
    }
    return { origin: window.location.origin, basePath: '/hrms-app' };
  }

  // SSR placeholder — real values set on client before iframe mounts.
  return { origin: '', basePath: '/hrms-app' };
}

const BRIDGE_MSG = 'hrms:phase2-session';
const NAV_MSG = 'hrms:navigate';
const BRIDGE_CACHE_KEY = 'hrms:bridge-cache';

type BridgePayload = { token: string; user: unknown; cachedAt: number };

function readCachedBridge(): { token: string; user: unknown } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(BRIDGE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BridgePayload;
    // Reuse for 10 minutes to avoid re-bridging on soft remounts.
    if (!parsed?.token || Date.now() - (parsed.cachedAt || 0) > 10 * 60_000) return null;
    return { token: parsed.token, user: parsed.user };
  } catch {
    return null;
  }
}

function writeCachedBridge(token: string, user: unknown) {
  try {
    sessionStorage.setItem(
      BRIDGE_CACHE_KEY,
      JSON.stringify({ token, user, cachedAt: Date.now() } satisfies BridgePayload),
    );
  } catch {
    /* ignore */
  }
}

function isAllowedHrmsMessageOrigin(origin: string, embedOrigin: string) {
  if (!origin) return false;
  if (origin === embedOrigin) return true;
  if (origin === 'http://localhost:3002' || origin === 'http://127.0.0.1:3002') return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host.endsWith('.hryantra.com') || host.endsWith('.poyeso.com');
  } catch {
    return false;
  }
}

export default function HrmsEmbedPage() {
  const params = useParams<{ slug?: string[] }>();
  const router = useRouter();
  const slug = Array.isArray(params?.slug) ? params.slug : [];
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [bridge, setBridge] = useState<{ token: string; user: unknown } | null>(() => readCachedBridge());
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [iframeReady, setIframeReady] = useState(false);
  /** Locked once — changing this remounts HRMS and re-hydrates the whole store. */
  const [stableSrc, setStableSrc] = useState<string | null>(null);
  const lastNavPathRef = useRef<string | null>(null);
  /** True while parent URL is catching up to an iframe-driven navigation (avoid bounce-back). */
  const syncingFromIframeRef = useRef(false);
  const embedRef = useRef(resolveHrmsEmbed());

  const pathOnly = useMemo(() => {
    const raw = slug.length ? `/${slug.map(encodeURIComponent).join('/')}` : '/';
    const aliases: Record<string, string> = {
      '/holidays': '/time-off',
      '/holiday': '/time-off',
      '/shifts': '/roster',
      '/shift': '/roster',
      '/employee': '/employees',
      '/org': '/org-structure',
      '/orgchart': '/org-chart',
      '/exit': '/my-exit',
      '/separation': '/separations',
    };
    return aliases[raw] || raw;
  }, [slug]);

  // Build iframe URL once after bridge is ready (first path becomes the boot route).
  useEffect(() => {
    if (!bridge?.token || stableSrc) return;
    const embed = resolveHrmsEmbed();
    embedRef.current = embed;
    if (!embed.origin) return;

    const root = `${embed.origin}${embed.basePath}`.replace(/\/$/, '');
    const url = new URL(`${root}${pathOnly === '/' ? '/' : pathOnly}`);
    url.searchParams.set('embed', '1');
    url.searchParams.set('sso', '1');
    url.hash = `hrms_token=${encodeURIComponent(bridge.token)}`;
    setStableSrc(url.toString());
    lastNavPathRef.current = pathOnly;
  }, [bridge, pathOnly, stableSrc]);

  useEffect(() => {
    let cancelled = false;
    async function loadBridge() {
      setBridgeError(null);
      const token = getAccessToken();
      if (!token) {
        setBridgeError('Phase 2 session missing — log in to the employer workspace first.');
        return;
      }
      // Warm cache is fine for UI; still refresh token in background.
      try {
        const tenantDbName = getTenantDbName() || '';
        // Must use resolveApiBase() — LOCAL_API_BASE (127.0.0.1) fails on testing/prod.
        const apiBase = resolveApiBase();
        const res = await fetch(`${apiBase}/hrms/session`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...(tenantDbName ? { 'x-tenant-db-name': tenantDbName } : {}),
          },
          credentials: 'include',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.token) {
          if (!cancelled && !bridge) {
            setBridgeError(
              data?.message ||
                'Could not open HRMS with your Phase 2 session. Ensure HRMS is enabled and the backend bridge is running.',
            );
          }
          return;
        }
        if (!cancelled) {
          const next = { token: data.token as string, user: data.user };
          setBridge(next);
          writeCachedBridge(next.token, next.user);
        }
      } catch (err) {
        if (!cancelled && !bridge) {
          setBridgeError(err instanceof Error ? err.message : 'HRMS session bridge failed');
        }
      }
    }
    void loadBridge();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refresh once on mount; cache seeds state
  }, []);

  const postSession = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !bridge?.token) return;
    const { origin } = embedRef.current;
    if (!origin) return;
    win.postMessage({ type: BRIDGE_MSG, token: bridge.token, user: bridge.user }, origin);
  }, [bridge]);

  const postNavigate = useCallback(
    (path: string) => {
      const win = iframeRef.current?.contentWindow;
      if (!win || !iframeReady) return;
      const { origin } = embedRef.current;
      if (!origin) return;
      win.postMessage({ type: NAV_MSG, path }, origin);
      lastNavPathRef.current = path;
    },
    [iframeReady],
  );

  useEffect(() => {
    if (iframeReady && bridge) postSession();
  }, [iframeReady, bridge, postSession]);

  // Client-side route inside the iframe instead of rewriting iframe.src.
  useEffect(() => {
    if (!iframeReady || !stableSrc) return;
    if (lastNavPathRef.current === pathOnly) {
      syncingFromIframeRef.current = false;
      return;
    }
    // Iframe already moved deeper (e.g. /employees → /employees/EMP-001). Parent React
    // slug is still catching up via router.replace — do not yank the iframe back.
    if (syncingFromIframeRef.current) return;
    if (
      lastNavPathRef.current &&
      pathOnly !== '/' &&
      lastNavPathRef.current.startsWith(`${pathOnly}/`)
    ) {
      return;
    }
    postNavigate(pathOnly);
  }, [pathOnly, iframeReady, stableSrc, postNavigate]);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      const embedOrigin = embedRef.current.origin || (typeof window !== 'undefined' ? window.location.origin : '');
      if (!isAllowedHrmsMessageOrigin(event.origin, embedOrigin)) return;
      if (event.data?.type === 'hrms:ready' || event.data?.type === 'hrms:need-session') {
        postSession();
        // Re-sync route after iframe boots / hot reloads (prefer last iframe path if ahead).
        const syncPath = lastNavPathRef.current || pathOnly;
        if (syncPath) postNavigate(syncPath);
        return;
      }
      // Iframe internal navigation (e.g. /employees/xyz) → keep employer URL on /hrms/...
      if (event.data?.type === 'hrms:path-changed' && typeof event.data.path === 'string') {
        let nextPath = event.data.path.startsWith('/') ? event.data.path : `/${event.data.path}`;
        // Alias map (must match HRMS AppShell) — exact keys only
        const aliases: Record<string, string> = {
          '/holidays': '/time-off',
          '/holiday': '/time-off',
          '/shifts': '/roster',
          '/shift': '/roster',
          '/employee': '/employees',
        };
        if (aliases[nextPath]) nextPath = aliases[nextPath];
        const nextUrl = nextPath === '/' ? '/hrms' : `/hrms${nextPath}`;
        lastNavPathRef.current = nextPath;
        if (typeof window !== 'undefined' && window.location.pathname !== nextUrl) {
          // Use Next router so useParams/pathOnly stay in sync. history.replaceState alone
          // left pathOnly stale and the navigate effect bounced the iframe back to the list.
          syncingFromIframeRef.current = true;
          router.replace(nextUrl);
        }
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [postSession, postNavigate, pathOnly, router]);

  if (bridgeError) {
    return (
      <div className="flex h-[calc(100vh-3.5rem-var(--ph2-impersonation-banner-h,0px))] flex-col items-center justify-center gap-2 px-6 text-center text-sm text-slate-600">
        <p className="font-medium text-slate-800">HRMS unavailable</p>
        <p className="max-w-md">{bridgeError}</p>
      </div>
    );
  }

  if (!stableSrc) {
    return (
      <div className="flex h-[calc(100vh-3.5rem-var(--ph2-impersonation-banner-h,0px))] items-center justify-center text-sm text-slate-500">
        Opening HRMS with your Phase 2 session…
      </div>
    );
  }

  return (
    // overflow-auto (not hidden) so HRMS modals/drawers with position:fixed are not clipped
    // if the iframe document paints outside its box during transitions.
    <div className="relative flex h-[calc(100vh-3.5rem-var(--ph2-impersonation-banner-h,0px))] min-h-0 w-full flex-col overflow-auto bg-white">
      <iframe
        ref={iframeRef}
        title="HRMS"
        src={stableSrc}
        className="h-full min-h-0 w-full flex-1 border-0 bg-white"
        allow="geolocation; clipboard-read; clipboard-write"
        onLoad={() => {
          setIframeReady(true);
          postSession();
          postNavigate(pathOnly);
        }}
      />
    </div>
  );
}
