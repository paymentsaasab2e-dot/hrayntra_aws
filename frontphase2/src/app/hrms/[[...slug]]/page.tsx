'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { getAccessToken, getTenantDbName, resolveApiBase } from '@/lib/api/core';

/**
 * HRMS module in Phase 2 — same-origin SSO (no postMessage token / URL hash).
 * Parent mints HRMS JWT via /hrms/session, writes localStorage; iframe reads it.
 * Path sync with the iframe still uses postMessage (URL prefixes differ).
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
    return { origin: configured, basePath: '/hrms-app' };
  }

  if (typeof window !== 'undefined') {
    return { origin: window.location.origin, basePath: '/hrms-app' };
  }

  return { origin: '', basePath: '/hrms-app' };
}

const NAV_MSG = 'hrms:navigate';
const BRIDGE_CACHE_KEY = 'hrms:bridge-cache';
/** Same key as hrms-frontend/src/shared/api.ts — same-origin shared storage. */
const HRMS_TOKEN_KEY = 'hrms_token';
const HRMS_USER_KEY = 'hrms_bridge_user';

type BridgePayload = { token: string; user: unknown; cachedAt: number };

function readCachedBridge(): { token: string; user: unknown } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(BRIDGE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BridgePayload;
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

/** Same-origin handoff — iframe StoreProvider reads these keys directly. */
function writeSharedHrmsSession(token: string, user: unknown) {
  try {
    localStorage.setItem(HRMS_TOKEN_KEY, token);
    if (user != null) {
      localStorage.setItem(HRMS_USER_KEY, JSON.stringify(user));
    }
  } catch {
    /* ignore */
  }
}

function isAllowedHrmsMessageOrigin(origin: string, embedOrigin: string) {
  if (!origin) return false;
  if (origin === embedOrigin) return true;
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
  const [stableSrc, setStableSrc] = useState<string | null>(null);
  const lastNavPathRef = useRef<string | null>(null);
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

  // Boot iframe after shared localStorage session is written (no hash token).
  useEffect(() => {
    if (!bridge?.token || stableSrc) return;
    const embed = resolveHrmsEmbed();
    embedRef.current = embed;
    if (!embed.origin) return;

    writeSharedHrmsSession(bridge.token, bridge.user);

    const root = `${embed.origin}${embed.basePath}`.replace(/\/$/, '');
    const url = new URL(`${root}${pathOnly === '/' ? '/' : pathOnly}`);
    url.searchParams.set('embed', '1');
    url.searchParams.set('sso', '1');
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
      try {
        const tenantDbName = getTenantDbName() || '';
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
          writeSharedHrmsSession(next.token, next.user);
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
    if (!iframeReady || !stableSrc) return;
    if (lastNavPathRef.current === pathOnly) {
      syncingFromIframeRef.current = false;
      return;
    }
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
      const embedOrigin =
        embedRef.current.origin || (typeof window !== 'undefined' ? window.location.origin : '');
      if (!isAllowedHrmsMessageOrigin(event.origin, embedOrigin)) return;

      // Path sync only — session is same-origin localStorage (no token postMessage).
      if (event.data?.type === 'hrms:path-changed' && typeof event.data.path === 'string') {
        let nextPath = event.data.path.startsWith('/') ? event.data.path : `/${event.data.path}`;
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
          syncingFromIframeRef.current = true;
          router.replace(nextUrl);
        }
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [pathOnly, router]);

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
    <div className="relative flex h-[calc(100vh-3.5rem-var(--ph2-impersonation-banner-h,0px))] min-h-0 w-full flex-col overflow-auto bg-white">
      <iframe
        ref={iframeRef}
        title="HRMS"
        src={stableSrc}
        className="h-full min-h-0 w-full flex-1 border-0 bg-white"
        allow="geolocation; clipboard-read; clipboard-write"
        onLoad={() => {
          setIframeReady(true);
          postNavigate(pathOnly);
        }}
      />
    </div>
  );
}
