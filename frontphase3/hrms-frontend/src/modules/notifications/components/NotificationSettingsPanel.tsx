"use client"

import * as React from 'react'
import { Button } from '@hryantra/ui'
import { Check, Save } from 'lucide-react'
import { api } from '@/shared/api'
import { ToggleSwitch } from './ToggleSwitch'

interface TenantEvent {
  key: string
  label: string
  description: string
  group: string
  supportsInApp: boolean
  supportsEmail: boolean
  inApp: boolean
  email: boolean
}

interface TenantSettings {
  inAppEnabled: boolean
  emailEnabled: boolean
  events: TenantEvent[]
}

/** Company-wide switches (HR / Admin): master in-app + email, plus per-event matrix. */
export function NotificationSettingsPanel() {
  const [settings, setSettings] = React.useState<TenantSettings | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [saving, setSaving] = React.useState(false)
  const [saved, setSaved] = React.useState(false)
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    api.notifications
      .getSettings()
      .then((res) => setSettings(res.data))
      .catch((e) => setError(e.message || 'Could not load notification settings'))
      .finally(() => setLoading(false))
  }, [])

  const patchEvent = (key: string, patch: Partial<Pick<TenantEvent, 'inApp' | 'email'>>) =>
    setSettings((prev) =>
      prev ? { ...prev, events: prev.events.map((e) => (e.key === key ? { ...e, ...patch } : e)) } : prev
    )

  const save = async () => {
    if (!settings) return
    setSaving(true)
    setError('')
    try {
      const events: Record<string, { inApp: boolean; email: boolean }> = {}
      for (const e of settings.events) events[e.key] = { inApp: e.inApp, email: e.email }
      const res = await api.notifications.updateSettings({
        inAppEnabled: settings.inAppEnabled,
        emailEnabled: settings.emailEnabled,
        events,
      })
      setSettings(res.data)
      setSaved(true)
      window.setTimeout(() => setSaved(false), 2500)
    } catch (e: any) {
      setError(e.message || 'Could not save settings')
    } finally {
      setSaving(false)
    }
  }

  const groups = React.useMemo(() => {
    const map = new Map<string, TenantEvent[]>()
    for (const e of settings?.events || []) {
      const list = map.get(e.group) || []
      list.push(e)
      map.set(e.group, list)
    }
    return Array.from(map.entries())
  }, [settings])

  if (loading) return <p className="text-sm text-slate-500">Loading notification settings…</p>
  if (!settings) return <p className="text-sm text-rose-600">{error || 'Settings unavailable'}</p>

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-bold text-slate-900">Email & Notification Settings</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Control which events notify your people, and whether they arrive in-app, by email, or both.
          </p>
        </div>
        <Button size="sm" onClick={save} disabled={saving}>
          {saved ? <><Check className="size-4" /> Saved</> : <><Save className="size-4" /> {saving ? 'Saving…' : 'Save changes'}</>}
        </Button>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">{error}</div>}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center justify-between rounded-xl border border-slate-200 p-4">
          <div>
            <div className="text-sm font-bold text-slate-900">In-app notifications</div>
            <div className="text-xs text-slate-500">Master switch — off silences the bell for the whole company.</div>
          </div>
          <ToggleSwitch label="In-app master" checked={settings.inAppEnabled} onChange={(v) => setSettings({ ...settings, inAppEnabled: v })} />
        </div>
        <div className="flex items-center justify-between rounded-xl border border-slate-200 p-4">
          <div>
            <div className="text-sm font-bold text-slate-900">Email notifications</div>
            <div className="text-xs text-slate-500">Master switch — off stops every notification email (incl. welcome & letters).</div>
          </div>
          <ToggleSwitch label="Email master" checked={settings.emailEnabled} onChange={(v) => setSettings({ ...settings, emailEnabled: v })} />
        </div>
      </div>

      {groups.map(([group, events]) => (
        <div key={group}>
          <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">{group}</h4>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="grid grid-cols-[1fr_70px_70px] gap-2 bg-slate-50 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <span>Event</span>
              <span className="text-center">In-app</span>
              <span className="text-center">Email</span>
            </div>
            <ul className="divide-y divide-slate-100">
              {events.map((e) => (
                <li key={e.key} className="grid grid-cols-[1fr_70px_70px] items-center gap-2 px-4 py-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{e.label}</div>
                    <div className="text-xs text-slate-500">{e.description}</div>
                  </div>
                  <div className="flex justify-center">
                    {e.supportsInApp ? (
                      <ToggleSwitch
                        label={`${e.label} in-app`}
                        checked={e.inApp && settings.inAppEnabled}
                        disabled={!settings.inAppEnabled}
                        onChange={(v) => patchEvent(e.key, { inApp: v })}
                      />
                    ) : (
                      <span className="text-xs text-slate-300">—</span>
                    )}
                  </div>
                  <div className="flex justify-center">
                    {e.supportsEmail ? (
                      <ToggleSwitch
                        label={`${e.label} email`}
                        checked={e.email && settings.emailEnabled}
                        disabled={!settings.emailEnabled}
                        onChange={(v) => patchEvent(e.key, { email: v })}
                      />
                    ) : (
                      <span className="text-xs text-slate-300">—</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ))}
    </div>
  )
}
