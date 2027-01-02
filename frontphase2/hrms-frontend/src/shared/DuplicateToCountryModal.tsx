'use client'

import * as React from 'react'
import { Button, Input, ModalWrapper } from '@hryantra/ui'
import { Copy, Globe2 } from 'lucide-react'
import { HRMS_COUNTRY_OPTIONS, getCountryMeta } from '@/shared/countries'

export function DuplicateToCountryModal({
  open,
  onClose,
  entityLabel,
  sourceTitle,
  sourceCountry,
  saving,
  showVersion = false,
  defaultVersion = '1.0',
  onConfirm,
}: {
  open: boolean
  onClose: () => void
  entityLabel: 'Policy' | 'Compliance'
  sourceTitle: string
  sourceCountry?: string | null
  saving?: boolean
  showVersion?: boolean
  defaultVersion?: string
  onConfirm: (payload: { targetCountry: string; title: string; version?: string }) => Promise<void> | void
}) {
  const srcMeta = getCountryMeta(sourceCountry)
  const [targetCountry, setTargetCountry] = React.useState('CM')
  const [title, setTitle] = React.useState('')
  const [version, setVersion] = React.useState(defaultVersion)

  React.useEffect(() => {
    if (!open) return
    const nextCountry = srcMeta.code === 'CM' ? 'IN' : 'CM'
    setTargetCountry(nextCountry)
    const cleanBase = sourceTitle.replace(/\s*\([A-Z]{2,6}\)\s*$/i, '').trim()
    setTitle(`${cleanBase} (${nextCountry})`)
    setVersion(defaultVersion)
  }, [open, sourceTitle, srcMeta.code, defaultVersion])

  const handleCountryChange = (code: string) => {
    setTargetCountry(code)
    const cleanBase = title.replace(/\s*\([A-Z]{2,6}\)\s*$/i, '').trim()
    setTitle(code === 'GLOBAL' ? cleanBase : `${cleanBase} (${code})`)
  }

  return (
    <ModalWrapper
      open={open}
      onClose={onClose}
      title={`Duplicate ${entityLabel} to Another Country`}
      subtitle={
        <span className="text-xs text-slate-500">
          Copying from <strong>{srcMeta.flag} {srcMeta.label}</strong> — edit rules after cloning
        </span>
      }
      size="md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={saving || !title.trim()}
            onClick={() => onConfirm({ targetCountry, title: title.trim(), version: version.trim() || '1.0' })}
          >
            <Copy className="mr-1.5 size-3.5" />
            {saving ? 'Duplicating…' : `Duplicate to ${targetCountry}`}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <label className="block text-xs font-semibold text-slate-700">
          <span className="mb-1 flex items-center gap-1.5">
            <Globe2 className="size-3.5 text-indigo-600" /> Target Country
          </span>
          <select
            value={targetCountry}
            onChange={(e) => handleCountryChange(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-indigo-500 focus:outline-none"
          >
            {HRMS_COUNTRY_OPTIONS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.flag} {c.label} ({c.code})
              </option>
            ))}
          </select>
        </label>

        <label className="block text-xs font-semibold text-slate-700">
          New {entityLabel} Title
          <Input
            className="mt-1"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={`e.g. ${sourceTitle} (IN)`}
          />
        </label>

        {showVersion && (
          <label className="block text-xs font-semibold text-slate-700">
            Version
            <Input
              className="mt-1 font-mono"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="1.0"
            />
          </label>
        )}

        <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 text-xs text-indigo-900">
          A fresh copy will be created for <strong>{getCountryMeta(targetCountry).label}</strong> without changing the original <strong>{srcMeta.label}</strong> version.
        </div>
      </div>
    </ModalWrapper>
  )
}
