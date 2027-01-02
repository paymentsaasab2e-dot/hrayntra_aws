export interface CountryOption {
  code: string
  label: string
  flag: string
  hint?: string
}

export const HRMS_COUNTRY_OPTIONS: CountryOption[] = [
  { code: 'GLOBAL', label: 'Global (All Countries)', flag: '🌐', hint: 'Applies across every country' },
  { code: 'CM', label: 'Cameroon', flag: '🇨🇲', hint: 'Law No. 92/007, CNPS, IRPP' },
  { code: 'IN', label: 'India', flag: '🇮🇳', hint: 'Shops Act, POSH, DPDP, PF/ESI' },
  { code: 'AE', label: 'UAE', flag: '🇦🇪', hint: 'MOHRE Decree-Law No. 33' },
  { code: 'US', label: 'United States', flag: '🇺🇸', hint: 'FLSA, FMLA, PTO baseline' },
  { code: 'SG', label: 'Singapore', flag: '🇸🇬', hint: 'Employment Act & CPF' },
  { code: 'EU', label: 'European Union', flag: '🇪🇺', hint: 'Working Time Directive, GDPR' },
  { code: 'TD', label: 'Chad', flag: '🇹🇩', hint: 'CEMAC / Chad Labour Code' },
  { code: 'FR', label: 'France', flag: '🇫🇷', hint: 'Code du travail, GDPR' },
  { code: 'GB', label: 'United Kingdom', flag: '🇬🇧', hint: 'UK Employment Rights' },
  { code: 'NG', label: 'Nigeria', flag: '🇳🇬', hint: 'Nigerian Labour Act' },
  { code: 'CI', label: "Côte d'Ivoire", flag: '🇨🇮', hint: 'Code du travail CI' },
  { code: 'SN', label: 'Senegal', flag: '🇸🇳', hint: 'Code du travail SN' },
  { code: 'GA', label: 'Gabon', flag: '🇬🇦', hint: 'CEMAC / Gabon Labour Code' },
  { code: 'CG', label: 'Republic of Congo', flag: 'CG', hint: 'CEMAC Labour Code' },
  { code: 'KE', label: 'Kenya', flag: '🇰🇪', hint: 'Employment Act' },
  { code: 'GH', label: 'Ghana', flag: 'GH', hint: 'Labour Act 651' },
  { code: 'ZA', label: 'South Africa', flag: '🇿🇦', hint: 'BCEA & POPIA' },
]

export function getCountryMeta(code?: string | null): CountryOption {
  const normalized = String(code || 'GLOBAL').trim().toUpperCase() || 'GLOBAL'
  const match = HRMS_COUNTRY_OPTIONS.find((c) => c.code === normalized)
  if (match) return match
  return { code: normalized, label: normalized, flag: '🏳️' }
}

export function formatAssignmentLabel(
  mode?: string | null,
  country?: string | null,
  assignedIds?: string[] | null
): string {
  const m = String(mode || 'ALL').toUpperCase()
  const c = getCountryMeta(country)
  if (m === 'SELECTED') {
    const n = Array.isArray(assignedIds) ? assignedIds.length : 0
    return `${n} employee${n === 1 ? '' : 's'}`
  }
  if (m === 'COUNTRY' && c.code !== 'GLOBAL') {
    return `${c.code} staff`
  }
  return c.code === 'GLOBAL' ? 'All staff' : `${c.code} / All`
}
