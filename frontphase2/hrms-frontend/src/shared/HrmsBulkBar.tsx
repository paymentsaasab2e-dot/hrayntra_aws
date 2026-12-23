"use client"

import * as React from 'react'
import { createPortal } from 'react-dom'
import { BadgeCheck, Trash2, X } from 'lucide-react'

type Props = {
  count: number
  noun?: string
  onDelete?: () => void
  onClear: () => void
  deleting?: boolean
}

export function HrmsBulkBar({ count, noun = 'item', onDelete, onClear, deleting }: Props) {
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted || count <= 0) return null

  return createPortal(
    <div
      role="toolbar"
      aria-label="Bulk actions"
      className="pointer-events-auto fixed bottom-5 left-3 right-3 z-[180] rounded-xl border border-slate-800 bg-slate-950/95 px-4 py-2.5 text-white shadow-2xl shadow-slate-950/50 backdrop-blur-md sm:left-6 sm:right-6"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex flex-shrink-0 items-center gap-2 border-r border-slate-700/80 pr-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/15 text-blue-300">
            <BadgeCheck className="h-4 w-4" />
          </div>
          <p className="whitespace-nowrap text-sm font-semibold tabular-nums text-white">
            {count} {noun}{count === 1 ? '' : 's'} selected
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {onDelete && (
            <button
              type="button"
              disabled={deleting}
              onClick={onDelete}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-600 px-2.5 py-1.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-red-700 disabled:opacity-60"
            >
              <Trash2 size={14} />
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          )}
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800"
          >
            <X size={13} />
            Clear
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

export function HrmsSelectCheckbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      aria-label={label}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => {
        event.stopPropagation()
        onChange(event.target.checked)
      }}
      className="size-4 rounded border-slate-300 text-indigo-600 focus:ring-0 focus:ring-offset-0 cursor-pointer"
    />
  )
}
