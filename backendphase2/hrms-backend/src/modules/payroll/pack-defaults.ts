import { DEFAULT_COMPLIANCE_PROFILES } from '../compensation/default-profiles';
import type { SalaryComponentRule } from '../compensation/salary-calculator';

const CODE_TO_PROFILE_COUNTRY: Record<string, string> = {
  IN: 'India',
  AE: 'UAE',
  US: 'USA',
  SG: 'Singapore',
  CM: 'Cameroon',
  TD: 'Chad',
};

/** Default CTC lines for a built-in country pack (used when HR picks that country). */
export function getDefaultComponentsForPack(code: string): SalaryComponentRule[] {
  const countryName = CODE_TO_PROFILE_COUNTRY[String(code || 'IN').toUpperCase()] || 'India';
  const seed = DEFAULT_COMPLIANCE_PROFILES.find(
    (p) => p.country.toLowerCase() === countryName.toLowerCase()
  );
  return seed ? (JSON.parse(JSON.stringify(seed.components)) as SalaryComponentRule[]) : [];
}

export function getDefaultStructureMeta(code: string): {
  countryName: string;
  currencyCode: string;
  structureName: string;
} {
  const c = String(code || 'IN').toUpperCase();
  const countryName = CODE_TO_PROFILE_COUNTRY[c] || 'India';
  const seed = DEFAULT_COMPLIANCE_PROFILES.find(
    (p) => p.country.toLowerCase() === countryName.toLowerCase()
  );
  return {
    countryName,
    currencyCode: seed?.currencyCode || 'INR',
    structureName: seed?.name || `${countryName} — Standard CTC`,
  };
}
