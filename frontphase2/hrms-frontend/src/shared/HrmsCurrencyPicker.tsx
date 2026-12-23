"use client"

import * as React from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { findHrmsCurrency, recommendHrmsCurrencies } from './geoCatalog'

type Props = {
  value: string
  onChange: (code: string) => void
  placeholder?: string
  className?: string
}

export function HrmsCurrencyPicker({
  value,
  onChange,
  placeholder = 'Search currency',
  className = '',
}: Props) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const rootRef = React.useRef<HTMLDivElement>(null)
  const selected = findHrmsCurrency(value)
  const selectedLabel = selected ? `${selected.code} — ${selected.name}` : value || placeholder
  const rows = React.useMemo(() => recommendHrmsCurrencies(query), [query])

  React.useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false)
        setQuery('')
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-8.5 w-full items-center justify-between rounded-xl border border-slate-200/90 bg-white px-3 text-left text-xs font-medium text-slate-900"
      >
        <span className={selected || value ? 'truncate' : 'truncate text-slate-400'}>{selectedLabel}</span>
        <ChevronDown className="size-3.5 shrink-0 text-slate-400" />
      </button>
      {open ? (
        <div className="absolute z-[80] mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center gap-2 border-b border-slate-100 px-2 py-1.5">
            <Search className="size-3.5 text-slate-400" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Type INR, Dollar, Dirham..."
              className="h-7 w-full bg-transparent text-xs text-slate-800 outline-none"
            />
          </div>
          <div className="max-h-52 overflow-y-auto py-1">
            {rows.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-500">No matching currency</p>
            ) : (
              rows.map((row) => {
                const active = selected?.code === row.code
                return (
                  <button
                    key={row.code}
                    type="button"
                    onClick={() => {
                      onChange(row.code)
                      setOpen(false)
                      setQuery('')
                    }}
                    className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-indigo-50 ${
                      active ? 'bg-indigo-50 text-indigo-800' : 'text-slate-800'
                    }`}
                  >
                    <span className="min-w-0 truncate">
                      <span className="font-semibold">{row.code}</span>
                      <span className="ml-1.5 text-slate-500">{row.name}</span>
                    </span>
                    {active ? <Check className="size-3.5 shrink-0 text-indigo-600" /> : null}
                  </button>
                )
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
