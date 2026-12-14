/**
 * Resolve list `total` for table footers.
 * Prefer API `pagination.total`. If missing, never collapse a full page down to
 * `rows.length` alone (that made every list look like a single page).
 */
export function resolveListPaginationTotal(options: {
  paginationTotal?: number | null;
  rowCount: number;
  page: number;
  pageSize: number;
  previousTotal?: number;
}): number {
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = Math.max(1, Number(options.pageSize) || 1);
  const rowCount = Math.max(0, Number(options.rowCount) || 0);
  const previousTotal =
    typeof options.previousTotal === 'number' && Number.isFinite(options.previousTotal)
      ? Math.max(0, options.previousTotal)
      : 0;

  if (
    typeof options.paginationTotal === 'number' &&
    Number.isFinite(options.paginationTotal) &&
    options.paginationTotal >= 0
  ) {
    return options.paginationTotal;
  }

  const knownThroughPage = (page - 1) * pageSize + rowCount;
  if (rowCount < pageSize) {
    return knownThroughPage;
  }

  // Full page and no total from API — keep prior total if larger; otherwise
  // allow at least one more page so Next / page 2 remains usable.
  return Math.max(previousTotal, page * pageSize + 1, knownThroughPage);
}
