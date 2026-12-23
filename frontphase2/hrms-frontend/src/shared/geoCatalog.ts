import catalog from './countryCatalog.json'
import { WORLD_CURRENCIES, type WorldCurrencyEntry } from './worldCurrencies'

export type HrmsCountryOption = {
  code: string
  name: string
  currency: string
}

type CatalogRow = {
  name: string
  currency: string
}

const COUNTRY_CATALOG = catalog as Record<string, CatalogRow>

export const HRMS_COUNTRIES: HrmsCountryOption[] = Object.entries(COUNTRY_CATALOG)
  .map(([code, row]) => ({
    code,
    name: row.name,
    currency: row.currency || 'USD',
  }))
  .sort((a, b) => a.name.localeCompare(b.name))

const COUNTRY_BY_NAME = new Map(HRMS_COUNTRIES.map((row) => [row.name.toLowerCase(), row]))
const COUNTRY_BY_CODE = new Map(HRMS_COUNTRIES.map((row) => [row.code.toLowerCase(), row]))

export function findHrmsCountry(value?: string | null): HrmsCountryOption | undefined {
  const raw = String(value || '').trim()
  if (!raw) return undefined
  return COUNTRY_BY_CODE.get(raw.toLowerCase()) || COUNTRY_BY_NAME.get(raw.toLowerCase())
}

export function recommendHrmsCountries(query: string, limit = 12): HrmsCountryOption[] {
  const q = query.trim().toLowerCase()
  if (!q) return HRMS_COUNTRIES
  const starts = HRMS_COUNTRIES.filter(
    (row) => row.name.toLowerCase().startsWith(q) || row.code.toLowerCase().startsWith(q)
  )
  const contains = HRMS_COUNTRIES.filter(
    (row) =>
      !starts.includes(row) &&
      (row.name.toLowerCase().includes(q) || row.code.toLowerCase().includes(q) || row.currency.toLowerCase().includes(q))
  )
  return [...starts, ...contains].slice(0, limit)
}

const CURRENCY_BY_CODE = new Map(WORLD_CURRENCIES.map((row) => [row.code, row]))

export function getHrmsCurrencies(): WorldCurrencyEntry[] {
  const extra = HRMS_COUNTRIES
    .map((row) => row.currency)
    .filter((code) => code && code !== 'XXX' && !CURRENCY_BY_CODE.has(code))
    .map((code) => ({
      code,
      name: code,
      countries: HRMS_COUNTRIES.filter((row) => row.currency === code).map((row) => row.name).join(', '),
    }))
  return [...WORLD_CURRENCIES, ...extra]
}

export function findHrmsCurrency(code?: string | null): WorldCurrencyEntry | undefined {
  const upper = String(code || '').trim().toUpperCase()
  if (!upper) return undefined
  return getHrmsCurrencies().find((row) => row.code === upper)
}

export function recommendHrmsCurrencies(query: string): WorldCurrencyEntry[] {
  const rows = getHrmsCurrencies()
  const q = query.trim().toLowerCase()
  if (!q) return rows
  return rows.filter((row) =>
    `${row.code} ${row.name} ${row.countries}`.toLowerCase().includes(q)
  )
}

export function currencyForCountry(country?: string | null): string {
  return findHrmsCountry(country)?.currency || 'INR'
}
