import { redirect } from 'next/navigation'

/** Alias — Shifts live under /roster */
export default function ShiftsAliasPage() {
  redirect('/roster')
}
