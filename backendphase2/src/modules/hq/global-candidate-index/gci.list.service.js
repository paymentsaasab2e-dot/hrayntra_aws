import { decodeGciCursor, encodeGciCursor, GCI_ORIGIN } from './gci.types.js';
import { gciDocToCandidateRow } from './gci.mapper.js';
import { gciRepository } from './gci.repository.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const API_ORIGIN_TO_GCI = {
  phase1_portal: GCI_ORIGIN.PORTAL,
  phase1_common: GCI_ORIGIN.COMMON,
  phase2_crm: GCI_ORIGIN.TENANT,
};

function buildFilter({ origin, tenantDbName }) {
  const filter = {};
  const gciOrigin = API_ORIGIN_TO_GCI[origin] || origin;
  if (gciOrigin && gciOrigin !== 'all') filter.origin = gciOrigin;
  const tenant = String(tenantDbName || '').trim();
  if (tenant) filter.tenantDbName = tenant;
  return filter;
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSearchFilter(search) {
  const needle = String(search || '').trim();
  if (!needle) return null;
  const pattern = new RegExp(escapeRegex(needle), 'i');
  return {
    $or: [{ name: pattern }, { emailNormalized: pattern }, { phone: pattern }],
  };
}

/**
 * List candidates from the GCI only. Active when HQ_GCI_ENABLED=1 —
 * while the flag is 0 nothing calls this and the legacy merge serves
 * /hq/candidates unchanged.
 */
export const gciListService = {
  async listCandidates({ cursor = null, limit = DEFAULT_LIMIT, origin = 'all', search = '', tenantDbName = '' } = {}) {
    const safeLimit = Math.max(1, Math.min(MAX_LIMIT, Number(limit) || DEFAULT_LIMIT));
    const baseFilter = buildFilter({ origin, tenantDbName });
    const searchFilter = buildSearchFilter(search);
    const filter = searchFilter ? { ...baseFilter, ...searchFilter } : baseFilter;

    const pageCursor = decodeGciCursor(cursor);
    // Fetch one extra row to know whether another page exists.
    const docs = await gciRepository.list({ filter, cursor: pageCursor, limit: safeLimit + 1 });
    const hasMore = docs.length > safeLimit;
    const page = docs.slice(0, safeLimit);
    const last = page[page.length - 1];

    const tenantDbNames = await gciRepository.distinctTenantDbNames();
    const [totalCandidates, portalCandidates, commonCandidates, phase2Candidates] =
      await Promise.all([
        gciRepository.count(),
        gciRepository.count({ origin: GCI_ORIGIN.PORTAL }),
        gciRepository.count({ origin: GCI_ORIGIN.COMMON }),
        gciRepository.count({ origin: GCI_ORIGIN.TENANT }),
      ]);

    return {
      candidates: page.map(gciDocToCandidateRow),
      nextCursor: hasMore && last ? encodeGciCursor(last) : null,
      stats: {
        totalCandidates,
        portalCandidates,
        commonCandidates,
        phase2Candidates,
        tenantCount: tenantDbNames.length,
      },
      storage: {
        gci: {
          engine: 'MongoDB',
          database: 'headquarters',
          collection: 'global_candidate_index',
        },
      },
    };
  },
};
