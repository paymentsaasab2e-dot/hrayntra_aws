/**
 * Keep Phase 2 embed query (?embed=1&sso=1) when navigating inside the iframe.
 * Dropping those params on /employees/[id] can remount auth and stick on
 * "Loading workspace session...".
 */
export function withEmbedQuery(path: string): string {
  if (typeof window === 'undefined') return path;

  const hashIdx = path.indexOf('#');
  const withoutHash = hashIdx >= 0 ? path.slice(0, hashIdx) : path;
  const hash = hashIdx >= 0 ? path.slice(hashIdx) : '';

  const qIdx = withoutHash.indexOf('?');
  const pathname = qIdx >= 0 ? withoutHash.slice(0, qIdx) : withoutHash;
  const existing = qIdx >= 0 ? withoutHash.slice(qIdx + 1) : '';

  const params = new URLSearchParams(existing);
  const current = new URLSearchParams(window.location.search);
  const embedded =
    current.get('embed') === '1' ||
    params.get('embed') === '1' ||
    window.self !== window.top;

  if (embedded) {
    params.set('embed', '1');
    params.set('sso', '1');
  }

  const qs = params.toString();
  return `${pathname}${qs ? `?${qs}` : ''}${hash}`;
}
