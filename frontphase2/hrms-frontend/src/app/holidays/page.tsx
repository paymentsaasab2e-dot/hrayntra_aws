import { redirect } from 'next/navigation'

/** Alias — Holidays live under /time-off */
export default function HolidaysAliasPage() {
  redirect('/time-off')
}
