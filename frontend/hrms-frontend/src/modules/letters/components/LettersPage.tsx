"use client"

import * as React from 'react'
import { useSearchParams } from 'next/navigation'
import { Button, PageHeroBanner } from '@hryantra/ui'
import { RefreshCw } from 'lucide-react'
import { api } from '@/shared/api'
import { useStore } from '@/store/StoreProvider'
import { IssuedLetterSummary, LetterCatalog, LetterTemplate } from '../types'
import { IssueLetterPanel } from './IssueLetterPanel'
import { IssuedLettersPanel } from './IssuedLettersPanel'
import { LetterTemplatesPanel } from './LetterTemplatesPanel'

type HrTab = 'issue' | 'issued' | 'templates'

const HR_TABS: { key: HrTab; label: string }[] = [
  { key: 'issue', label: 'Issue letter' },
  { key: 'issued', label: 'Issued letters' },
  { key: 'templates', label: 'Templates' },
]

export function LettersPage() {
  const { currentUserRole } = useStore()
  const isHr = currentUserRole === 'HR' || currentUserRole === 'Superadmin'
  const searchParams = useSearchParams()
  const initialEmployeeId = searchParams.get('employeeId') || undefined

  const [tab, setTab] = React.useState<HrTab>('issue')
  const [templates, setTemplates] = React.useState<LetterTemplate[]>([])
  const [catalog, setCatalog] = React.useState<LetterCatalog | null>(null)
  const [issued, setIssued] = React.useState<IssuedLetterSummary[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState('')

  const load = React.useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (isHr) {
        const [tpl, cat, list] = await Promise.all([
          api.letters.listTemplates(),
          api.letters.catalog(),
          api.letters.listIssued(),
        ])
        setTemplates(tpl.data || [])
        setCatalog(cat.data || null)
        setIssued(list.data || [])
      } else {
        const mine = await api.letters.listMine()
        setIssued(mine.data || [])
      }
    } catch (e: any) {
      setError(e.message || 'Could not load letters')
    } finally {
      setLoading(false)
    }
  }, [isHr])

  React.useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="space-y-5">
      <PageHeroBanner
        eyebrow="HR Documents"
        title="HR Letters"
        description={
          isHr
            ? 'Generate offer, appointment, confirmation, increment, experience, relieving and warning letters from templates, then email or print them.'
            : 'Letters issued to you by HR. Open a letter to read it, print it, or save it as PDF.'
        }
        actions={
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        }
      />

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}

      {isHr ? (
        <>
          <div className="flex gap-1 border-b border-slate-200">
            {HR_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`-mb-px border-b-2 px-4 py-2 text-sm font-semibold transition-colors ${
                  tab === t.key
                    ? 'border-indigo-600 text-indigo-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'issue' && (
            <IssueLetterPanel templates={templates} initialEmployeeId={initialEmployeeId} onIssued={load} />
          )}
          {tab === 'issued' && <IssuedLettersPanel letters={issued} loading={loading} isHr />}
          {tab === 'templates' && (
            <LetterTemplatesPanel templates={templates} catalog={catalog} loading={loading} onChanged={load} />
          )}
        </>
      ) : (
        <IssuedLettersPanel letters={issued} loading={loading} isHr={false} />
      )}
    </div>
  )
}
