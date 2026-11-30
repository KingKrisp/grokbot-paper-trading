import { terminal, type Currency, type Ledger, type Position } from './domain'
import { tradeMark } from './positions'

export interface Settings {
  theme?: 'light' | 'dark'
  remote: string
  startingCAD?: number
  startingUSD?: number
  fx?: number
  rate: number
  dividend: number
  iv: number
}
export const defaultSettings: Settings = { remote: '', rate: .04, dividend: 0, iv: .28 }
const currencies: Currency[] = ['CAD', 'USD']
type Split = Record<Currency, number | undefined>
export const directional = (name: string) => /^(Long|Short) (Call|Put)$/.test(name) ? 'Directional Calls/Puts' :
  name === 'Equity' || name === 'ETF' ? 'Equities' : name

export function dashboard(ledger: Ledger, positions: Position[], settings: Settings) {
  const { account, marks, trades } = ledger
  const fx = settings.fx ?? account.fx
  const convert = (value: number | undefined, currency: Currency) =>
    value === undefined ? undefined : currency === 'CAD' || value === 0 ? value : fx && fx > 0 ? value * fx : undefined
  const sum = <T>(rows: T[], get: (row: T) => number | undefined) => {
    let total = 0
    for (const row of rows) {
      const amount = get(row)
      if (amount === undefined) return undefined
      total += amount
    }
    return total
  }
  const split = <T extends { currency: Currency }>(rows: T[], get: (row: T) => number | undefined): Split =>
    { return { CAD: sum(rows.filter(row => row.currency === 'CAD'), get), USD: sum(rows.filter(row => row.currency === 'USD'), get) } }
  const total = (split: Split) => sum(currencies, currency => convert(split[currency], currency))
  const settled = trades.filter(trade => terminal(trade.status))
  const open = trades.filter(trade => trade.status === 'open')
  const nativeRealized = split(settled, trade => trade.realized)
  const nativeUnrealized = split(open, trade => tradeMark(trade, marks).unrealized)
  const market = split(open, trade => tradeMark(trade, marks).value)
  const exposure = split(open, trade => {
    const { value } = tradeMark(trade, marks)
    return value === undefined ? undefined : Math.abs(value)
  })
  const start = {
    CAD: settings.startingCAD ?? account.startingCAD,
    USD: settings.startingUSD ?? account.startingUSD,
  }
  const currencyUsed = (currency: Currency) => trades.some(trade => trade.currency === currency)
  const balance = (currency: Currency, current: number | undefined) => {
    if (current !== undefined && market[currency] !== undefined) return { value: current + market[currency], estimated: false }
    if (current !== undefined || nativeRealized[currency] === undefined || nativeUnrealized[currency] === undefined)
      return { value: undefined, estimated: false }
    const hasAccountData = start.CAD !== undefined || start.USD !== undefined || account.cashCAD !== undefined || account.cashUSD !== undefined
    const beginning = start[currency] ?? (!currencyUsed(currency) && hasAccountData ? 0 : undefined)
    return beginning === undefined ? { value: undefined, estimated: false } : {
      value: beginning + nativeRealized[currency] + nativeUnrealized[currency], estimated: currencyUsed(currency),
    }
  }
  const balances = { CAD: balance('CAD', account.cashCAD), USD: balance('USD', account.cashUSD) }
  const accountValue = total({ CAD: balances.CAD.value, USD: balances.USD.value })
  const completed = positions.filter(position => terminal(position.status) && position.realized !== undefined)
  const wins = completed.filter(position => position.realized! > 0).length
  const losses = completed.filter(position => position.realized! < 0).length
  const evens = completed.length - wins - losses
  const grossWin = sum(completed.filter(position => position.realized! > 0), position => convert(position.realized, position.currency))
  const grossLoss = sum(completed.filter(position => position.realized! < 0), position => convert(-position.realized!, position.currency))
  const profitFactor = grossWin === undefined || grossLoss === undefined ? undefined :
    grossLoss ? grossWin / grossLoss : grossWin ? Infinity : undefined
  const chronological = settled.filter(trade => trade.closed && trade.realized !== undefined &&
    convert(trade.realized, trade.currency) !== undefined)
  const byDay = new Map<string, number>()
  for (const trade of chronological) {
    const day = trade.closed!.slice(0, 10)
    byDay.set(day, (byDay.get(day) ?? 0) + convert(trade.realized, trade.currency)!)
  }
  let running = 0
  const equity = [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, change]) => ({ date, value: running += change }))
  const consumed = new Set(positions.map(position => directional(position.strategy)))
  const breakdown = [...consumed].flatMap(name => {
    const bucket = positions.filter(position => directional(position.strategy) === name)
    const closed = bucket.filter(position => position.realized !== undefined || position.trades.some(trade => terminal(trade.status)))
    const active = bucket.filter(position => position.status === 'open')
    const realized = sum(closed, position => convert(position.realized, position.currency))
    const unrealized = sum(active, position => convert(position.unrealized, position.currency))
    return realized === undefined || unrealized === undefined ? [] : [{ name, realized, unrealized, value: realized + unrealized }]
  }).sort((a, b) => b.value - a.value)
  const expTotal = total(exposure)
  return {
    fx, accountValue, estimatedAccount: balances.CAD.estimated || balances.USD.estimated,
    nativeRealized, nativeUnrealized, realized: total(nativeRealized), unrealized: total(nativeUnrealized),
    wins, losses, evens, closed: completed.length, missingClosed: positions.filter(position => terminal(position.status)).length - completed.length,
    profitFactor, exposure, usdExposure: expTotal && expTotal > 0 ? convert(exposure.USD, 'USD')! / expTotal : undefined,
    equity, missingEquity: settled.length - chronological.length, breakdown,
    missingBreakdown: consumed.size - breakdown.length,
    lastMark: [...marks.flatMap(mark => mark.date), ...trades.flatMap(trade => trade.markDate ?? [])].sort().at(-1),
  }
}
