'use client'

import * as React from 'react'

export default function HrmsError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  React.useEffect(() => {
    const msg = String(error?.message || '')
    const isChunkError =
      error?.name === 'ChunkLoadError' ||
      /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
        msg
      )

    if (isChunkError && typeof window !== 'undefined') {
      const key = 'hrms_chunk_reload_once'
      const last = Number(sessionStorage.getItem(key) || '0')
      if (Date.now() - last > 15_000) {
        sessionStorage.setItem(key, String(Date.now()))
        window.location.reload()
      }
    }
    console.error('[HRMS ErrorBoundary]', error)
  }, [error])

  return (
    <div className="flex min-h-[60vh] items-center justify-center bg-[#f8fafc] p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">HRYANTRA HRMS</p>
        <h2 className="mt-2 text-lg font-bold text-slate-900">Something went wrong</h2>
        <p className="mt-2 text-xs text-slate-500">
          {error?.message || 'This view hit an unexpected error. You can retry without logging out.'}
        </p>
        <div className="mt-5 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => reset()}
            className="rounded-xl bg-gradient-to-r from-[#3867ff] to-[#7864ff] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:opacity-95 cursor-pointer"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Reload page
          </button>
        </div>
      </div>
    </div>
  )
}
