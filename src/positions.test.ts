import { describe, expect, it } from 'vitest'
import { daysToExpiry, groupTrades, recognize } from './positions'
import { parseLedger, readCSV } from './parse'
import { type Kind, type Leg } from './domain'

const front = '2027-01-15'
const back = '2027-06-18'
const make = (kind: Kind, strike: number | undefined, qty: number, expiry = front): Leg => ({
  kind, strike, qty, expiry: kind === 'stock' ? undefined : expiry, multiplier: kind === 'stock' ? 1 : 100, greeks: {}, source: '',
})
const headers = 'Trade ID,Trade group ID,Date opened (PT),Ticker,Status,Option type,Side,Qty / contracts,Strike,Expiry,Entry price,Realized P&L'
describe('strategy identification', () => {
  it('classifies verticals, straddles, strangles, calls, puts, covered calls, and shares', () => {
    expect(recognize([make('call', 110, 1)])).toBe('Long Call')
    expect(recognize([make('put', 110, -1)])).toBe('Short Put')
    expect(recognize([make('stock', undefined, 50)], 'ETF')).toBe('ETF')
    expect(recognize([make('stock', undefined, 100), make('call', 110, -1)])).toBe('Covered Call')
    expect(recognize([make('call', 110, -1), make('call', 100, 1)])).toBe('Vertical Spread')
    expect(recognize([make('put', 100, 1), make('call', 100, 1)])).toBe('Straddle')
    expect(recognize([make('put', 90, -1), make('call', 110, -1)])).toBe('Strangle')
  })

  it('recognizes the PMCC tenor, ratio, polarity and strike order', () => {
    expect(recognize([make('call', 115, -2), make('call', 85, 2, back)])).toBe('PMCC')
    expect(recognize([make('call', 115, -2, back), make('call', 85, 2)])).toBe('Custom Strategy')
    expect(recognize([make('call', 115, -1), make('call', 85, 2, back)])).toBe('Custom Strategy')
  })

  it('recognizes an unordered condor and keeps the iron butterfly center coincident', () => {
    expect(recognize([make('call', 110, -1), make('put', 90, -1), make('call', 120, 1), make('put', 80, 1)])).toBe('Iron Condor')
    expect(recognize([make('call', 100, -1), make('put', 100, -1), make('call', 120, 1), make('put', 80, 1)])).toBe('Butterfly')
    expect(recognize([make('put', 110, 1), make('put', 100, -2), make('put', 90, 1)])).toBe('Butterfly')
    expect(recognize([make('call', 90, 1), make('call', 100, -1), make('call', 100, -1), make('call', 120, 1)])).toBe('Butterfly')
    expect(recognize([make('call', 90, 1), make('call', 100, -1), make('call', 110, 1)])).toBe('Custom Strategy')
  })

  it('scopes group and timestamp matches to ticker and uses only active legs for a partially closed strategy', () => {
    const input = [
      headers,
      '1,G1,2026-11-30T10:00,SPY,Open,call,long,1,85,2027-06-18,18,',
      '2,G1,2026-11-30T11:00,SPY,Closed,call,short,1,115,2027-01-15,2,110',
      '3,G1,2026-11-30T10:00,QQQ,Open,call,long,1,250,2027-06-18,9,',
      '4,,2026-11-30T10:00,SHOP.TO,Open,put,long,1,80,2027-01-15,1,',
      '5,,2026-11-30T10:00,SHOP.TO,Open,put,short,1,90,2027-01-15,2,',
      '6,,2026-11-30T10:00,SHOP.TO,Open,call,short,1,110,2027-01-15,2,',
      '7,,2026-11-30T10:00,SHOP.TO,Open,call,long,1,120,2027-01-15,1,',
      '8,,2026-11-30,SHOP.TO,Open,call,long,1,100,2027-01-15,3,',
      '9,,2026-11-30,SHOP.TO,Open,call,long,1,120,2027-01-15,2,',
    ].join('\n')
    const grouped = groupTrades(parseLedger(readCSV(input)).ledger!)
    expect(grouped.map(position => position.strategy)).toEqual(['PMCC', 'Long Call', 'Iron Condor', 'Long Call', 'Long Call'])
    expect(grouped[0]).toMatchObject({ realized: 110, basis: 1800, legs: [{ strike: 85 }] })
    expect(grouped[2]).toMatchObject({ currency: 'CAD', basis: -200 })
    expect(daysToExpiry(grouped[2], '2026-11-30')).toBe(46)
  })

  it('uses repeats of a structured trade ID across entry timestamps', () => {
    const input = headers + '\nT1,,2026-11-30T10:00,SPY,Open,call,long,1,85,2027-06-18,18,\n' +
      'T1,,2026-11-30T11:00,SPY,Open,call,short,1,115,2027-01-15,2,'
    expect(groupTrades(parseLedger(readCSV(input)).ledger!)).toMatchObject([{ strategy: 'PMCC', basis: 1600 }])
  })
})
