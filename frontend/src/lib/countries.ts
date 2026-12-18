/** Countries the app supports. Keep in step with packages/core/src/corridors.ts. */
export type CountryCode = 'GH' | 'NG' | 'US' | 'KE' | 'GB' | 'PH';

export interface Country {
  code: CountryCode;
  name: string;
  /** Emoji flag. Only for data/logs — render visuals with <Flag code={code} />, since Windows has no flag emoji glyphs. */
  flag: string;
  currency: 'GHS' | 'NGN' | 'USD' | 'KES' | 'GBP' | 'PHP';
  symbol: string;
  /** What the recipient can cash out to locally (not yet live; USDC on Stellar is). */
  localRail: string;
}

export const COUNTRIES: Record<CountryCode, Country> = {
  GH: {
    code: 'GH',
    name: 'Ghana',
    flag: '🇬🇭',
    currency: 'GHS',
    symbol: '₵',
    localRail: 'Mobile Money',
  },
  NG: {
    code: 'NG',
    name: 'Nigeria',
    flag: '🇳🇬',
    currency: 'NGN',
    symbol: '₦',
    localRail: 'Bank transfer',
  },
  US: {
    code: 'US',
    name: 'United States',
    flag: '🇺🇸',
    currency: 'USD',
    symbol: '$',
    localRail: 'Bank transfer (ACH)',
  },
  KE: { code: 'KE', name: 'Kenya', flag: '🇰🇪', currency: 'KES', symbol: 'KSh', localRail: 'M-Pesa' },
  GB: { code: 'GB', name: 'United Kingdom', flag: '🇬🇧', currency: 'GBP', symbol: '£', localRail: 'Faster Payments' },
  PH: { code: 'PH', name: 'Philippines', flag: '🇵🇭', currency: 'PHP', symbol: '₱', localRail: 'InstaPay' },
};

export const COUNTRY_LIST = Object.values(COUNTRIES);

