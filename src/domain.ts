export type Currency = 'CAD' | 'USD'
export type Status = 'open' | 'closed' | 'expired' | 'assigned' | 'exercised' | 'cancelled' | 'unknown'
export type Kind = 'call' | 'put' | 'stock'
export type Greek = 'delta' | 'gamma' | 'theta' | 'vega' | 'rho'
export type Greeks = Partial<Record<Greek, number>>
export const greekKeys: Greek[] = ['delta', 'gamma', 'theta', 'vega', 'rho']

export interface Leg {
  kind: Kind
  qty: number
  multiplier: number
  strike?: number
  expiry?: string
  entry?: number
  exit?: number
  iv?: number
  greeks: Greeks
  source: string
}

export interface Trade {
  id: string
  group?: string
  ticker: string
  exchange?: string
  currency: Currency
  opened?: string
  closed?: string
  status: Status
  statusLabel: string
  strategy?: string
  entryType?: string
  entry?: number
  exit?: number
  fees: number
  exitFees: number
  basis?: number
  realized?: number
  unrealized?: number
  maxLoss?: number
  maxProfit?: number
  breakeven?: string
  pop?: number
  spot?: number
  mark?: number
  priceScale: number
  value?: number
  markDate?: string
  dte?: number
  iv?: number
  greeks: Greeks
  notes?: string
  thesis?: string
  plan?: string
  rawLegs?: string
  legs: Leg[]
  structuredRow: boolean
}

export interface Mark {
  id: string
  date: string
  ticker?: string
  spot?: number
  mark?: number
  value?: number
  unrealized?: number
  dte?: number
}

export interface CashEntry {
  date?: string
  description?: string
  cad?: number
  usd?: number
  cadChange?: number
  usdChange?: number
}

export interface Account {
  startingCAD?: number
  startingUSD?: number
  cashCAD?: number
  cashUSD?: number
  fx?: number
  fxDate?: string
  asOf?: string
}

export interface Ledger {
  trades: Trade[]
  marks: Mark[]
  cash: CashEntry[]
  account: Account
  warnings: string[]
}

export interface Position {
  id: string
  ticker: string
  currency: Currency
  strategy: string
  status: Status
  opened?: string
  closed?: string
  trades: Trade[]
  legs: Leg[]
  basis?: number
  realized?: number
  unrealized?: number
  spot?: number
  markDate?: string
  dte?: number
  value?: number
  iv?: number
  greeks: Greeks
}

export const terminal = (status: Status) =>
  status === 'closed' || status === 'expired' || status === 'assigned' || status === 'exercised'

export const cash = (value: number | undefined, currency: Currency = 'CAD', digits = 2) =>
  value === undefined || Number.isNaN(value) ? '—' : !Number.isFinite(value) ? 'Unlimited' :
    new Intl.NumberFormat('en-CA', { style: 'currency', currency, currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value).replace(/^(-?)\$/, currency === 'CAD' ? '$1C$' : '$&')

export const signedCash = (value: number | undefined, currency: Currency = 'CAD', digits = 2) =>
  (value !== undefined && value > 0 ? '+' : '') + cash(value, currency, digits)

export const toCAD = (value: number | undefined, currency: Currency, fx?: number) =>
  value === undefined || currency === 'CAD' || value === 0 ? value :
    fx !== undefined && fx > 0 ? value * fx : undefined

export const cadCash = (value: number | undefined, currency: Currency, fx?: number, digits = 2) =>
  cash(toCAD(value, currency, fx), 'CAD', digits)
export const signedCAD = (value: number | undefined, currency: Currency, fx?: number) =>
  signedCash(toCAD(value, currency, fx))

export const prettyDate = (value?: string) => value ?
  new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(value.slice(0, 10) + 'T00:00:00Z')) : '—'

export const pacificDay = (value = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', year: 'numeric',
    month: '2-digit', day: '2-digit' }).formatToParts(value)
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-')
}

export const DAY = 86_400_000
export const dayDiff = (start: string, end: string) =>
  Math.round((Date.parse(end.slice(0, 10)) - Date.parse(start.slice(0, 10))) / DAY)
