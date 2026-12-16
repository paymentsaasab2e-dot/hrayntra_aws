"use client"

import * as React from 'react'
import { LettersPage } from '@/modules/letters/components/LettersPage'

export default function LettersRoute() {
  return (
    <div className="mx-auto max-w-7xl p-6">
      <React.Suspense fallback={<div className="py-16 text-center text-sm text-slate-500">Loading…</div>}>
        <LettersPage />
      </React.Suspense>
    </div>
  )
}
