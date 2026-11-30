import { useId, useState, type ReactNode } from 'react'
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, ChartNoAxesCombined, CircleDollarSign, Globe2, Layers3, Target, TrendingUp, Wallet } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { cash, cadCash, signedCAD, dayDiff, prettyDate, signedCash, type Position } from './domain'
import { dashboard } from './analytics'
import { daysToExpiry } from './positions'

export const tone = (value?: number) => value === undefined || value === 0 ? '' : value > 0 ? 'positive' : 'negative'
export const decimal = (value: number, digits = 1) => value.toLocaleString('en-CA', { maximumFractionDigits: digits })
const splitCash = (split: { CAD?: number; USD?: number }, fx?: number) =>
  'CAD trades ' + cash(split.CAD, 'CAD', 0) + ' · USD trades ' + cadCash(split.USD, 'USD', fx, 0)

export function USDBadge() {
  return <span className="tag usd-badge" title="Traded in USD. Amounts shown in CAD.">USD</span>
}

export function Asset({ ticker }: { ticker: string }) {
  let hash = 0
  for (const char of ticker) hash += char.charCodeAt(0)
  return <span className={'asset asset-' + (hash % 5)} aria-hidden="true">{ticker.split('.')[0].slice(0, 2)}</span>
}

function Metric({ icon, label, value, detail, look = '', valueTone = '', children }:
  { icon: ReactNode; label: string; value: string; detail: string; look?: string; valueTone?: string; children?: ReactNode }) {
  return <section className={'metric ' + look}>
    <div className="metric-label">{icon}<h2>{label}</h2></div>
    <div className={'metric-value mono ' + valueTone}>{value}</div>
    {children}
    <div className="metric-detail">{detail}</div>
  </section>
}

function EquityCurve({ stats, asOf }: { stats: ReturnType<typeof dashboard>; asOf: string }) {
  const [range, setRange] = useState<'1M' | '3M' | 'YTD' | 'ALL'>('ALL')
  const gradient = useId().replace(/:/g, '')
  const end = [asOf, stats.equity.at(-1)?.date ?? ''].sort().at(-1)!
  const window = range === '1M' ? 30 : range === '3M' ? 90 : Infinity
  const yearStart = end.slice(0, 4) + '-01-01'
  const shown = stats.equity.filter(point => range === 'YTD' ? point.date >= yearStart : dayDiff(point.date, end) <= window)
  const first = shown[0]
  const baseline = first ? stats.equity.filter(point => point.date < first.date).at(-1)?.value ?? 0 : 0
  const points = range === 'YTD' ? [
    { date: yearStart, value: 0 },
    ...shown.map(point => ({ ...point, value: point.value - baseline })),
    ...(shown.at(-1)?.date === end || end === yearStart ? [] : [{ date: end, value: (shown.at(-1)?.value ?? baseline) - baseline }]),
  ] : first ? [
    { date: new Date(Date.parse(first.date) - 86_400_000).toISOString().slice(0, 10), value: baseline },
    ...shown,
  ] : []
  const series = points.map(point => ({ ...point, time: Date.parse(point.date) }))
  const dateAt = (epoch: number) => prettyDate(new Date(epoch).toISOString())
  const last = points.at(-1)?.value
  return <section className="panel equity-panel">
    <div className="section-top">
      <div className="section-label"><ChartNoAxesCombined size={18} /><h2>Equity curve</h2></div>
      <div className="segments" aria-label="Equity curve range">
        {(['1M', '3M', 'YTD', 'ALL'] as const).map(option => <button type="button" key={option} aria-pressed={option === range}
          onClick={() => setRange(option)}>{option === 'ALL' ? 'All' : option}</button>)}
      </div>
    </div>
    <div className="equity-head">
      <div className={'chart-total mono ' + tone(last)}>{signedCash(last)}</div>
      <span>Realized P&L · CAD</span>
    </div>
    {points.length > 1 ? <div className="equity-chart">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <AreaChart data={series} margin={{ top: 10, right: 8, bottom: 0, left: 1 }}>
          <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-secondary)" stopOpacity={.26} /><stop offset="100%" stopColor="var(--chart-secondary)" stopOpacity={.015} />
          </linearGradient></defs>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="4 5" />
          <XAxis type="number" dataKey="time" domain={['dataMin', 'dataMax']} tickFormatter={dateAt} tickLine={false} axisLine={false} minTickGap={28} tickMargin={10} tick={{ fill: 'var(--muted)', fontSize: 11 }} />
          <YAxis width={57} tickLine={false} axisLine={false} tickMargin={8} tick={{ fill: 'var(--muted)', fontSize: 11 }}
            tickFormatter={value => Math.abs(value) < 1000 ? cash(value, 'CAD', 0) : (value < 0 ? '−' : '') + 'C$' + decimal(Math.abs(value) / 1000) + 'k'} />
          <ReferenceLine y={0} stroke="var(--chart-reference)" strokeDasharray="4 5" />
          <Tooltip labelFormatter={label => dateAt(Number(label))} formatter={value => [signedCash(Number(value)), 'Realized P&L']}
            contentStyle={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10 }} itemStyle={{ color: 'var(--chart-line)' }} />
          <Area type="linear" dataKey="value" stroke="var(--chart-line)" strokeWidth={2.4} fill={'url(#' + gradient + ')'}
            activeDot={{ r: 5, fill: 'var(--chart-line)', stroke: 'var(--panel)', strokeWidth: 2 }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div> : <p className="chart-empty">No dated realized P&L in this range.</p>}
    {stats.missingEquity > 0 && <p className="chart-note">{stats.missingEquity} closing records need a date, P&L, or FX rate to appear.</p>}
  </section>
}

function Breakdown({ stats }: { stats: ReturnType<typeof dashboard> }) {
  const max = Math.max(1, ...stats.breakdown.map(item => Math.abs(item.value)))
  return <section className="panel breakdown-panel">
    <div className="section-top"><div className="section-label"><Layers3 size={18} /><h2>Strategy breakdown</h2></div><span className="tag">CAD</span></div>
    {stats.breakdown.length ? <div className="strategy-bars">
      {stats.breakdown.map(({ name, value, realized, unrealized }) => <div className="strategy-bar" key={name}
        title={'Realized ' + signedCash(realized) + ' · Open ' + signedCash(unrealized)}>
        <div><span>{name}</span><span className={'mono ' + tone(value)}>{signedCash(value, 'CAD', 0)}</span></div>
        <div className="bar-track"><span style={{ width: (Math.abs(value) / max * 100) + '%',
          background: value < 0 ? 'var(--negative)' : value > 0 ? 'var(--positive)' : 'var(--chart-secondary)' }} /></div>
      </div>)}
    </div> : <p className="chart-empty">Strategy P&L will appear as marks and closes are logged.</p>}
    {stats.missingBreakdown > 0 && <p className="chart-note">{stats.missingBreakdown} strategies need P&L or FX data.</p>}
  </section>
}

export function Overview({ stats, active, asOf, onOpen, onPosition }:
  { stats: ReturnType<typeof dashboard>; active: Position[]; asOf: string; onOpen: () => void; onPosition: (id: string) => void }) {
  const usd = stats.usdExposure
  return <>
    <div className="metrics">
      <Metric icon={<Wallet />} label="Total account value" value={cash(stats.accountValue)} look="metric-feature"
        detail={stats.accountValue === undefined ? 'Needs cash, marks, or FX data' : stats.estimatedAccount ? 'Estimated · CAD equivalent' : 'CAD equivalent'} />
      <Metric icon={<TrendingUp />} label="Realized P&L" value={signedCash(stats.realized)} valueTone={tone(stats.realized)}
        detail={splitCash(stats.nativeRealized, stats.fx)} />
      <Metric icon={<Activity />} label="Open unrealized P&L" value={signedCash(stats.unrealized)} valueTone={tone(stats.unrealized)}
        detail={splitCash(stats.nativeUnrealized, stats.fx)} />
      <Metric icon={<Target />} label="Win rate" value={stats.closed ? decimal(stats.wins / stats.closed * 100) + '%' : '—'}
        detail={stats.closed ? stats.wins + 'W / ' + stats.losses + 'L' + (stats.evens ? ' / ' + stats.evens + ' flat' : '') + ' · ' + stats.closed + ' scored' : 'Awaiting a scored close'} />
      <Metric icon={<CircleDollarSign />} label="Profit factor"
        value={stats.profitFactor === undefined ? '—' : stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2) + '×'}
        detail="Gross wins ÷ gross losses" />
      <Metric icon={<Globe2 />} label="CAD / USD exposure"
        value={usd === undefined ? '—' : Math.round((1 - usd) * 100) + '% / ' + Math.round(usd * 100) + '%'}
        detail={splitCash(stats.exposure, stats.fx)} look="exposure-metric">
        {usd !== undefined && <span className="exposure-track" aria-hidden="true"><span style={{ width: (1 - usd) * 100 + '%' }} /></span>}
      </Metric>
    </div>
    <div className="chart-grid"><EquityCurve stats={stats} asOf={asOf} /><Breakdown stats={stats} /></div>
    <section className="panel snapshot">
      <div className="section-top">
        <div className="section-label"><Layers3 size={18} /><h2>Open positions</h2><span className="tag">{active.length}</span></div>
        <button className="text-button" onClick={onOpen}>View positions <ArrowRight size={14} /></button>
      </div>
      {active.length ? <div className="snapshot-list">
        {active.slice(0, 5).map(position => {
          const dte = daysToExpiry(position, asOf)
          return <button className="snapshot-row" key={position.id} onClick={() => onPosition(position.id)}>
            <Asset ticker={position.ticker} /><span className="snapshot-name"><strong>{position.ticker}</strong><span>{position.strategy}{position.currency === 'USD' && <span className="snapshot-mobile-badge"> <USDBadge /></span>}</span></span>
            <span className="snapshot-currency">{position.currency === 'USD' && <USDBadge />}</span>
            <span className="tag snapshot-dte">{dte === undefined ? 'Shares' : dte + ' DTE'}</span>
            <span className={'snapshot-pnl mono ' + tone(position.unrealized)}>{signedCAD(position.unrealized, position.currency, stats.fx)}
              {position.unrealized ? position.unrealized > 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} /> : null}
            </span>
          </button>
        })}
      </div> : <p className="chart-note">The current ledger has no open positions.</p>}
    </section>
  </>
}
