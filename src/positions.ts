import { dayDiff, greekKeys, terminal, type Ledger, type Leg, type Mark, type Position, type Trade } from './domain'

const units = (leg: Leg) => leg.qty * leg.multiplier
const sameSize = (a: Leg, b: Leg) => Math.abs(units(a)) === Math.abs(units(b))
const opposite = (a: Leg, b: Leg) => Math.sign(a.qty) !== Math.sign(b.qty)
const isLong = (leg: Leg) => leg.qty > 0
const namedPatterns: [RegExp, string][] = [
  [/poor man|\bpmcc\b/i, 'PMCC'], [/iron\s*condor/i, 'Iron Condor'],
  [/butterfly|\bflies\b/i, 'Butterfly'], [/covered\s*call/i, 'Covered Call'],
  [/straddle/i, 'Straddle'], [/strangle/i, 'Strangle'], [/vertical|bull call|bear call|bull put|bear put|(?:debit|credit) spread/i, 'Vertical Spread'],
  [/long\s*call/i, 'Long Call'], [/short\s*call/i, 'Short Call'],
  [/long\s*put/i, 'Long Put'], [/short\s*put/i, 'Short Put'],
  [/\betfs?\b/i, 'ETF'], [/equit|\bshares?\b|\bstock\b/i, 'Equity'],
]

export function recognize(legs: Leg[], name = ''): string {
  const structures = new Map<string, Leg>()
  for (const leg of legs) {
    const key = [leg.kind, leg.strike, leg.expiry, Math.sign(leg.qty)].join('|')
    const existing = structures.get(key)
    structures.set(key, { ...leg, qty: units(leg) + (existing?.qty ?? 0), multiplier: 1 })
  }
  legs = [...structures.values()]
  const [a, b, c, d] = legs.toSorted((left, right) => (left.strike ?? 0) - (right.strike ?? 0) ||
    Number(right.kind === 'put') - Number(left.kind === 'put'))
  const sameExpiry = legs.every(leg => leg.expiry === a?.expiry)
  if (legs.length === 1) {
    if (a.kind === 'stock') return /\betfs?\b/i.test(name) ? 'ETF' : 'Equity'
    return (isLong(a) ? 'Long ' : 'Short ') + (a.kind === 'call' ? 'Call' : 'Put')
  }
  if (legs.length === 2 && sameSize(a, b)) {
    if (a.kind === 'stock' && isLong(a) && b.kind === 'call' && !isLong(b)) return 'Covered Call'
    if (a.kind === 'call' && b.kind === 'call' && isLong(a) && !isLong(b) && a.strike! < b.strike! && a.expiry! > b.expiry!) return 'PMCC'
    if (sameExpiry && a.kind !== 'stock' && b.kind !== 'stock') {
      if (a.kind === b.kind && opposite(a, b) && a.strike !== b.strike) return 'Vertical Spread'
      if (a.kind !== b.kind && !opposite(a, b)) {
        if (a.strike === b.strike) return 'Straddle'
        if (a.kind === 'put') return 'Strangle'
      }
    }
  }
  if (sameExpiry && legs.length === 3 && a.kind !== 'stock' && legs.every(leg => leg.kind === a.kind) &&
      a.strike! < b.strike! && b.strike! < c.strike! && sameSize(a, c) &&
      units(a) === units(c) && units(b) === -2 * units(a)) return 'Butterfly'
  if (sameExpiry && legs.length === 4 && legs.every(leg => sameSize(a, leg)) &&
      a.strike! < b.strike! && b.strike! <= c.strike! && c.strike! < d.strike! &&
      a.kind === 'put' && b.kind === 'put' && c.kind === 'call' && d.kind === 'call' &&
      opposite(a, b) && !opposite(b, c) && opposite(c, d)) {
    return b.strike === c.strike ? 'Butterfly' : 'Iron Condor'
  }
  return namedPatterns.find(([pattern]) => pattern.test(name))?.[1] ?? (legs.length > 1 ? 'Custom Strategy' : name || 'Unclassified')
}

function fullSum<T>(rows: T[], get: (row: T) => number | undefined) {
  if (!rows.length) return undefined
  let total = 0
  for (const row of rows) {
    const value = get(row)
    if (value === undefined) return undefined
    total += value
  }
  return total
}

function latestMark(trade: Trade, marks: Mark[]) {
  return marks.filter(mark => mark.id.toLowerCase() === trade.id.toLowerCase() &&
    (!mark.ticker || mark.ticker === trade.ticker) &&
    (!trade.opened || mark.date.slice(0, 10) >= trade.opened.slice(0, 10)) &&
    (!trade.closed || mark.date.slice(0, 10) <= trade.closed.slice(0, 10)))
    .sort((a, b) => a.date.localeCompare(b.date)).at(-1)
}

export function tradeMark(trade: Trade, marks: Mark[]) {
  const latest = latestMark(trade, marks)
  const daily = latest && (!trade.markDate || latest.date >= trade.markDate) ? latest : undefined
  const scale = trade.legs.length === 1 ? Math.abs(units(trade.legs[0])) : undefined
  const marked = daily?.mark !== undefined && scale !== undefined && trade.basis !== undefined
    ? Math.abs(daily.mark) * scale * (trade.basis < 0 ? -1 : 1) : undefined
  const value = daily?.value ?? marked ?? trade.value
  return {
    date: daily?.date ?? trade.markDate, spot: daily?.spot ?? trade.spot,
    dte: daily?.dte ?? trade.dte, mark: daily?.mark ?? trade.mark, value,
    unrealized: daily?.unrealized ?? (daily && value !== undefined && trade.basis !== undefined
      ? value - trade.basis : trade.unrealized),
  }
}

function mergeLegs(legs: Leg[]) {
  const combined = new Map<string, Leg>()
  for (const leg of legs) {
    const key = [leg.kind, leg.strike, leg.expiry, leg.multiplier, Math.sign(leg.qty), leg.entry, leg.iv,
      ...greekKeys.map(greek => leg.greeks[greek])].join('|')
    const other = combined.get(key)
    combined.set(key, other ? { ...other, qty: other.qty + leg.qty } : { ...leg })
  }
  return [...combined.values()]
}

export function groupTrades(ledger: Ledger): Position[] {
  const groups = new Map<string, Trade[]>()
  const repeated = new Map<string, number>()
  const byId = (trade: Trade) => [trade.ticker, trade.currency, trade.id].join('|')
  for (const trade of ledger.trades) {
    if (trade.structuredRow && trade.legs.length === 1 && !trade.group) {
      const key = byId(trade)
      repeated.set(key, (repeated.get(key) ?? 0) + 1)
    }
  }
  for (const [index, trade] of ledger.trades.entries()) {
    const prefix = trade.ticker + '|' + trade.currency + '|'
    const key = trade.group ? prefix + 'group=' + trade.group : trade.structuredRow && (repeated.get(byId(trade)) ?? 0) > 1
      ? prefix + 'trade=' + trade.id : trade.structuredRow && trade.legs.length === 1 && trade.opened?.includes('T')
      ? prefix + 'time=' + trade.opened : prefix + 'row=' + index + '|' + trade.id
    groups.set(key, [...(groups.get(key) ?? []), trade])
  }
  return [...groups.entries()].flatMap(([id, grouped]) => {
    const [first] = grouped
    const valid = grouped.filter(trade => trade.status !== 'cancelled')
    const trades = valid.length ? valid : grouped
    const open = trades.filter(trade => trade.status === 'open')
    const settled = trades.filter(trade => terminal(trade.status))
    const allClosed = settled.length === trades.length
    const marks = trades.map(trade => tradeMark(trade, ledger.marks))
    const byDate = [...marks].sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
    const mostRecent = byDate.findLast(mark => mark.spot !== undefined)
    const days = byDate.findLast(mark => mark.dte !== undefined)
    const allLegs = trades.every(trade => trade.legs.length) ? mergeLegs(trades.flatMap(trade => trade.legs)) : []
    const modelRows = open.length ? open : trades
    const legs = modelRows.every(trade => trade.legs.length) ? mergeLegs(modelRows.flatMap(trade => trade.legs)) : []
    return [{
      id, ticker: first.ticker, currency: first.currency,
      strategy: recognize(allLegs, trades.find(trade => trade.strategy)?.strategy),
      status: open.length ? 'open' : allClosed ? (trades.every(trade => trade.status === first.status) ? first.status : 'closed') : first.status,
      opened: trades.flatMap(trade => trade.opened ?? []).sort()[0],
      closed: allClosed ? trades.flatMap(trade => trade.closed ?? []).sort().at(-1) : undefined,
      basis: fullSum(modelRows, trade => trade.basis), realized: fullSum(settled, trade => trade.realized),
      unrealized: fullSum(open, trade => tradeMark(trade, ledger.marks).unrealized),
      value: fullSum(open, trade => tradeMark(trade, ledger.marks).value),
      spot: mostRecent?.spot, markDate: mostRecent?.date ?? byDate.at(-1)?.date,
      dte: days?.dte === undefined ? undefined : days.dte + (days.date && mostRecent?.date ? dayDiff(mostRecent.date, days.date) : 0),
      iv: modelRows.find(trade => trade.iv !== undefined)?.iv,
      greeks: Object.fromEntries(greekKeys.flatMap(key => {
        const value = fullSum(modelRows, trade => trade.greeks[key])
        return value === undefined ? [] : [[key, value]]
      })), legs, trades: grouped,
    }]
  })
}

export function daysToExpiry(position: Position, asOf: string) {
  const firstExpiry = position.legs.flatMap(leg => leg.expiry ?? []).sort()[0]
  if (firstExpiry) return Math.max(0, dayDiff(asOf, firstExpiry))
  const value = position.dte
  return value === undefined ? undefined : Math.max(0, value - (position.markDate ? dayDiff(position.markDate, asOf) : 0))
}
