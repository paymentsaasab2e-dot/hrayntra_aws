'use client'
import * as React from 'react'
import { Button, Input, SectionCard } from '@hryantra/ui'
import { useStore } from '@/store/StoreProvider'

type LoginMode = 'tenant' | 'platform'

export function LoginScreen({ mode = 'tenant' }: { mode?: LoginMode }) {
  const { login } = useStore()
  const isPlatform = mode === 'platform'

  const [email, setEmail] = React.useState('')
  const [password, setPassword] = React.useState('')
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(false)

  const handleLogin = async () => {
    try {
      setError(null)
      setLoading(true)
      await login({ email, password })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className={`flex min-h-screen items-center justify-center p-6 ${
        isPlatform ? 'bg-slate-950' : 'bg-ds-neutral-100'
      }`}
    >
      <SectionCard
        title={isPlatform ? 'Platform Console — Sign in' : 'Framework — Sign in'}
        className={`w-full max-w-md ${isPlatform ? 'border-slate-700 bg-slate-900 text-slate-100' : ''}`}
      >
        <div className="flex flex-col gap-4">
          <label className="text-ds-label text-ds-neutral-700">Email</label>
          <Input value={email} onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)} />

          <label className="text-ds-label text-ds-neutral-700">Password</label>
          <Input
            type="password"
            value={password}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
          />

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <Button variant="default" onClick={handleLogin} disabled={loading}>
            {loading ? 'Signing in...' : 'Login'}
          </Button>
        </div>
      </SectionCard>
    </div>
  )
}
