export interface TimeZoneOption {
  value: string
  label: string
  region: string
  offset: string
}

const FEATURED_TIME_ZONES: Array<{ value: string; label: string; region: string }> = [
  // Africa
  { value: 'Africa/Douala', label: 'Cameroon — Douala / Yaoundé (WAT)', region: 'Africa' },
  { value: 'Africa/Ndjamena', label: 'Chad — N’Djamena (WAT)', region: 'Africa' },
  { value: 'Africa/Lagos', label: 'Nigeria — Lagos / Abuja (WAT)', region: 'Africa' },
  { value: 'Africa/Libreville', label: 'Gabon — Libreville (WAT)', region: 'Africa' },
  { value: 'Africa/Brazzaville', label: 'Republic of the Congo — Brazzaville (WAT)', region: 'Africa' },
  { value: 'Africa/Kinshasa', label: 'DR Congo — Kinshasa (WAT)', region: 'Africa' },
  { value: 'Africa/Bangui', label: 'Central African Republic — Bangui (WAT)', region: 'Africa' },
  { value: 'Africa/Malabo', label: 'Equatorial Guinea — Malabo (WAT)', region: 'Africa' },
  { value: 'Africa/Abidjan', label: 'Ivory Coast — Abidjan (GMT)', region: 'Africa' },
  { value: 'Africa/Accra', label: 'Ghana — Accra (GMT)', region: 'Africa' },
  { value: 'Africa/Dakar', label: 'Senegal — Dakar (GMT)', region: 'Africa' },
  { value: 'Africa/Casablanca', label: 'Morocco — Casablanca', region: 'Africa' },
  { value: 'Africa/Algiers', label: 'Algeria — Algiers (CET)', region: 'Africa' },
  { value: 'Africa/Tunis', label: 'Tunisia — Tunis (CET)', region: 'Africa' },
  { value: 'Africa/Cairo', label: 'Egypt — Cairo (EET)', region: 'Africa' },
  { value: 'Africa/Johannesburg', label: 'South Africa — Johannesburg (SAST)', region: 'Africa' },
  { value: 'Africa/Nairobi', label: 'Kenya — Nairobi (EAT)', region: 'Africa' },
  { value: 'Africa/Addis_Ababa', label: 'Ethiopia — Addis Ababa (EAT)', region: 'Africa' },
  { value: 'Africa/Kampala', label: 'Uganda — Kampala (EAT)', region: 'Africa' },
  { value: 'Africa/Kigali', label: 'Rwanda — Kigali (CAT)', region: 'Africa' },

  // Asia & Middle East
  { value: 'Asia/Kolkata', label: 'India — Kolkata / Mumbai / Delhi (IST)', region: 'Asia & Middle East' },
  { value: 'Asia/Dubai', label: 'UAE — Dubai / Abu Dhabi (GST)', region: 'Asia & Middle East' },
  { value: 'Asia/Riyadh', label: 'Saudi Arabia — Riyadh (AST)', region: 'Asia & Middle East' },
  { value: 'Asia/Qatar', label: 'Qatar — Doha (AST)', region: 'Asia & Middle East' },
  { value: 'Asia/Kuwait', label: 'Kuwait (AST)', region: 'Asia & Middle East' },
  { value: 'Asia/Muscat', label: 'Oman — Muscat (GST)', region: 'Asia & Middle East' },
  { value: 'Asia/Singapore', label: 'Singapore (SGT)', region: 'Asia & Middle East' },
  { value: 'Asia/Kuala_Lumpur', label: 'Malaysia — Kuala Lumpur (MYT)', region: 'Asia & Middle East' },
  { value: 'Asia/Bangkok', label: 'Thailand — Bangkok (ICT)', region: 'Asia & Middle East' },
  { value: 'Asia/Manila', label: 'Philippines — Manila (PHT)', region: 'Asia & Middle East' },
  { value: 'Asia/Jakarta', label: 'Indonesia — Jakarta (WIB)', region: 'Asia & Middle East' },
  { value: 'Asia/Dhaka', label: 'Bangladesh — Dhaka (BST)', region: 'Asia & Middle East' },
  { value: 'Asia/Karachi', label: 'Pakistan — Karachi (PKT)', region: 'Asia & Middle East' },
  { value: 'Asia/Colombo', label: 'Sri Lanka — Colombo', region: 'Asia & Middle East' },
  { value: 'Asia/Kathmandu', label: 'Nepal — Kathmandu (NPT)', region: 'Asia & Middle East' },
  { value: 'Asia/Hong_Kong', label: 'Hong Kong (HKT)', region: 'Asia & Middle East' },
  { value: 'Asia/Shanghai', label: 'China — Shanghai / Beijing (CST)', region: 'Asia & Middle East' },
  { value: 'Asia/Tokyo', label: 'Japan — Tokyo (JST)', region: 'Asia & Middle East' },
  { value: 'Asia/Seoul', label: 'South Korea — Seoul (KST)', region: 'Asia & Middle East' },

  // Europe
  { value: 'Europe/London', label: 'United Kingdom — London (GMT/BST)', region: 'Europe' },
  { value: 'Europe/Paris', label: 'France — Paris (CET/CEST)', region: 'Europe' },
  { value: 'Europe/Berlin', label: 'Germany — Berlin (CET/CEST)', region: 'Europe' },
  { value: 'Europe/Madrid', label: 'Spain — Madrid (CET/CEST)', region: 'Europe' },
  { value: 'Europe/Rome', label: 'Italy — Rome (CET/CEST)', region: 'Europe' },
  { value: 'Europe/Amsterdam', label: 'Netherlands — Amsterdam (CET/CEST)', region: 'Europe' },
  { value: 'Europe/Zurich', label: 'Switzerland — Zurich (CET/CEST)', region: 'Europe' },
  { value: 'Europe/Dublin', label: 'Ireland — Dublin (GMT/IST)', region: 'Europe' },
  { value: 'Europe/Istanbul', label: 'Turkey — Istanbul (TRT)', region: 'Europe' },

  // Americas
  { value: 'America/New_York', label: 'USA — New York (Eastern)', region: 'Americas' },
  { value: 'America/Chicago', label: 'USA — Chicago (Central)', region: 'Americas' },
  { value: 'America/Denver', label: 'USA — Denver (Mountain)', region: 'Americas' },
  { value: 'America/Los_Angeles', label: 'USA — Los Angeles (Pacific)', region: 'Americas' },
  { value: 'America/Toronto', label: 'Canada — Toronto (Eastern)', region: 'Americas' },
  { value: 'America/Vancouver', label: 'Canada — Vancouver (Pacific)', region: 'Americas' },
  { value: 'America/Mexico_City', label: 'Mexico — Mexico City', region: 'Americas' },
  { value: 'America/Sao_Paulo', label: 'Brazil — São Paulo', region: 'Americas' },
  { value: 'America/Argentina/Buenos_Aires', label: 'Argentina — Buenos Aires', region: 'Americas' },

  // Oceania & UTC
  { value: 'Australia/Sydney', label: 'Australia — Sydney (AEST/AEDT)', region: 'Oceania & Global' },
  { value: 'Australia/Melbourne', label: 'Australia — Melbourne (AEST/AEDT)', region: 'Oceania & Global' },
  { value: 'Australia/Perth', label: 'Australia — Perth (AWST)', region: 'Oceania & Global' },
  { value: 'Pacific/Auckland', label: 'New Zealand — Auckland (NZST/NZDT)', region: 'Oceania & Global' },
  { value: 'UTC', label: 'UTC (Coordinated Universal Time)', region: 'Oceania & Global' },
]

export function getUtcOffsetLabel(timeZone: string, date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(date)
    const raw = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT'
    if (raw === 'GMT' || raw === 'UTC') return 'UTC+00:00'
    const normalized = raw.replace(/^GMT/, 'UTC')
    const match = normalized.match(/^UTC([+-])(\d{1,2})(?::?(\d{2}))?$/)
    if (!match) return normalized
    const sign = match[1]
    const hrs = String(match[2]).padStart(2, '0')
    const mins = String(match[3] || '00').padStart(2, '0')
    return `UTC${sign}${hrs}:${mins}`
  } catch {
    return 'UTC'
  }
}

let cachedOptions: TimeZoneOption[] | null = null

export function getAllTimeZoneOptions(): TimeZoneOption[] {
  if (cachedOptions) return cachedOptions

  const seen = new Set<string>()
  const result: TimeZoneOption[] = []
  const now = new Date()

  for (const item of FEATURED_TIME_ZONES) {
    seen.add(item.value)
    const offset = getUtcOffsetLabel(item.value, now)
    result.push({
      value: item.value,
      label: `(${offset}) ${item.label} — ${item.value}`,
      region: item.region,
      offset,
    })
  }

  // Append every other IANA timezone supported by the runtime so any country works
  try {
    const supported: string[] =
      typeof (Intl as any).supportedValuesOf === 'function'
        ? (Intl as any).supportedValuesOf('timeZone')
        : []
    for (const tz of supported) {
      if (seen.has(tz)) continue
      seen.add(tz)
      const offset = getUtcOffsetLabel(tz, now)
      const region = tz.includes('/') ? tz.split('/')[0] : 'Other'
      result.push({
        value: tz,
        label: `(${offset}) ${tz.replace(/_/g, ' ')}`,
        region,
        offset,
      })
    }
  } catch {
    // Fallback cleanly to FEATURED_TIME_ZONES
  }

  cachedOptions = result
  return result
}

export function getGroupedTimeZoneOptions(): Array<{ region: string; options: TimeZoneOption[] }> {
  const all = getAllTimeZoneOptions()
  const groups = new Map<string, TimeZoneOption[]>()
  for (const opt of all) {
    const list = groups.get(opt.region) || []
    list.push(opt)
    groups.set(opt.region, list)
  }
  return Array.from(groups.entries()).map(([region, options]) => ({ region, options }))
}

export function detectDefaultTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (tz) return tz
  } catch {
    // ignore
  }
  return 'UTC'
}

export function formatCurrentTimeInTimeZone(timeZone?: string, date: Date = new Date()): string {
  try {
    return date.toLocaleTimeString('en-US', {
      ...(timeZone ? { timeZone } : {}),
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
  } catch {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
  }
}

export function formatDateInTimeZone(timeZone?: string, date: Date = new Date()): string {
  try {
    return date.toLocaleDateString('en-US', {
      ...(timeZone ? { timeZone } : {}),
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  } catch {
    return date.toLocaleDateString('en-US', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  }
}

export function formatShortTimeZoneBadge(timeZone?: string): string {
  if (!timeZone) return ''
  const offset = getUtcOffsetLabel(timeZone)
  const shortCity = timeZone.split('/').pop()?.replace(/_/g, ' ') || timeZone
  return `${shortCity} (${offset})`
}
