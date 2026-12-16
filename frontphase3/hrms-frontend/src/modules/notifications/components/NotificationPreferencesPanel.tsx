"use client"

import * as React from 'react'
import { Button } from '@hryantra/ui'
import { Check, Save } from 'lucide-react'
import { api } from '@/shared/api'
import { ToggleSwitch } from './ToggleSwitch'

interface PrefEvent {
  key: string
  label: string
  description: string
  group: string
  allowUserOverride: boolean
  supportsInApp: boolean
  supportsEmail: boolean
  tenantInApp: boolean
  tenantEmail: boolean
  inApp: boolean
  email: boolean
}

interface Prefs {
  inApp: boolean
  email: boolean
  tenantInAppEnabled: boolean
  tenantEmailEnabled: boolean
  events: PrefEvent[]
}

/** Personal notification preferences. Company switches always win over personal ones. */
export function NotificationPreferencesPanel() {
  const [prefs, setPrefs] = React.useState<Prefs | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [saved, setSaved] = React.useState(false)
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    api.notifications
      .getMyPreferences()
      .then((res) => setPrefs(res.data))
      .catch((e) => setError(e.message || 'Could not load preferences'))
      .finally(() => setLoading(false))
  }, [])

  const patchEvent = (key: string, patch: Partial<Pick<PrefEvent, 'inApp' | 'email'>>) =>
    setPrefs((prev) =>
      prev ? { ...prev, events: prev.events.map((e) => (e.key === key ? { ...e, ...patch } : e)) } : prev
    )

  const save = async () => {
    if (!prefs) return
    setSaving(true)
    setError('')
    try {
      const events: Record<string, { inApp: boolean; email: boolean }> = {}
      for (const e of prefs.events) {
        if (e.allowUserOverride) events[e.key] = { inApp: e.inApp, email: e.email }
      }
      const res = await api.notifications.updateMyPreferences({ inApp: prefs.inApp, email: prefs.email, events })
      setPrefs(res.data)
      setSaved(true)
      window.setTimeout(() => setSaved(false), 2500)
    } catch (e: any) {
      setError(e.message || 'Could not save preferences')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className="text-sm text-slate-500">Loading preferences…</p>
  if (!prefs) return <p className="text-sm text-rose-600">{error || 'Preferences unavailable'}</p>

  const adjustable = prefs.events.filter((e) => e.allowUserOverride)

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-500">
          Choose how you want to be notified. Anything your company has switched off stays off.
        </p>
        <Button size="sm" onClick={save} disabled={saving}>
          {saved ? <><Check className="size-4" /> Saved</> : <><Save className="size-4" /> {saving ? 'Saving…' : 'Save preferences'}</>}
        </Button>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">{error}</div>}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
          <span className="text-sm font-semibold text-slate-800">
            All in-app notifications
            {!prefs.tenantInAppEnabled && <span className="ml-2 text-[10px] font-bold text-amber-700">OFF COMPANY-WIDE</span>}
          </span>
          <ToggleSwitch label="All in-app" checked={prefs.inApp} disabled={!prefs.tenantInAppEnabled} onChange={(v) => setPrefs({ ...prefs, inApp: v })} />
        </div>
        <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3">
          <span className="text-sm font-semibold text-slate-800">
            All email notifications
            {!prefs.tenantEmailEnabled && <span className="ml-2 text-[10px] font-bold text-amber-700">OFF COMPANY-WIDE</span>}
          </span>
          <ToggleSwitch label="All email" checked={prefs.email} disabled={!prefs.tenantEmailEnabled} onChange={(v) => setPrefs({ ...prefs, email: v })} />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200">
        <div className="grid grid-cols-[1fr_70px_70px] gap-2 bg-slate-50 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          <span>Event</span>
          <span className="text-center">In-app</span>
          <span className="text-center">Email</span>
        </div>
        <ul className="divide-y divide-slate-100">
          {adjustable.map((e) => {
            const inAppLocked = !prefs.tenantInAppEnabled || !e.tenantInApp
            const emailLocked = !prefs.tenantEmailEnabled || !e.tenantEmail
            return (
              <li key={e.key} className="grid grid-cols-[1fr_70px_70px] items-center gap-2 px-4 py-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">{e.label}</div>
                  <div className="text-xs text-slate-500">{e.description}</div>
                </div>
                <div className="flex justify-center">
                  {e.supportsInApp ? (
                    <ToggleSwitch label={`${e.label} in-app`} checked={e.inApp && !inAppLocked} disabled={inAppLocked} onChange={(v) => patchEvent(e.key, { inApp: v })} />
                  ) : (
                    <span className="text-xs text-slate-300">—</span>
                  )}
                </div>
                <div className="flex justify-center">
                  {e.supportsEmail ? (
                    <ToggleSwitch label={`${e.label} email`} checked={e.email && !emailLocked} disabled={emailLocked} onChange={(v) => patchEvent(e.key, { email: v })} />
                  ) : (
                    <span className="text-xs text-slate-300">—</span>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
