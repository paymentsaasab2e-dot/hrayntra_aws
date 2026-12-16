"use client"

import * as React from 'react'
import { Button, Input, SectionCard, Pagination } from '@hryantra/ui'
import { useClientPagination } from '@/shared/useClientPagination'
import { Eye, Mail, Search } from 'lucide-react'
import { api } from '@/shared/api'
import { EMAIL_STATUS_LABEL, IssuedLetterSummary } from '../types'
import { LetterViewerModal } from './LetterViewerModal'

interface IssuedLettersPanelProps {
  letters: IssuedLetterSummary[]
  loading: boolean
  /** HR sees employee names + resend-email; employees only see their own letters */
  isHr: boolean
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })

export function IssuedLettersPanel({ letters, loading, isHr }: IssuedLettersPanelProps) {
  const [query, setQuery] = React.useState('')
  const [viewing, setViewing] = React.useState<IssuedLetterSummary | null>(null)
  const [html, setHtml] = React.useState('')
  const [viewLoading, setViewLoading] = React.useState(false)
  const [message, setMessage] = React.useState('')

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return letters
    return letters.filter((l) =>
      [l.referenceNo, l.title, l.subject, l.employeeName, l.employeeCode || '']
        .join(' ')
        .toLowerCase()
        .includes(q)
    )
  }, [letters, query])

  const { pageItems: pagedLetters, paginationProps } = useClientPagination(filtered)

  const openLetter = async (letter: IssuedLetterSummary) => {
    setViewing(letter)
    setHtml('')
    setViewLoading(true)
    try {
      const res = await api.letters.getIssued(letter.id)
      setHtml(res.data.bodyHtml)
    } catch (e: any) {
      setHtml(`<p style="font-family:sans-serif;color:#b91c1c">${e.message || 'Could not load letter'}</p>`)
    } finally {
      setViewLoading(false)
    }
  }

  const resend = async (letter: IssuedLetterSummary) => {
    setMessage('')
    try {
      const res = await api.letters.resendEmail(letter.id)
      setMessage(`${letter.referenceNo}: ${EMAIL_STATUS_LABEL[res.data?.emailStatus] || 'Done'}`)
    } catch (e: any) {
      setMessage(e.message || 'Could not resend email')
    }
  }

  return (
    <SectionCard
      title={isHr ? 'Issued letters' : 'My letters'}
      titleAction={
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
          <Input
            className="h-8 w-56 pl-8"
            placeholder="Search reference, employee…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      }
      noPadding
    >
      {message && <div className="border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-700">{message}</div>}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading…</p>
      ) : filtered.length === 0 ? (
        <p className="py-12 text-center text-sm text-slate-500">
          {isHr ? 'No letters have been issued yet.' : 'You have no letters yet.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Reference</th>
                <th className="px-4 py-2.5">Letter</th>
                {isHr && <th className="px-4 py-2.5">Employee</th>}
                <th className="px-4 py-2.5">Issued</th>
                {isHr && <th className="px-4 py-2.5">Emailed</th>}
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedLetters.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{l.referenceNo}</td>
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-900">{l.title}</div>
                    <div className="line-clamp-1 text-xs text-slate-500">{l.subject}</div>
                  </td>
                  {isHr && (
                    <td className="px-4 py-2.5">
                      {l.employeeName}
                      <span className="ml-1 text-xs text-slate-400">{l.employeeCode}</span>
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-slate-600">{formatDate(l.issuedAt)}</td>
                  {isHr && (
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      {l.emailedAt ? formatDate(l.emailedAt) : '—'}
                    </td>
                  )}
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => openLetter(l)}>
                        <Eye className="size-3.5" /> View
                      </Button>
                      {isHr && (
                        <Button variant="outline" size="sm" onClick={() => resend(l)}>
                          <Mail className="size-3.5" /> {l.emailedAt ? 'Resend' : 'Email'}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && filtered.length > 0 && (
        <Pagination {...paginationProps} itemLabel="letters" />
      )}

      <LetterViewerModal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing?.title || 'Letter'}
        subtitle={viewing?.referenceNo}
        html={html}
        loading={viewLoading}
      />
    </SectionCard>
  )
}
