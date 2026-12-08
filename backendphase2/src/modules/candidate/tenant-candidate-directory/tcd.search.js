/**
 * TCD search must match live legacy classifyCandidateSearch:
 * - 2–3 letter tokens → name (searchKeys)
 * - single token like "test" → general (title/source/status) PLUS searchKeys
 *   so "test" still hits Test Candidate (live tes01 search 1=1)
 * VisibilityKeys are applied by the list service before this filter.
 */

function str(value) {
  return String(value || '').trim();
}

function escapeRegex(value) {
  return str(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function classifyTcdSearch(search) {
  const term = str(search);
  if (!term) return { kind: 'empty', term: '', normalized: '' };
  const normalized = term.toLowerCase().replace(/\s+/g, ' ').trim();
  if (/^[a-fA-F0-9]{24}$/.test(term)) return { kind: 'id', term, normalized };
  if (term.includes('@')) return { kind: 'email', term, normalized: normalized.toLowerCase() };
  const digitsOnly = term.replace(/\D/g, '');
  const nonDigitStripped = term.replace(/[\s()+.-]/g, '');
  if (digitsOnly.length >= 7 && digitsOnly.length === nonDigitStripped.replace(/\D/g, '').length) {
    return { kind: 'phone', term, normalized: digitsOnly };
  }
  if (/^[\p{L}\p{M}\s.'.-]+$/u.test(term)) {
    const tokenCount = normalized.split(/\s+/).filter(Boolean).length;
    if (tokenCount >= 2 && tokenCount <= 3) return { kind: 'name', term, normalized };
  }
  return { kind: 'general', term, normalized };
}

/** Mongo fragment ANDed with visibilityKeys. Null = no search clause. */
export function tcdSearchMongoFilter(search) {
  const classified = classifyTcdSearch(search);
  if (classified.kind === 'empty') return null;
  if (classified.kind === 'id') return { sourceId: classified.term };
  if (classified.kind === 'email') return { searchKeys: classified.normalized };
  if (classified.kind === 'phone') return { searchKeys: classified.normalized };
  if (classified.kind === 'name') {
    const tokens = classified.normalized.split(/\s+/).filter(Boolean);
    return tokens.length === 1 ? { searchKeys: tokens[0] } : { searchKeys: { $all: tokens } };
  }
  const rx = escapeRegex(classified.normalized);
  return {
    $or: [
      { searchKeys: classified.normalized },
      { name: { $regex: rx, $options: 'i' } },
      { title: { $regex: rx, $options: 'i' } },
      { source: { $regex: rx, $options: 'i' } },
      { status: { $regex: `^${rx}$`, $options: 'i' } },
    ],
  };
}
