'use client'

import * as React from 'react'

const DEFAULT_OPTIONS = [10, 25, 50, 100] as const

/**
 * Client-side list pagination helper (Phase 2 PaginationAll pattern).
 */
export function useClientPagination<T>(items: T[], initialPerPage = 10) {
  const [page, setPage] = React.useState(1)
  const [perPage, setPerPage] = React.useState(initialPerPage)

  React.useEffect(() => {
    setPage(1)
  }, [items.length])

  const total = items.length
  const totalPages = Math.max(1, Math.ceil(total / Math.max(perPage, 1)))
  const safePage = Math.min(Math.max(1, page), totalPages)

  const pageItems = React.useMemo(() => {
    const start = (safePage - 1) * perPage
    return items.slice(start, start + perPage)
  }, [items, perPage, safePage])

  const handlePerPageChange = React.useCallback((next: number) => {
    setPerPage(next)
    setPage(1)
  }, [])

  return {
    page: safePage,
    perPage,
    total,
    pageItems,
    setPage,
    setPerPage: handlePerPageChange,
    perPageOptions: DEFAULT_OPTIONS,
    paginationProps: {
      page: safePage,
      perPage,
      total,
      onPageChange: setPage,
      onPerPageChange: handlePerPageChange,
      perPageOptions: DEFAULT_OPTIONS,
    },
  }
}
