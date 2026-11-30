import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Activity, ChartNoAxesCombined, ChevronDown, Clock3, Layers3, Search, SlidersHorizontal, X } from 'lucide-react'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { cadCash, dayDiff, greekKeys, prettyDate, signedCAD, terminal, type Leg, type Position, type Trade } from './domain'
import { number } from './parse'
import type { Settings } from './analytics'
import { expirationProfile, positionGreeks, valueAt } from './payoff'
import { daysToExpiry } from './positions'
import { Asset, decimal, tone, USDBadge } from './Overview'

const unique = (items: number[]) => [...new Set(items)].sort((a, b) => a - b)
const prettyTimestamp = (value?: string) => value ? value.replace('T', ' · ').replace(/:00$/, '') + (value.includes('T') ? ' PT' : '') : '—'
const legName = (leg: Leg) => (leg.qty < 0 ? 'Short' : 'Long') + ' ' + Math.abs(leg.qty) + ' ' +
  (leg.kind === 'stock' ? 'shares' : leg.kind === 'call' ? 'Call' : 'Put')

function LegList({ trades, fx }: { fx?: number; trades: Trade[] }) {
  return <div className="trade-details">
    {trades.map((trade, index) => <div className="trade-detail" key={trade.id + '-' + index}>
      <div className="detail-heading">
        <h4>{trade.id}</h4><span className="tag">{trade.statusLabel || trade.status}</span>
      </div>
      <dl className="detail-fields">
        <div><dt>Entry</dt><dd>{prettyTimestamp(trade.opened)}</dd></div>
        <div><dt>Exit</dt><dd>{prettyTimestamp(trade.closed)}</dd></div>
        <div><dt>Entry price</dt><dd>{cadCash(trade.entry, trade.currency, fx)}</dd></div>
        <div><dt>Exit price</dt><dd>{cadCash(trade.exit, trade.currency, fx)}</dd></div>
        <div><dt>Entry / exit fees</dt><dd>{cadCash(trade.fees, trade.currency, fx)} / {cadCash(trade.exitFees, trade.currency, fx)}</dd></div>
      </dl>
      {trade.legs.length > 0 && <div className="legs">
        {trade.legs.map((leg, i) => <div key={i}><strong>{legName(leg)}</strong>
          <span>{leg.strike !== undefined ? cadCash(leg.strike, trade.currency, fx) + ' strike' : 'Shares'}</span>
          <span>{leg.expiry ?? '—'}</span><span>{leg.entry === undefined ? '—' : cadCash(leg.entry, trade.currency, fx) + ' entry'}</span>
        </div>)}
      </div>}
      {!trade.legs.length && trade.rawLegs && <p className="raw-legs">{trade.rawLegs}</p>}
      {(trade.thesis || trade.plan || trade.notes) && <dl className="trade-notes">
        {trade.thesis && <div><dt>Thesis</dt><dd>{trade.thesis}</dd></div>}
        {trade.plan && <div><dt>Exit plan</dt><dd>{trade.plan}</dd></div>}
        {trade.notes && <div><dt>Notes</dt><dd>{trade.notes}</dd></div>}
      </dl>}
    </div>)}
  </div>
}

function RangeBar({ position, low, high, breakevens, fx }: { fx?: number; position: Position; low: number; high: number; breakevens: number[] }) {
  const spot = position.spot
  const positionAt = (price: number) => Math.max(0, Math.min(100, (price - low) / (high - low) * 100)) + '%'
  const strikes = unique(position.legs.flatMap(leg => leg.strike ?? []))
  return <div className="strike-range">
    <div className="strike-label"><strong>Strike range</strong><span>{spot === undefined ? 'Ledger spot unavailable' : 'Ledger spot ' + cadCash(spot, position.currency, fx)}</span></div>
    <div className="strike-bar" aria-hidden="true">
      {strikes.map(strike => <span key={strike} className="strike-tick" style={{ left: positionAt(strike) }} />)}
      {breakevens.map(strike => <span key={strike} className="breakeven-tick" style={{ left: positionAt(strike) }} />)}
      {spot !== undefined && <span className="spot-dot" style={{ left: positionAt(spot) }} />}
    </div>
    <div className="strike-key mono">
      {strikes.map(strike => <span key={strike} className="tag">{cadCash(strike, position.currency, fx)} <span>{position.legs.filter(leg => leg.strike === strike)
        .map(leg => (leg.qty > 0 ? 'L' : 'S') + (leg.kind === 'call' ? 'C' : 'P')).join('/')}</span></span>)}
    </div>
    <div className="range-legend"><span><i />Strike</span><span><i />Breakeven</span><span><i />Ledger spot</span></div>
  </div>
}

function Slider({ label, value, min, max, step, display, onChange }:
  { label: string; value: number; min: number; max: number; step: number; display: string; onChange: (value: number) => void }) {
  const id = useId()
  return <div className="slider">
    <label htmlFor={id}>{label}</label><output htmlFor={id} className="mono">{display}</output>
    <input id={id} type="range" aria-valuetext={display} min={min} max={max} step={step} value={value} onChange={event => onChange(event.target.valueAsNumber)} />
  </div>
}

function PayoffModel({ position, asOf, settings, basis, fx }: { fx?: number; position: Position; asOf: string; settings: Settings; basis: number }) {
  const historical = terminal(position.status)
  const when = historical ? position.opened ?? position.closed ?? asOf : asOf
  const expiries = position.legs.flatMap(leg => leg.expiry ?? []).sort()
  const frontDTE = expiries.length ? Math.max(0, dayDiff(when, expiries[0])) : 0
  const strikes = unique(position.legs.flatMap(leg => leg.strike ?? []))
  const guess = position.spot ?? strikes[Math.floor(strikes.length / 2)] ?? position.legs.find(leg => leg.kind === 'stock')?.entry ??
    Math.max(1, Math.abs(basis / (position.legs[0].qty * position.legs[0].multiplier)))
  const baseIV = position.iv ?? position.legs.find(leg => leg.iv !== undefined)?.iv ?? settings.iv
  const initIV = Math.max(.005, baseIV)
  const [spotInput, setSpot] = useState<number>()
  const [ivInput, setIV] = useState<number>()
  const [dteInput, setDTE] = useState<number>()
  const iv = ivInput ?? initIV
  const dte = dteInput ?? frontDTE
  const spot = spotInput ?? guess
  const options = useMemo(() => ({ iv, rate: settings.rate, dividend: settings.dividend, baseIV: initIV }),
    [iv, settings.rate, settings.dividend, initIV])
  const profile = useMemo(() => expirationProfile(position.legs, basis, options), [position.legs, basis, options])
  const anchors = [guess, ...profile.strikes, ...profile.breakevens.filter(point => point < guess * 4)]
  const low = Math.max(0, Math.floor(Math.min(...anchors) - Math.max(1, guess * .14)))
  const high = Math.max(low + 1, Math.ceil(Math.max(...anchors) + Math.max(1, guess * .14)))
  const elapsed = frontDTE - dte
  const projected = valueAt(position.legs, basis, spot, when, options, elapsed)
  const actualScenario = spotInput !== undefined || dteInput !== undefined || ivInput !== undefined
  const greeks = positionGreeks(position, spot, when, options, elapsed, actualScenario)
  const x = unique([...Array.from({ length: 101 }, (_, i) => low + (high - low) * i / 100),
    ...profile.strikes, ...profile.breakevens.filter(point => point >= low && point <= high), spot].filter(point => point >= low && point <= high))
  const points = x.map(price => ({ price, expiry: profile.at(price), theoretical: valueAt(position.legs, basis, price, when, options, elapsed) }))
  const breakPrices = [...profile.breakevens.map(value => cadCash(value, position.currency, fx)),
    ...profile.flat.map(range => cadCash(range.from, position.currency, fx) + (Number.isFinite(range.to) ? ' to ' + cadCash(range.to, position.currency, fx) : '+'))]
  return <div className="model">
    <div className="section-top"><div className="section-label"><ChartNoAxesCombined size={17} /><h3>Payoff model</h3></div>
      <span className="tag">CAD</span></div>
    <p className="subtext">{profile.mixed ? 'Front expiry · ' + profile.expiry + ' · Later legs retain modeled time value.' :
      profile.expiry ? 'Expiration · ' + profile.expiry : 'Share price P&L'}
      {historical && position.opened && ' · T+0 anchored to entry date'}</p>
    <div className="model-metrics">
      <div><span>{basis < 0 ? 'Net credit' : 'Net debit'}</span><strong>{cadCash(Math.abs(basis), position.currency, fx)}</strong></div>
      <div><span>Max profit{profile.mixed ? ' (est.)' : ''}</span><strong className={tone(profile.maxProfit)}>{cadCash(profile.maxProfit, position.currency, fx)}</strong></div>
      <div><span>Max loss{profile.mixed ? ' (est.)' : ''}</span><strong className={tone(-profile.maxLoss)}>{cadCash(profile.maxLoss, position.currency, fx)}</strong></div>
      <div><span>Breakeven{breakPrices.length > 1 ? 's' : ''}</span><strong>{breakPrices.join(' / ') || 'None'}</strong></div>
    </div>
    {strikes.length > 0 && <RangeBar fx={fx} position={position} low={low} high={high} breakevens={profile.breakevens.filter(value => value >= low && value <= high)} />}
    <div className="payoff-chart">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <LineChart data={points} margin={{ top: 10, right: 14, bottom: 4, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="4 5" />
          <XAxis type="number" dataKey="price" domain={[low, high]} tickCount={5} tickLine={false} axisLine={false}
            tickFormatter={value => cadCash(value, position.currency, fx, 0)} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
          <YAxis width={64} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 11 }}
            tickFormatter={value => cadCash(value, position.currency, fx, 0)} />
          <ReferenceLine y={0} stroke="var(--chart-reference)" strokeDasharray="4 5" />
          {strikes.map(strike => <ReferenceLine key={strike} x={strike} stroke="var(--chart-strike)" strokeDasharray="3 6" />)}
          <ReferenceLine x={spot} stroke="var(--chart-spot)" strokeDasharray="3 4" />
          <Tooltip labelFormatter={label => 'Underlying ' + cadCash(Number(label), position.currency, fx)}
            formatter={(value, name) => [signedCAD(Number(value), position.currency, fx), name]}
            contentStyle={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10 }} />
          <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
          <Line dataKey="expiry" name={profile.mixed ? 'Front expiry' : 'Expiration'} stroke="var(--chart-line)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
          {strikes.length > 0 && <Line dataKey="theoretical" name={elapsed === 0 ? 'T+0 theoretical' : 'Scenario theoretical'} stroke="var(--chart-secondary)"
            strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />}
        </LineChart>
      </ResponsiveContainer>
    </div>
    <div className="scenario">
      <div className="section-top"><div className="section-label"><SlidersHorizontal size={16} /><h3>What-if scenario</h3></div>
        <strong className={'mono ' + tone(projected)}>{signedCAD(projected, position.currency, fx)}</strong></div>
      <div className="sliders">
        <Slider label="Underlying price" value={spot} min={low} max={high} step={.01} display={cadCash(spot, position.currency, fx)} onChange={setSpot} />
        {strikes.length > 0 && <>
          <Slider label="Implied volatility" value={iv * 100} min={.5} max={Math.max(150, Math.ceil(initIV * 100))} step={.5}
            display={decimal(iv * 100) + '%'} onChange={value => setIV(value / 100)} />
          <Slider label="Days to first expiry" value={dte} min={0} max={Math.max(1, frontDTE)} step={1}
            display={dte + ' days'} onChange={setDTE} />
        </>}
      </div>
      <p className="chart-note">{position.spot === undefined ? 'Starting spot estimated from strikes or entry data. ' : ''}
        {strikes.length > 0 && 'European Black–Scholes · ' + decimal(settings.rate * 100, 2) + '% rate · ' + decimal(settings.dividend * 100, 2) + '% dividend yield. '}
        {actualScenario && <button className="text-button" onClick={() => { setSpot(undefined); setIV(undefined); setDTE(undefined) }}>Reset scenario</button>}</p>
    </div>
    <div className="greeks">
      <div className="section-top"><div className="section-label"><Activity size={16} /><h3>Net Greeks</h3></div>
        <span className="tag">{greeks.modeled ? greeks.supplied ? 'Sheet + model' : 'Estimated' : greeks.supplied ? 'Ledger' : 'Share exposure'}</span></div>
      <div className="model-metrics greek-grid">{greekKeys.map(key => <div key={key}>
        <span title={key === 'theta' ? 'Per day' : key === 'vega' || key === 'rho' ? 'Per percentage point' : undefined}>{key}</span>
        <strong>{greeks.values[key] === undefined ? '—' : decimal(greeks.values[key], 4)}</strong>
      </div>)}</div>
    </div>
  </div>
}

function PositionDetails({ position, asOf, settings, fx }: { fx?: number; position: Position; asOf: string; settings: Settings }) {
  const row = position.trades.length === 1 ? position.trades[0] : undefined
  return <div className="position-details">
    {position.legs.length && position.basis !== undefined ?
      <PayoffModel fx={fx} position={position} basis={position.basis} asOf={asOf} settings={settings} /> :
      <div className="model model-empty">
        <p>Payoff modeling needs structured legs and a net entry cost or credit.</p>
        {row && (row.maxProfit !== undefined || row.maxLoss !== undefined || row.breakeven) && <dl className="detail-fields">
          <div><dt>Ledger max profit</dt><dd>{cadCash(row.maxProfit, row.currency, fx)}</dd></div>
          <div><dt>Ledger max loss</dt><dd>{cadCash(row.maxLoss, row.currency, fx)}</dd></div>
          <div><dt>Ledger breakeven</dt><dd>{row.currency === 'CAD' ? row.breakeven || '—' : cadCash(number(row.breakeven), 'USD', fx)}</dd></div>
        </dl>}
        {Object.keys(position.greeks).length > 0 && <dl className="detail-fields">{greekKeys.map(key => <div key={key}>
          <dt>{key}</dt><dd>{position.greeks[key] === undefined ? '—' : decimal(position.greeks[key], 4)}</dd>
        </div>)}</dl>}
      </div>}
    <LegList fx={fx} trades={position.trades} />
  </div>
}

export function Positions({ active, asOf, settings, selected, setSelected, fx }:
  { fx?: number; active: Position[]; asOf: string; settings: Settings; selected?: string; setSelected: (value?: string) => void }) {
  return active.length ? <div className="position-list">
    {active.map(position => {
      const expanded = selected === position.id
      const dte = daysToExpiry(position, asOf)
      return <article className={'panel position-card' + (expanded ? ' is-open' : '')} key={position.id}>
        <button className="position-toggle" onClick={() => setSelected(expanded ? undefined : position.id)} aria-expanded={expanded}>
          <Asset ticker={position.ticker} />
          <span className="position-title"><strong>{position.ticker}</strong><span>{position.strategy}{position.currency === "USD" && <> <USDBadge /></>}</span></span>
          <span className="position-meta"><span className={'tag ' + (dte !== undefined && dte <= 7 ? 'tag-amber' : '')}>
            {dte === undefined ? 'Open' : <><Clock3 size={13} />{dte} DTE</>}</span>
            {position.legs.length > 0 && <span className="leg-count">{position.legs.length} {position.legs.length === 1 ? 'leg' : 'legs'}</span>}
          </span>
          <span className={'position-pnl mono ' + tone(position.unrealized)}>{signedCAD(position.unrealized, position.currency, fx)}</span>
          <ChevronDown size={17} className="expand-chevron" />
        </button>
        {expanded && <PositionDetails fx={fx} position={position} asOf={asOf} settings={settings} />}
      </article>
    })}
  </div> : <div className="panel empty-state"><Layers3 size={28} /><h2>No open positions</h2><p>Open trades will appear here after the next import.</p></div>
}

export function PositionsDialog({ onClose, ...props }: Parameters<typeof Positions>[0] & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return <dialog ref={dialog} className="dialog panel positions-dialog" aria-label="Open positions"
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const bounds = event.currentTarget.getBoundingClientRect()
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
    }}>
    <div className="dialog-head"><h2>Open positions</h2>
      <button type="button" className="icon-button" aria-label="Close positions" onClick={onClose}><X size={19} /></button></div>
    <Positions {...props} />
  </dialog>
}

export function History({ positions, asOf, settings, fx }: { fx?: number; positions: Position[]; asOf: string; settings: Settings }) {
  const [search, setSearch] = useState('')
  const [strategy, setStrategy] = useState('')
  const [outcome, setOutcome] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [expanded, setExpanded] = useState<string>()
  const completed = positions.filter(position => position.status !== 'open')
  const strategies = [...new Set(completed.map(position => position.strategy))].sort()
  const query = search.trim().toLowerCase()
  const outcomeOf = (p: Position) => p.status === 'cancelled' ? 'Cancelled' : p.realized === undefined ? 'Unscored' :
    p.realized > 0 ? 'Win' : p.realized < 0 ? 'Loss' : 'Flat'
  const filtered = completed.filter(position => {
    const day = position.closed?.slice(0, 10)
    const haystack = [position.ticker, position.strategy, ...position.trades.flatMap(trade => [trade.id, trade.notes, trade.thesis])].join(' ').toLowerCase()
    return haystack.includes(query) && (!strategy || strategy === position.strategy) &&
      (!outcome || outcomeOf(position) === outcome) && (!from || (day && day >= from)) && (!to || (day && day <= to))
  }).sort((a, b) => (b.closed ?? b.opened ?? '').localeCompare(a.closed ?? a.opened ?? ''))
  return <section className="panel history-panel">
    <div className="history-filters">
      <label className="search-field"><span>Ticker or keyword</span><span className="search-wrap"><Search size={16} />
        <input type="search" value={search} placeholder="Search trades…" onChange={event => setSearch(event.target.value)} /></span></label>
      <label><span>Strategy</span><select value={strategy} onChange={event => setStrategy(event.target.value)}>
        <option value="">All strategies</option>{strategies.map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label><span>Outcome</span><select value={outcome} onChange={event => setOutcome(event.target.value)}>
        <option value="">All outcomes</option>{['Win', 'Loss', 'Flat', 'Unscored', 'Cancelled'].map(name => <option key={name}>{name}</option>)}
      </select></label>
      <label><span>Closed from</span><input type="date" value={from} onChange={event => setFrom(event.target.value)} /></label>
      <label><span>Closed through</span><input type="date" min={from || undefined} value={to} onChange={event => setTo(event.target.value)} /></label>
    </div>
    <div className="history-info">{filtered.length} of {completed.length} positions
      {(search || strategy || outcome || from || to) && <button className="text-button" onClick={() => {
        setSearch(''); setStrategy(''); setOutcome(''); setFrom(''); setTo('')
      }}>Clear filters</button>}</div>
    {filtered.length ? <div className="history-table" role="table" aria-label="Previous trades">
      <div className="history-row history-head" role="row">{['Ticker', 'Strategy', 'Closed', 'Outcome', 'Realized P&L'].map(label =>
        <span key={label} role="columnheader">{label}</span>)}<span role="columnheader" aria-label="Details" /></div>
      {filtered.map(position => <div className="history-record" key={position.id}>
        <div className="history-row" role="row">
          <span className="history-ticker" role="cell"><Asset ticker={position.ticker} /><strong>{position.ticker}</strong></span>
          <span className="history-strategy" role="cell">{position.strategy}
            <small className="history-mobile-date">{prettyDate(position.closed)} · {outcomeOf(position)}</small>
          </span>
          <span className="history-date" role="cell">{prettyDate(position.closed)}</span>
          <span className="history-outcome" role="cell"><span className={'tag ' + tone(position.realized)}>{outcomeOf(position)}</span></span>
          <span className={'history-pnl mono ' + tone(position.realized)} role="cell">{signedCAD(position.realized, position.currency, fx)}
            {position.currency === "USD" && <small><USDBadge /></small>}</span>
          <span role="cell"><button type="button" className="icon-button history-expand" aria-label={'Details for ' + position.ticker + ' ' + (position.closed ?? '')}
            aria-expanded={expanded === position.id} onClick={() => setExpanded(expanded === position.id ? undefined : position.id)}>
            <ChevronDown size={17} /></button></span>
        </div>
        {expanded === position.id && <div role="row"><div role="cell" aria-colspan={6}><PositionDetails fx={fx} position={position} asOf={asOf} settings={settings} /></div></div>}
      </div>)}
    </div> : <div className="empty-state"><Search size={26} /><h2>{completed.length ? 'No matching trades' : 'No trade history'}</h2>
      <p>{completed.length ? 'Try a different ticker, strategy, outcome, or date range.' : 'Closed trades will appear here after an import.'}</p></div>}
  </section>
}
