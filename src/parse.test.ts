import { describe, expect, it } from 'vitest'
import Papa from 'papaparse'
import * as XLSX from 'xlsx'
import { date, number, parseLedger, readCSV, readWorkbook } from './parse'
import { groupTrades } from './positions'
import { dashboard, defaultSettings } from './analytics'
import { remoteURL } from './storage'

const headers = ['Trade ID', 'Date opened (PT)', 'Ticker', 'Exchange', 'Currency', 'Strategy', 'Legs',
  'Qty / contracts', 'Multiplier', 'Entry type', 'Entry price', 'Fees', 'Cost basis / net credit', 'Max loss',
  'Max profit', 'Breakeven', 'PoP at entry', 'Thesis', 'Planned exit / stop / target', 'Status', 'Close date',
  'Exit price', 'Exit fees', 'Realized P&L', 'Notes']

describe('ledger ingestion', () => {
  it('recognizes every documented Numbers trade column, preserves notes, and ignores a seed placeholder', () => {
    const rows = [headers, ['No trades yet.'], ['T1', '11/30/2026 10:17 AM PT', 'ry.to', 'TSX', 'CAD', 'Covered Call',
      'Long 100 shares; Short 1 185 Call 2026-12-18 @ 1.64', 1, 100, 'Debit', null, 1.5, 'C$17,700.00', 17700,
      800, '177.00', '67%', 'Test, then adjust.\nNew line.', 'Review at 12 PT', 'OPEN', null, null, null, null, 'Saved, unmodified']]
    const { ledger, issues, mapping } = parseLedger(readCSV('\uFEFF' + Papa.unparse(rows)))
    expect(issues).toEqual([])
    expect(Object.values(mapping).filter(Boolean)).toEqual(headers)
    expect(ledger?.trades).toHaveLength(1)
    const trade = ledger!.trades[0]
    expect(trade).toMatchObject({ ticker: 'RY.TO', currency: 'CAD', opened: '2026-11-30T10:17:00',
      basis: 17700, status: 'open', pop: .67, thesis: 'Test, then adjust.\nNew line.', notes: 'Saved, unmodified' })
    expect(trade.legs).toMatchObject([{ kind: 'stock', qty: 100, multiplier: 1 },
      { kind: 'call', qty: -1, strike: 185, expiry: '2026-12-18', entry: 1.64, multiplier: 100 }])
  })

  it('handles renamed trade columns through the exact user mapping', () => {
    const raw = readCSV('Contract,Stage,P/L\nSPY,Completed,($400.50)')
    expect(parseLedger(raw).issues).toHaveLength(2)
    const result = parseLedger(raw, { ticker: 'Contract', status: 'Stage', realized: 'P/L' })
    expect(result.issues).toEqual([])
    expect(result.ledger?.trades[0]).toMatchObject({ status: 'closed', ticker: 'SPY', realized: -400.5 })
  })

  it('maps terminal and non-performance statuses without inferring false realized returns', () => {
    const rows = ['Open', 'Expired worthless', 'Assigned', 'Exercised', 'Cancelled', 'Paused']
    const ledger = parseLedger(readCSV('Ticker,Status,Currency,Realized P&L\n' +
      rows.map(status => 'SPY,' + status + ',USD,2').join('\n'))).ledger!
    expect(ledger.trades.map(trade => trade.status)).toEqual(['open', 'expired', 'assigned', 'exercised', 'cancelled', 'unknown'])
    const stats = dashboard(ledger, groupTrades(ledger), { ...defaultSettings, fx: 1.5 })
    expect(stats.nativeRealized.USD).toBe(6)
    expect(stats.closed).toBe(3)
    expect(ledger.warnings).toContain('SPY-6 has an unrecognized trade status (Paused).')
  })

  it('preserves supplied realized P&L and calculates a missing credit close net of fees', () => {
    const ledger = parseLedger(readCSV('Ticker,Status,Entry type,Entry price,Qty / contracts,Multiplier,Fees,Exit price,Exit fees,Realized P&L\n' +
      'SPY,Closed,Credit,2.50,2,100,5,1.00,4,\nQQQ,Closed,Credit,2,1,100,2,1,4,0')).ledger!
    expect(ledger.trades.map(trade => [trade.basis, trade.realized])).toEqual([[-495, 291], [-198, 0]])
  })

  it('reads OCC symbols and JSON legs, preserving ratios, expiry, IV, and signed quantity', () => {
    const csv = Papa.unparse([
      ['Ticker', 'Status', 'Legs'], ['AAPL', 'Open', '-1 AAPL 261218C00275000 @ 2.5; Long 1 Call 220 2027-03-19 @ 20'],
      ['SHOP.TO', 'Open', JSON.stringify([{ type: 'put', quantity: -2, strike: 200, expiry: '2027-01-15', IV: '36%', delta: -.41, multiplier: 100, premium: 4 }])],
    ])
    const ledger = parseLedger(readCSV(csv)).ledger!
    expect(ledger.warnings).toEqual([])
    expect(ledger.trades[0].legs).toMatchObject([
      { kind: 'call', qty: -1, strike: 275, expiry: '2026-12-18', entry: 2.5 },
      { kind: 'call', qty: 1, strike: 220, expiry: '2027-03-19', entry: 20 },
    ])
    expect(ledger.trades[1].legs[0]).toMatchObject({ qty: -2, strike: 200, iv: .36, greeks: { delta: -.41 } })
    expect(ledger.trades[1].basis).toBe(-800)
  })

  it('keeps an incompletely parsed leg list in the journal and does not model a partial trade', () => {
    const csv = Papa.unparse([['Ticker', 'Status', 'Legs'], ['SPY', 'Open', 'Long 1 550 Call 2027-01-15; protective wing missing']])
    const ledger = parseLedger(readCSV(csv)).ledger!
    expect(ledger.trades[0].legs).toEqual([])
    expect(ledger.trades[0].rawLegs).toContain('protective wing')
    expect(ledger.warnings).toHaveLength(1)
  })

  it('reads a multi-tab XLSX, cash history and summary FX, then joins the latest eligible mark', async () => {
    const book = XLSX.utils.book_new()
    const append = (name: string, rows: unknown[][]) => XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows, { cellDates: true }), name)
    append('Summary', [[], [null, 'Starting balance (CAD)', 10000], [null, 'Starting balance (USD)', 0],
      [null, 'Total equity (CAD)', 10020, '1 USD = 1.4247 CAD · as of 2026-11-27.']])
    append('Trades', [headers, ['T1', new Date('2026-11-30T10:17:00Z'), 'SPY', 'NYSE', 'USD', 'Iron Condor',
      '', 1, 100, 'Credit', 2, 1, -199, 301, 199, '', .67, '', '', 'Open']])
    append('Daily Log', [['Date', 'Trade ID', 'Ticker', 'Underlying price', 'Position mark (mid)', 'Market value', 'Unrealized P&L $', 'Unrealized P&L %', 'Days to expiry', 'Note'],
      ['2026-12-02', 'T1', 'SPY', 602, 1.18, null, null, null, 16],
      ['2026-12-01', 'T1', 'SPY', 598, 1.6, -160, 39, null, 17]])
    append('Cash Ledger', [['Entry ID', 'Date', 'Description', 'CAD change', 'USD change', 'CAD balance', 'USD balance'],
      [1, '2026-11-30', 'Starting deposit', 10000, 0, 10000, 0],
      [2, '2026-12-01', 'Conversion and position cash flow', -1000, 1000, 9000, 1000]])
    const raw = await readWorkbook(XLSX.write(book, { type: 'array', bookType: 'xlsx' }))
    const { ledger, issues } = parseLedger(raw)
    expect(issues).toEqual([])
    expect(ledger?.account).toMatchObject({ startingCAD: 10000, startingUSD: 0, cashCAD: 9000, cashUSD: 1000, fx: 1.4247, fxDate: '2026-11-27' })
    expect(ledger?.trades[0].opened).toBe('2026-11-30T10:17:00')
    const positions = groupTrades(ledger!)
    expect(positions[0]).toMatchObject({ value: -118, unrealized: 81, dte: 16, spot: 602, markDate: '2026-12-02' })
    expect(dashboard(ledger!, positions, defaultSettings).accountValue).toBeCloseTo(9000 + (1000 - 118) * 1.4247)
  })

  it('handles zero, accounting amounts, ambiguous dates and malformed web content', () => {
    expect(number('0')).toBe(0)
    expect(number('(US$1,234.56)')).toBe(-1234.56)
    expect(number('unlimited')).toBeUndefined()
    expect(date('2026-02-30')).toBeUndefined()
    expect(date('2025-11-30T02:10:00Z')).toBe('2025-11-29T18:10:00')
    expect(date('Nov 30, 2026, 12:00 AM')).toBe('2026-11-30T00:00:00')
    expect(() => readCSV('<html>Private</html>')).toThrow(/trade CSV/)
    expect(() => readCSV('Ticker,Status\n"SPY,Unknown')).toThrow(/quoted/)
  })
})

describe('remote spreadsheet links', () => {
  it('normalizes GitHub file links and published Sheets CSV URLs', () => {
    expect(remoteURL('https://github.com/a/b/blob/main/trades.csv#L1')).toBe('https://raw.githubusercontent.com/a/b/main/trades.csv')
    expect(remoteURL('https://docs.google.com/spreadsheets/d/e/abc/pub?gid=26')).toBe('https://docs.google.com/spreadsheets/d/e/abc/pub?gid=26&output=csv')
    expect(() => remoteURL('https://a:b@example.com/trades.csv')).toThrow(/public HTTPS/)
    expect(() => remoteURL('http://example.com/trades.csv')).toThrow(/public HTTPS/)
  })
})
