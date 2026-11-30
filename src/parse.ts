import Papa from 'papaparse'
import { greekKeys, pacificDay, terminal, type Account, type CashEntry, type Greeks, type Ledger, type Leg, type Mark, type Status, type Trade } from './domain'

export const aliases = {
  id: ['Trade ID', 'ID', 'Position ID'],
  group: ['Trade group ID', 'Group ID', 'Strategy ID', 'Group'],
  opened: ['Date opened (PT)', 'Date opened', 'Entry timestamp', 'Entry date', 'Opened', 'Open date', 'Entry time'],
  ticker: ['Ticker', 'Underlying ticker', 'Underlying', 'Symbol'],
  exchange: ['Exchange', 'Venue'], currency: ['Currency', 'CCY'],
  strategy: ['Strategy', 'Strategy type'], legs: ['Legs', 'Option legs', 'Leg details'],
  qty: ['Qty / contracts', 'Quantity', 'Qty', 'Contracts', 'Shares'], multiplier: ['Multiplier', 'Contract multiplier'],
  entryType: ['Entry type', 'Debit / credit', 'Cash flow'], entry: ['Entry price', 'Open price', 'Entry premium'],
  fees: ['Fees', 'Entry fees', 'Open fees'], basis: ['Cost basis / net credit', 'Cost basis', 'Net debit', 'Net credit', 'Net cost'],
  maxLoss: ['Max loss'], maxProfit: ['Max profit'], breakeven: ['Breakeven', 'Break-even'],
  pop: ['PoP at entry', 'Probability of profit'], thesis: ['Thesis', 'Rationale'],
  plan: ['Planned exit / stop / target', 'Plan', 'Planned exit'], status: ['Status', 'Trade status'],
  closed: ['Close date', 'Exit timestamp', 'Exit date', 'Date closed', 'Closed at', 'Exit time'],
  exit: ['Exit price', 'Close price', 'Exit premium'], exitFees: ['Exit fees', 'Close fees'],
  realized: ['Realized P&L', 'Realized P&L $', 'Realized PnL'], notes: ['Notes', 'Note', 'Comments'],
  unrealized: ['Unrealized P&L $', 'Unrealized P&L', 'Unrealized PnL', 'Open P&L'],
  spot: ['Underlying price', 'Spot', 'Stock price', 'Underlying mark'], mark: ['Position mark (mid)', 'Mark', 'Current price'],
  value: ['Market value', 'Position value'], markDate: ['Mark date', 'As of', 'Quote date'],
  dte: ['Days to expiry', 'DTE'], option: ['Option type', 'Right', 'Instrument type', 'Asset type'],
  side: ['Side', 'Direction', 'Action'], strike: ['Strike', 'Strike price'],
  expiry: ['Expiry', 'Expiration', 'Expiry date', 'Expiration date'],
  iv: ['IV', 'Implied volatility'], delta: ['Delta'], gamma: ['Gamma'], theta: ['Theta'], vega: ['Vega'], rho: ['Rho'],
  startingCAD: ['Starting balance (CAD)', 'Starting CAD'], startingUSD: ['Starting balance (USD)', 'Starting USD'],
  cashCAD: ['CAD cash', 'CAD balance'], cashUSD: ['USD cash', 'USD balance'],
  fx: ['USD/CAD FX', 'USD to CAD', 'USDCAD', 'FX rate'],
} as const

export type Field = keyof typeof aliases
export type Mapping = Partial<Record<Field, string>>
type Row = Record<string, unknown>
export interface RawTable { headers: string[]; rows: Row[] }
export interface RawLedger { trades: RawTable; marks?: RawTable; cash?: RawTable; account: Account }

export const normalize = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const str = (value: unknown) => String(value ?? '').trim()
const present = (value: unknown) => value !== null && value !== undefined && value !== ''
const first = (row: Row, names: readonly string[]) => {
  const keys = Object.keys(row)
  for (const name of names) {
    const key = keys.find(key => normalize(key) === normalize(name))
    if (key !== undefined && present(row[key])) return row[key]
  }
}

export function number(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  const cleaned = str(value).replace(/[−–]/g, '-').replace(/^(?!$)\((.*)\)$/, '-$1')
    .replace(/(?:USD|CAD|US\$|C\$|CA\$|[$,%\s])/gi, '')
  if (!cleaned || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(cleaned)) return undefined
  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : undefined
}

const fraction = (value: unknown) => {
  const parsed = number(value)
  return parsed === undefined ? undefined : /%/.test(str(value)) || parsed > 1 ? parsed / 100 : parsed
}

function validDate(token: string) {
  const time = Date.parse(token.slice(0, 10) + 'T00:00:00Z')
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === token.slice(0, 10)
}

export function date(value: unknown): string | undefined {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    // Excel serial dates can round-trip a fraction of a second below the intended wall time.
    return new Date(Math.round(value.getTime() / 1000) * 1000).toISOString().slice(0, 19).replace(/T00:00:00$/, '')
  }
  if (typeof value === 'number' && value > 0 && value < 150000) {
    return date(new Date(Date.UTC(1899, 11, 30) + Math.round(value * 86400000)))
  }
  const raw = str(value).replace(/\s+(PT|PST|PDT)$/i, '')
  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(:\d{2})?(?:\.\d+)?(Z|[+-]\d\d:?\d\d)?)?$/i)
  if (iso) {
    if (!validDate(iso[1])) return undefined
    if (!iso[2]) return iso[1]
    const local = iso[1] + 'T' + iso[2] + (iso[3] ?? ':00')
    if (!iso[4]) return Number.isFinite(Date.parse(local + 'Z')) ? local : undefined
    const time = new Date(local + iso[4])
    if (!Number.isFinite(time.getTime())) return undefined
    const clock = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(time)
    return pacificDay(time) + 'T' + clock
  }
  const numeric = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(.*)$/)
  if (numeric) {
    const year = numeric[3].length === 2 ? '20' + numeric[3] : numeric[3]
    return date(year + '-' + numeric[1].padStart(2, '0') + '-' + numeric[2].padStart(2, '0') + numeric[4])
  }
  const clock = raw.match(/^(.*?)[,T ]+([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))?\s*([AP])M$/i)
  if (clock && Number(clock[2]) >= 1 && Number(clock[2]) <= 12) {
    const day = date(clock[1])
    const hour = Number(clock[2]) % 12 + (clock[5].toUpperCase() === 'P' ? 12 : 0)
    if (day) return date(day + 'T' + String(hour).padStart(2, '0') + ':' + clock[3] + ':' + (clock[4] ?? '00'))
  }
  if (!/[A-Za-z]/.test(raw)) return undefined
  const millis = Date.parse(raw + ' UTC')
  return Number.isFinite(millis) ? new Date(millis).toISOString().slice(0, 10) : undefined
}

function toTable(matrix: unknown[][], anchor: string[] = []) {
  const rowWithHeader = matrix.findIndex(row => anchor.some(key => row.some(v => normalize(v) === normalize(key))))
  const start = rowWithHeader >= 0 ? rowWithHeader : matrix.findIndex(row => row.some(present))
  if (start < 0) return { headers: [], rows: [] }
  const used = new Set<string>()
  const headers = matrix[start].map((value, index) => {
    const name = str(value).replace(/^\uFEFF/, '') || ('Column ' + (index + 1))
    let candidate = name
    for (let n = 2; used.has(candidate); n++) candidate = name + ' (' + n + ')'
    used.add(candidate)
    return candidate
  })
  return { headers, rows: matrix.slice(start + 1).filter(row => row.some(present)).map(row =>
    Object.fromEntries(headers.map((header, index) => [header, row[index]]))) }
}

export function readCSV(content: string): RawLedger {
  const parsed = Papa.parse<string[]>(content, { skipEmptyLines: 'greedy' })
  if (parsed.errors.some(error => error.type === 'Quotes')) throw new Error('The CSV contains an invalid quoted field.')
  if (!parsed.data.length || /^\s*</.test(content)) throw new Error('The URL or file did not return a trade CSV.')
  return { trades: toTable(parsed.data, aliases.ticker.slice()), account: {} }
}

function summary(matrix: unknown[][]): Account {
  const values: Account = {}
  for (const row of matrix) {
    const labelIndex = row.findIndex(present)
    if (labelIndex < 0) continue
    const label = normalize(row[labelIndex])
    for (const key of ['startingCAD', 'startingUSD', 'cashCAD', 'cashUSD', 'fx'] as const) {
      if (aliases[key].some(name => normalize(name) === label)) values[key] = number(row[labelIndex + 1])
    }
    if (label === 'totalequitycad') {
      const description = row.slice(labelIndex + 2).map(str).join(' ')
      const match = description.match(/1\s*USD\s*=\s*([\d.]+)\s*CAD/i)
      if (match) values.fx = number(match[1])
      const dated = description.match(/as of (\d{4}-\d{2}-\d{2})/i)
      if (dated) values.fxDate = dated[1]
    }
    if (label === 'lastupdated') values.asOf = date(str(row[labelIndex + 1]).replace(/,?\s+\d{1,2}:\d{2}\s*[AP]M.*$/i, ''))
  }
  return values
}

export async function readWorkbook(content: ArrayBuffer): Promise<RawLedger> {
  const XLSX = await import('xlsx')
  const book = XLSX.read(content, { type: 'array', cellDates: true, UTC: true })
  const matrix = (name: string) => XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, defval: null, blankrows: false })
  const nameFor = (...names: string[]) => book.SheetNames.find(name => names.some(candidate => normalize(name) === normalize(candidate)))
  const namedTrades = nameFor('Trades', 'Trade Log', 'Ledger')
  const recognized = book.SheetNames.find(name => matrix(name).some(row =>
    row.some(value => aliases.ticker.some(alias => normalize(alias) === normalize(value))) &&
    row.some(value => [...aliases.status, ...aliases.strategy, ...aliases.entry].some(alias => normalize(alias) === normalize(value)))))
  const trades = namedTrades ?? recognized ?? book.SheetNames[0]
  const marks = nameFor('Daily Log', 'Marks', 'Daily Marks')
  const cash = nameFor('Cash Ledger', 'Cash')
  const overview = nameFor('Summary', 'Account')
  if (!trades) throw new Error('This workbook has no sheets.')
  return {
    trades: toTable(matrix(trades), aliases.ticker.slice()),
    marks: marks ? toTable(matrix(marks), ['Trade ID']) : undefined,
    cash: cash ? toTable(matrix(cash), ['Entry ID', 'CAD change']) : undefined,
    account: overview ? summary(matrix(overview)) : {},
  }
}

export function findMapping(headers: string[], overrides: Mapping = {}): Mapping {
  return Object.fromEntries(Object.entries(aliases).map(([key, names]) => {
    const override = overrides[key as Field]
    return [key, override !== undefined ? (headers.includes(override) ? override : '') :
      names.map(name => headers.find(header => normalize(header) === normalize(name))).find(Boolean) ?? '']
  }))
}

function statusOf(value: unknown, closed?: string): Status {
  const key = normalize(value)
  if (!key) return closed ? 'closed' : 'unknown'
  if (['open', 'active', 'working', 'partiallyclosed', 'partial'].includes(key)) return 'open'
  if (['closed', 'complete', 'completed', 'filledclose', 'closedwin', 'closedloss', 'win', 'loss'].includes(key)) return 'closed'
  for (const [prefix, status] of Object.entries({ expir: 'expired', assign: 'assigned',
    exercis: 'exercised', cancel: 'cancelled', void: 'cancelled', reject: 'cancelled' } as const)) {
    if (key.startsWith(prefix)) return status
  }
  return 'unknown'
}

const kindOf = (value: unknown) => {
  const key = normalize(value)
  if (['c', 'call', 'calls'].includes(key)) return 'call'
  if (['p', 'put', 'puts'].includes(key)) return 'put'
  if (['stock', 'equity', 'etf', 'shares', 'share'].includes(key)) return 'stock'
}

const sideOf = (value: unknown) => {
  const key = normalize(value)
  if (['short', 'sell', 'sold', 'sto', 'selltoopen', 's', 'credit'].includes(key)) return -1
  if (['long', 'buy', 'bought', 'bto', 'buytoopen', 'b', 'debit'].includes(key)) return 1
}

function readGreeks(get: (key: Field) => unknown): Greeks {
  return Object.fromEntries(greekKeys.flatMap(key => {
    const parsed = number(get(key))
    return parsed === undefined ? [] : [[key, parsed]]
  }))
}

function readLeg(row: Row, defaults: { qty?: number; multiplier?: number }, source: string): Leg | undefined {
  const get = (names: string[]) => first(row, names)
  const kind = kindOf(get(['kind', 'right', 'type', 'option type', 'asset type', 'instrument'])) ??
    (get(['strike']) === undefined && get(['shares']) !== undefined ? 'stock' : undefined)
  if (!kind) return undefined
  const rawQty = number(get(['qty', 'quantity', 'contracts', 'shares'])) ?? defaults.qty ?? 1
  const qty = Math.abs(rawQty) * (sideOf(get(['side', 'action', 'direction'])) ?? (rawQty < 0 ? -1 : 1))
  const strike = number(get(['strike', 'strike price']))
  const expiry = date(get(['expiry', 'expiration', 'expiration date', 'expiry date']))
  const multiplier = number(get(['multiplier', 'contract multiplier'])) ?? (kind === 'stock' ? 1 : defaults.multiplier ?? 100)
  if (!qty || multiplier <= 0 || (kind !== 'stock' && (strike === undefined || strike <= 0 || !expiry))) return undefined
  const entry = number(get(['entry', 'entry price', 'premium', 'price']))
  return {
    kind, qty, multiplier, strike, expiry, entry: entry === undefined ? undefined : Math.abs(entry),
    exit: number(get(['exit', 'exit price'])), iv: fraction(get(['iv', 'implied volatility'])),
    greeks: readGreeks(key => get([key])), source,
  }
}

function textLeg(line: string, defaults: { qty?: number; multiplier?: number }): Leg | undefined {
  const side = line.match(/\b(BTO|STO|long|short|buy|bought|sell|sold|buy to open|sell to open)\b/i)
  const signed = line.match(/^\s*([+-])\s*(?=\d|call|put|shares|stock)/i)
  const expiry = line.match(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/)
  const occ = line.match(/\b[A-Z.]{1,9}\s*(\d{6})([CP])(\d{8})\b/i)
  const right = line.match(/\b(calls?|puts?|stock|shares?|equity|etf)\b/i)
  const attached = line.match(/\b(\d+(?:\.\d+)?)\s*([CP])\b/i)
  const withoutDate = expiry ? line.replace(expiry[0], ' ') : occ ? line.replace(occ[0], ' ') : line
  const premium = line.match(/(?:@|\b(?:premium|entry|price)\s*[=:]?)\s*[$]?\s*(\d+(?:\.\d+)?)/i)
  const explicitStrike = withoutDate.match(/\bstrike\s*[=:]?\s*\$?(\d+(?:\.\d+)?)/i)
  const nearRight = withoutDate.match(/\b(?:calls?|puts?)\s*\$?(\d+(?:\.\d+)?)/i)?.[1] ??
    withoutDate.match(/\$?(\d+(?:\.\d+)?)\s+(?:calls?|puts?)\b/i)?.[1]
  const qty = withoutDate.match(/(?:^\s*[+-]?\s*|\b(?:BTO|STO|long|short|buy|bought|sell|sold)\s+)(\d+)\s*(?:x\b|contracts?\b|shares?\b|(?=\s+(?:[A-Z]{1,6}(?:\.TO)?\s+)?(?:\d|call\b|put\b)))/i)
    ?? withoutDate.match(/^\s*([+-]?\d+)\s+(?=[A-Z]{1,8}\s*\d{6}[CP]\d{8})/i)
  if (!side && !signed && !qty?.[1]?.startsWith('-')) return undefined
  return readLeg({
    type: occ?.[2] ?? right?.[1]?.replace(/s$/i, '') ?? attached?.[2],
    qty: qty ? number(qty[1]) : undefined,
    side: side?.[1] ?? (signed?.[1] === '-' ? 'short' : signed ? 'long' : undefined),
    expiry: expiry?.[0] ?? (occ ? '20' + occ[1].slice(0, 2) + '-' + occ[1].slice(2, 4) + '-' + occ[1].slice(4) : undefined),
    strike: explicitStrike?.[1] ?? (occ ? Number(occ[3]) / 1000 : attached?.[1] ?? nearRight),
    entry: premium?.[1],
  }, defaults, line)
}

function parseLegs(value: unknown, defaults: { qty?: number; multiplier?: number }): { legs: Leg[]; failed: boolean } {
  const source = str(value)
  if (!source) return { legs: [] as Leg[], failed: false }
  if (/^[\[{]/.test(source)) {
    try {
      const json = JSON.parse(source)
      const items: unknown[] = Array.isArray(json) ? json : Array.isArray(json?.legs) ? json.legs : [json]
      const legs = items.map(item => item && typeof item === 'object' ? readLeg(item as Row, defaults, JSON.stringify(item)) : undefined)
      return { legs: legs.every(Boolean) ? legs.filter((leg): leg is Leg => !!leg) : [], failed: !legs.length || legs.some(leg => !leg) }
    } catch { return { legs: [] as Leg[], failed: true } }
  }
  const items = source.split(/\s*(?:\n|;|\||,\s*(?=(?:long|short|buy|sell|BTO|STO|[+-])\b)|\s+\/\s+)\s*/i).filter(Boolean)
  const legs = items.map(item => textLeg(item, defaults))
  return { legs: legs.every(Boolean) ? legs.filter((leg): leg is Leg => !!leg) : [], failed: !legs.length || legs.some(leg => !leg) }
}

export function parseLedger(raw: RawLedger, override: Mapping = {}): { ledger?: Ledger; mapping: Mapping; issues: string[] } {
  const mapping = findMapping(raw.trades.headers, override)
  const missing = (['ticker', 'status'] as const).filter(field => !mapping[field])
  if (missing.length) return { mapping, issues: missing.map(field => 'Map the ' + (field === 'ticker' ? 'Ticker' : 'Status') + ' column.') }
  const warnings: string[] = []
  const account = { ...raw.account }
  const trades: Trade[] = []
  const dates = (value: unknown) => date(value)
  for (const [index, row] of raw.trades.rows.entries()) {
    const get = (key: Field) => mapping[key] ? row[mapping[key]] : undefined
    const ticker = str(get('ticker')).toUpperCase()
    if (!ticker && (!str(get('id')) || /^no trades yet/i.test(str(get('id'))))) continue
    if (!/^[A-Z0-9^][A-Z0-9.^/=_-]{0,29}$/.test(ticker)) {
      warnings.push('Trade row ' + (index + 1) + ' has an invalid ticker and was skipped.')
      continue
    }
    const id = str(get('id')) || ticker + '-' + (index + 1)
    const opened = dates(get('opened'))
    const closed = dates(get('closed'))
    const statusLabel = str(get('status'))
    const status = statusOf(statusLabel, closed)
    if (status === 'unknown') warnings.push(id + ' has an unrecognized trade status' + (statusLabel ? ' (' + statusLabel + ')' : '') + '.')
    const strategy = str(get('strategy'))
    const entryType = str(get('entryType'))
    const entry = number(get('entry'))
    const exit = number(get('exit'))
    const fees = number(get('fees')) ?? 0
    const exitFees = number(get('exitFees')) ?? 0
    const qty = number(get('qty'))
    const multiplier = number(get('multiplier'))
    const rawLegs = str(get('legs'))
    const combined = parseLegs(get('legs'), { qty, multiplier })
    const strike = number(get('strike'))
    const expiry = dates(get('expiry'))
    const explicitKind = kindOf(get('option'))
    const inferredKind = explicitKind ?? (strike !== undefined ? kindOf(strategy.match(/\b(call|put)\b/i)?.[1]) : undefined)
    const equity = !rawLegs && !present(get('option')) && strike === undefined &&
      !/\b(?:call|put|option|spread|straddle|strangle|condor|butterfly|pmcc)\b/i.test(strategy)
    const side = get('side') ?? (inferredKind || /\bshort\b/i.test(strategy) ? (/\bshort\b/i.test(strategy) ? 'short' : entryType) : undefined)
    const tradeLeg = readLeg({
      type: inferredKind ?? (equity ? 'stock' : undefined), qty, multiplier,
      side, strike, expiry, entry, exit, iv: get('iv'),
      ...(inferredKind ? readGreeks(get) : {}),
    }, {}, '')
    const legs = rawLegs ? combined.legs : tradeLeg ? [tradeLeg] : []
    if (combined.failed || (!legs.length && status !== 'cancelled')) warnings.push(id + ' has leg details that could not be modeled.')
    const currencyText = normalize(get('currency'))
    const exchange = str(get('exchange'))
    const canadian = /\.(?:TO|V|CN|NE)$/.test(ticker) || /^(?:tsx|tsxv|venture|cse|neo|xtse|xcnq)$/i.test(exchange)
    const currency = currencyText === 'cad' || (!currencyText && canadian) ? 'CAD' : currencyText === 'usd' || !currencyText ? 'USD' : undefined
    if (!currency) {
      warnings.push(id + ' uses an unsupported currency and was skipped.')
      continue
    }
    const sign = /credit/i.test(entryType) || normalize(mapping.basis) === 'netcredit' ? -1 :
      /debit/i.test(entryType) || normalize(mapping.basis) === 'netdebit' ? 1 : legs.length === 1 ? Math.sign(legs[0].qty) : undefined
    const scale = Math.abs(qty ?? 1) * (multiplier ?? (legs.length === 1 ? legs[0].multiplier : 100))
    const rawBasis = number(get('basis'))
    const legBasis = legs.length && legs.every(leg => leg.entry !== undefined)
      ? legs.reduce((total, leg) => total + leg.qty * leg.multiplier * leg.entry!, fees) : undefined
    const basis = rawBasis !== undefined ? (sign === -1 ? -Math.abs(rawBasis) : rawBasis) :
      entry !== undefined && sign !== undefined ? sign * Math.abs(entry) * scale + fees : legBasis
    const suppliedValue = number(get('value'))
    const mark = number(get('mark'))
    const value = suppliedValue ?? (mark !== undefined && (basis !== undefined || sign !== undefined)
      ? (basis === undefined ? sign! : basis < 0 ? -1 : 1) * Math.abs(mark) * scale : undefined)
    const inferredRealized = terminal(status) && basis !== undefined && exit !== undefined
      ? (sign ?? (basis < 0 ? -1 : 1)) * Math.abs(exit) * scale - exitFees - basis : undefined
    for (const key of ['startingCAD', 'startingUSD', 'cashCAD', 'cashUSD', 'fx'] as const) {
      account[key] ??= number(get(key))
    }
    trades.push({ id, group: str(get('group')) || undefined, ticker, currency, exchange, opened, closed,
      status, statusLabel, strategy, legs, entryType, entry, exit, fees, exitFees, basis, value, mark, priceScale: scale,
      realized: number(get('realized')) ?? inferredRealized, unrealized: number(get('unrealized')) ??
        (value !== undefined && basis !== undefined ? value - basis : undefined),
      maxLoss: number(get('maxLoss')), maxProfit: number(get('maxProfit')), breakeven: str(get('breakeven')),
      pop: fraction(get('pop')), thesis: str(get('thesis')), plan: str(get('plan')), notes: str(get('notes')),
      rawLegs, spot: number(get('spot')), markDate: dates(get('markDate')), dte: number(get('dte')),
      iv: fraction(get('iv')), greeks: inferredKind ? {} : readGreeks(get), structuredRow: !!inferredKind || !!sideOf(get('side')),
    })
  }
  if (!trades.length && raw.trades.rows.some(row => str(mapping.ticker && row[mapping.ticker]))) {
    return { mapping, issues: ['No valid trade rows were found. Check the ticker and currency columns.'] }
  }
  const marks: Mark[] = (raw.marks?.rows ?? []).flatMap(row => {
    const id = str(first(row, aliases.id))
    const when = date(first(row, ['Date', 'Mark date']))
    if (!id || !when) return []
    return [{ id, date: when, ticker: str(first(row, aliases.ticker)).toUpperCase(),
      spot: number(first(row, aliases.spot)), mark: number(first(row, aliases.mark)),
      value: number(first(row, aliases.value)), unrealized: number(first(row, aliases.unrealized)),
      dte: number(first(row, aliases.dte)) }]
  })
  const cash: CashEntry[] = (raw.cash?.rows ?? []).flatMap(row => {
    const cad = number(first(row, ['CAD balance']))
    const usd = number(first(row, ['USD balance']))
    const cadChange = number(first(row, ['CAD change']))
    const usdChange = number(first(row, ['USD change']))
    if ([cad, usd, cadChange, usdChange].every(v => v === undefined)) return []
    return [{ date: date(first(row, ['Date'])), description: str(first(row, ['Description'])), cad, usd, cadChange, usdChange }]
  }).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
  const start = cash.find(row => /^starting (deposit|balance)|^initial (deposit|balance)/i.test(row.description ?? ''))
  account.startingCAD ??= start?.cad ?? start?.cadChange
  account.startingUSD ??= start?.usd ?? start?.usdChange
  account.cashCAD = cash.findLast(row => row.cad !== undefined)?.cad ?? account.cashCAD
  account.cashUSD = cash.findLast(row => row.usd !== undefined)?.usd ?? account.cashUSD
  return { mapping, issues: [], ledger: { trades, marks, cash, account, warnings } }
}
