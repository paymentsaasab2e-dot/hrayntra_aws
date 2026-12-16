"use client"

import * as React from 'react'
import { cn } from '../utils'

/**
 * Phase 2–aligned pagination (matches frontphase2 / Leads):
 * “Showing X–Y of Z” + blue page pills + prev/next.
 */

const PER_PAGE_OPTIONS = [10, 25, 50, 100] as const

export interface PaginationProps {
  total: number
  page: number
  perPage: number
  onPageChange: (page: number) => void
  onPerPageChange?: (perPage: number) => void
  perPageOptions?: readonly number[]
  itemLabel?: string
  className?: string
}

export function Pagination({
  total,
  page,
  perPage,
  onPageChange,
  onPerPageChange,
  perPageOptions = PER_PAGE_OPTIONS,
  itemLabel = 'results',
  className,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / Math.max(perPage, 1)))
  const currentPage = Math.min(Math.max(1, page), totalPages)
  const rangeStart = total === 0 ? 0 : Math.min((currentPage - 1) * perPage + 1, total)
  const rangeEnd = Math.min(currentPage * perPage, total)

  const pageItems = React.useMemo((): Array<number | '...'> => {
    const windowSize = 5
    const windowStart = Math.min(
      Math.max(currentPage, 1),
      Math.max(1, totalPages - windowSize + 1),
    )
    const windowEnd = Math.min(totalPages, windowStart + windowSize - 1)
    const pages: Array<number | '...'> = []
    for (let item = windowStart; item <= windowEnd; item += 1) pages.push(item)
    if (windowEnd < totalPages) pages.push('...', totalPages)
    return pages
  }, [currentPage, totalPages])

  const navBtnClass =
    'flex items-center gap-1 rounded-md px-2 py-1 font-semibold text-[#111827] transition-colors duration-150 hover:text-black disabled:cursor-not-allowed disabled:opacity-40'

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        'flex w-full flex-wrap items-center justify-between gap-3 border-t border-gray-200 bg-white px-4 py-3 sm:gap-4 select-none text-sm font-medium',
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <p className="shrink-0 text-sm text-[#6B7280] whitespace-nowrap">
          Showing <span className="font-semibold text-[#111827]">{rangeStart}</span>-
          <span className="font-semibold text-[#111827]">{rangeEnd}</span> of{' '}
          <span className="font-semibold text-[#111827]">{total}</span> {itemLabel}
        </p>
        {onPerPageChange ? (
          <label className="flex shrink-0 items-center gap-2 text-sm text-[#6B7280] whitespace-nowrap">
            <span className="hidden sm:inline">Rows per page</span>
            <select
              value={perPage}
              onChange={(e) => {
                const next = Number.parseInt(e.target.value, 10)
                if (Number.isFinite(next)) {
                  onPerPageChange(next)
                  onPageChange(1)
                }
              }}
              aria-label="Rows per page"
              className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm font-semibold text-[#111827] shadow-sm outline-none transition-colors hover:border-gray-400 focus-visible:ring-2 focus-visible:ring-[#3867FF]/30 focus-visible:ring-offset-1"
            >
              {perPageOptions.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-nowrap items-center gap-1 whitespace-nowrap">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          className={navBtnClass}
          aria-label="Previous page"
        >
          <span aria-hidden="true">←</span>
          <span className="hidden sm:inline">prev</span>
        </button>

        {pageItems.map((item, index) =>
          item === '...' ? (
            <span key={`ellipsis-${index}`} className="px-1 text-gray-400">
              ...
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              aria-label={`Page ${item}`}
              aria-current={currentPage === item ? 'page' : undefined}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors duration-150 ${
                currentPage === item
                  ? 'bg-[#3867ff] font-semibold text-white shadow-sm'
                  : 'text-black hover:bg-gray-100'
              }`}
            >
              {item}
            </button>
          ),
        )}

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= totalPages}
          className={navBtnClass}
          aria-label="Next page"
        >
          <span className="hidden sm:inline">next</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
    </nav>
  )
}
