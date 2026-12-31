"use client"
import * as React from 'react'
import { useParams } from 'next/navigation'
import { api } from '@/shared/api'

export default function PrintablePayslipPage() {
  const params = useParams<{ id: string }>()
  const payslipId = Array.isArray(params?.id) ? params.id[0] : params?.id
  const [html, setHtml] = React.useState<string>('')
  const [error, setError] = React.useState<string>('')
  const [loading, setLoading] = React.useState<boolean>(true)

  React.useEffect(() => {
    if (!payslipId) {
      setError('Missing payslip ID.')
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError('')
    api.payroll
      .generatePayslip(payslipId)
      .then((res: any) => {
        if (cancelled) return
        const data = res?.data || res
        const docHtml = data?.html || ''
        if (!docHtml) {
          setError('Payslip content is empty.')
          return
        }
        setHtml(docHtml)
        const name = data?.employeeName ? ` — ${data.employeeName}` : ''
        const period = data?.period ? ` ${data.period}` : ''
        document.title = `Monthly Payslip${period}${name}`
      })
      .catch((err: any) => {
        if (cancelled) return
        setError(err?.message || 'Unable to load monthly payslip.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [payslipId])

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#eef2f7] text-sm text-slate-600">
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-3 shadow-sm">
          <div className="size-4 animate-spin rounded-full border-2 border-[#0f4c5c] border-t-transparent" />
          <span>Loading monthly payslip...</span>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#eef2f7] p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-base font-bold text-slate-900">Could not open payslip</h1>
          <p className="mt-2 text-sm text-slate-600">{error}</p>
          <button
            type="button"
            onClick={() => window.close()}
            className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Close tab
          </button>
        </div>
      </div>
    )
  }

  return (
    <iframe
      title="Monthly Payslip"
      srcDoc={html}
      className="block h-screen w-screen border-0 bg-[#eef2f7]"
    />
  )
}
