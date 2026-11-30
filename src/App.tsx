import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { Activity, AlertCircle, ArrowDownToLine, Check, ChevronDown, CircleHelp, Database, FileSpreadsheet, FolderUp,
  History as HistoryIcon, LayoutDashboard, Layers3, Link2, RefreshCw, Settings2, Upload, X } from 'lucide-react'
import { dashboard, defaultSettings, type Settings } from './analytics'
import { pacificDay, prettyDate, type Ledger } from './domain'
import { aliases, findMapping, parseLedger, readCSV, readWorkbook, type Field, type Mapping, type RawLedger } from './parse'
import { groupTrades } from './positions'
import { getSaved, remoteURL, save, type SavedData, type Source } from './storage'
import { Overview } from './Overview'
import { History, Positions } from './TradeViews'

const nav = [
  { key: 'overview', name: 'Overview', Icon: LayoutDashboard },
  { key: 'positions', name: 'Positions', Icon: Layers3 },
  { key: 'history', name: 'History', Icon: HistoryIcon },
  { key: 'settings', name: 'Settings', Icon: Settings2 },
] as const
type Page = typeof nav[number]['key']

const getPage = (): Page => nav.find(item => '#' + item.key === location.hash)?.key ?? 'overview'
const sample: Source = { kind: 'sample', name: 'Sample ledger' }
const maxFileSize = 20 * 1024 * 1024
type Pending = { raw: RawLedger; source: Source; mapping: Mapping; issues: string[]; settings: Settings }
type Message = { text: string; error?: boolean }
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Try again with a valid trade file.'

const titles: Record<Page, { title: string; description: string }> = {
  overview: { title: 'Portfolio overview', description: 'Paper trade performance, positions, and strategy P&L.' },
  positions: { title: 'Open positions', description: 'Review live ledger marks and model what happens as price, volatility, and time change.' },
  history: { title: 'Trade history', description: 'Review completed trades, individual legs, and GrokBot’s trade notes.' },
  settings: { title: 'Settings', description: 'Manage your spreadsheet, remote sync, and model assumptions.' },
}

function MappingDialog({ pending, busy, onCancel, onApply }: {
  pending: Pending; busy: boolean; onCancel: () => void; onApply: (mapping: Mapping) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mapping, setMapping] = useState(pending.mapping)
  useEffect(() => { dialog.current?.showModal() }, [])
  const keys = Object.keys(aliases) as Field[]
  return <dialog ref={dialog} className="dialog panel" aria-labelledby="mapping-title" onCancel={event => { event.preventDefault(); if (!busy) onCancel() }}>
    <div className="dialog-head">
      <div><h2 id="mapping-title">Column mapping</h2><p>Match the fields below to columns in {pending.source.name}.</p></div>
      <button aria-label="Close column mapping" className="icon-button" onClick={onCancel} disabled={busy}><X size={20} /></button>
    </div>
    {pending.issues.length > 0 && <div className="inline-message error" role="alert"><AlertCircle size={17} /><span>{pending.issues.join(' ')}</span></div>}
    <form className="mapping-form" onSubmit={event => { event.preventDefault(); onApply(mapping) }}>
      <div className="mapping-grid">{keys.map(key => {
        const label = aliases[key][0]
        const required = key === 'ticker' || key === 'status'
        return <label key={key}><span>{label}{required && ' *'}</span>
          <select aria-label={label} required={required} value={mapping[key] ?? ''} onChange={event => setMapping({ ...mapping, [key]: event.target.value })}>
            <option value="">Unmapped</option>{pending.raw.trades.headers.map(header => <option key={header}>{header}</option>)}
          </select></label>
      })}</div>
      <div className="dialog-actions"><button type="button" className="button" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="button primary" disabled={busy}><Check size={16} /> Apply mapping</button></div>
    </form>
  </dialog>
}

function SettingsView({ data, source, ledger, busy, onImport, onRefresh, onSave, onMap, onDemo }: {
  data: SavedData; source: Source; ledger?: Ledger; busy: boolean; onImport: () => void;
  onRefresh: (url: string) => void; onSave: (settings: Settings) => void; onMap: () => void; onDemo: () => void
}) {
  const [remote, setRemote] = useState(data.settings.remote)
  useEffect(() => setRemote(data.settings.remote), [data.settings.remote])
  const account = ledger?.account
  function saveAssumptions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const numberAt = (key: string) => form.get(key) ? Number(form.get(key)) : undefined
    onSave({ ...data.settings, startingCAD: numberAt('cad'), startingUSD: numberAt('usd'), fx: numberAt('fx'),
      rate: (numberAt('rate') ?? 4) / 100, dividend: (numberAt('dividend') ?? 0) / 100, iv: (numberAt('iv') ?? 28) / 100 })
  }
  return <div className="settings-layout">
    <section className="panel settings-card">
      <div className="section-label"><Database size={19} /><h2>Ledger source</h2></div>
      <div className="source-block"><FileSpreadsheet size={22} /><div><strong>{source.name}</strong>
        <p>{source.kind === 'sample' ? 'Bundled demo · Synthetic trades' : (ledger?.trades.length ?? 0) + ' trade rows · Stored on this device'}</p></div></div>
      <div className="settings-actions">
        <button className="button" disabled={busy} onClick={onImport}><Upload size={16} /> Import spreadsheet</button>
        <button className="button" disabled={busy || !data.raw} onClick={onMap}><Settings2 size={16} /> Map columns</button>
        {source.kind !== 'sample' && <button className="button" disabled={busy} onClick={onDemo}>Load sample</button>}
      </div>
      <p className="subtext">Drop a CSV, Excel workbook, or Numbers file anywhere on the dashboard.</p>
    </section>
    <section className="panel settings-card">
      <div className="section-label"><Link2 size={19} /><h2>Remote CSV / GitHub Raw URL</h2></div>
      <p className="subtext">Paste a public raw GitHub URL or a published Google Sheets CSV link.</p>
      <form onSubmit={event => { event.preventDefault(); onRefresh(remote) }}>
        <label className="remote-input"><span>Spreadsheet URL</span><input type="url" inputMode="url" autoCapitalize="off" autoCorrect="off"
          spellCheck={false} value={remote} onChange={event => setRemote(event.target.value)} placeholder="https://raw.githubusercontent.com/…" required /></label>
        <button className="button primary" disabled={busy}><RefreshCw size={16} /> Refresh data</button>
      </form>
      <p className="subtext">The app fetches the URL directly from this browser. A successful refresh replaces the local snapshot.</p>
    </section>
    <section className="panel settings-card assumptions-card">
      <div className="section-label"><Settings2 size={19} /><h2>Account and model assumptions</h2></div>
      <form onSubmit={saveAssumptions}>
        <div className="settings-grid">
          <label><span>Starting cash (CAD)</span><input name="cad" type="number" step="any" min="0" placeholder={account?.startingCAD?.toString() ?? 'From ledger'} defaultValue={data.settings.startingCAD} /></label>
          <label><span>Starting cash (USD)</span><input name="usd" type="number" step="any" min="0" placeholder={account?.startingUSD?.toString() ?? 'From ledger'} defaultValue={data.settings.startingUSD} /></label>
          <label><span>CAD per USD</span><input name="fx" type="number" step="any" min=".00001" placeholder={account?.fx?.toString() ?? 'From ledger'} defaultValue={data.settings.fx} /></label>
          <label><span>Risk-free rate (%)</span><input name="rate" type="number" step="any" min="-25" max="100" defaultValue={data.settings.rate * 100} required /></label>
          <label><span>Dividend yield (%)</span><input name="dividend" type="number" step="any" min="0" max="100" defaultValue={data.settings.dividend * 100} required /></label>
          <label><span>Fallback implied volatility (%)</span><input name="iv" type="number" step="any" min=".5" max="300" defaultValue={data.settings.iv * 100} required /></label>
        </div>
        <p className="subtext">Current cash balances take precedence over starting cash. {account?.fxDate && 'Ledger FX is dated ' + account.fxDate + '.'}</p>
        <button className="button" disabled={busy}><Check size={16} /> Save assumptions</button>
      </form>
    </section>
    {ledger?.warnings.length ? <section className="panel settings-card assumptions-card">
      <div className="section-label"><CircleHelp size={19} /><h2>Import details</h2></div>
      <ul className="warning-list">{ledger.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>
    </section> : null}
  </div>
}

export default function App() {
  const [page, setPage] = useState<Page>(getPage)
  const [data, setData] = useState<SavedData>({ settings: defaultSettings })
  const [sampleRaw, setSampleRaw] = useState<RawLedger>()
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Pending>()
  const [notice, setNotice] = useState<Message>()
  const [selected, setSelected] = useState<string>()
  const [dragging, setDragging] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const inFlight = useRef(false)

  useEffect(() => {
    const listener = () => { setPage(getPage()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', listener)
    return () => window.removeEventListener('hashchange', listener)
  }, [])

  useEffect(() => {
    let live = true
    Promise.allSettled([getSaved(), fetch(import.meta.env.BASE_URL + 'trades.csv').then(async response => {
      if (!response.ok) throw new Error('Could not load the sample.')
      return readCSV(await response.text())
    })]).then(([saved, bundled]) => {
      if (!live) return
      if (saved.status === 'fulfilled' && saved.value) setData(saved.value)
      if (bundled.status === 'fulfilled') setSampleRaw(bundled.value)
      if (saved.status === 'rejected') setNotice({ text: 'Local storage is unavailable in this browser.', error: true })
      else if (bundled.status === 'rejected' && !saved.value?.raw) setNotice({ text: 'The sample failed to load. Import a spreadsheet to continue.', error: true })
      setReady(true)
    })
    return () => { live = false }
  }, [])

  const source = data.source ?? sample
  const raw = data.raw ?? sampleRaw
  const parsed = useMemo(() => raw ? parseLedger(raw, data.mapping) : undefined, [raw, data.mapping])
  const ledger = parsed?.ledger
  const positions = useMemo(() => ledger ? groupTrades(ledger) : [], [ledger])
  const stats = useMemo(() => ledger ? dashboard(ledger, positions, data.settings) : undefined, [ledger, positions, data.settings])
  const asOf = source.kind === 'sample' ? stats?.lastMark?.slice(0, 10) ?? pacificDay() : pacificDay()
  const active = positions.filter(position => position.status === 'open')
  const navTo = (next: Page) => { if (page !== next) location.hash = next; else window.scrollTo(0, 0) }

  async function run(job: () => Promise<void>) {
    if (inFlight.current || !ready) return
    inFlight.current = true
    setBusy(true)
    setNotice(undefined)
    try { await job() } catch (error) { setNotice({ text: errorText(error), error: true }) }
    finally { setBusy(false); inFlight.current = false }
  }

  async function accept(incoming: RawLedger, next: Source, settings: Settings, overrides: Mapping = {}) {
    const result = parseLedger(incoming, overrides)
    if (!result.ledger) {
      setPending({ raw: incoming, source: next, settings, issues: result.issues, mapping: result.mapping })
      return
    }
    const automatic = findMapping(incoming.trades.headers)
    const mapped = Object.fromEntries(Object.entries(overrides).filter(([field, header]) => header !== automatic[field as Field]))
    const newData = { raw: incoming, source: next, settings, mapping: mapped }
    await save(newData)
    setData(newData)
    setSelected(undefined)
    setPending(undefined)
    const count = result.ledger.trades.length
    const warnings = result.ledger.warnings.length
    setNotice({ text: (next.kind === 'remote' ? 'Refreshed' : 'Loaded') + ' ' + count + ' trade ' + (count === 1 ? 'row.' : 'rows.') +
      (warnings ? ' ' + warnings + ' import ' + (warnings === 1 ? 'note in Settings.' : 'notes in Settings.') : '') })
  }

  function importFile(incoming?: File) {
    if (!incoming) return
    void run(async () => {
      if (incoming.size > maxFileSize) throw new Error('Choose a spreadsheet up to 20 MB.')
      if (!/\.(csv|xlsx|numbers)$/i.test(incoming.name)) throw new Error('Choose a CSV, XLSX, or Numbers file.')
      const next = /\.csv$/i.test(incoming.name) ? readCSV(await incoming.text()) : await readWorkbook(await incoming.arrayBuffer())
      await accept(next, { kind: 'file', name: incoming.name, at: new Date().toISOString() }, data.settings,
        data.source?.kind === 'file' && data.source.name === incoming.name ? applicableMapping(next, data.mapping) : {})
    })
  }

  function refresh(input = data.settings.remote) {
    if (!input.trim()) { navTo('settings'); return }
    void run(async () => {
      let url: string
      try { url = remoteURL(input) } catch { throw new Error('Enter a public HTTPS CSV URL.') }
      let response: Response
      try { response = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(25000) }) }
      catch { throw new Error('Could not reach the spreadsheet. Check the URL, connection, and public CORS access.') }
      if (!response.ok) throw new Error('Spreadsheet request failed (HTTP ' + response.status + ').')
      if (Number(response.headers.get('content-length')) > maxFileSize) throw new Error('Choose a spreadsheet up to 20 MB.')
      const blob = await response.blob()
      if (blob.size > maxFileSize) throw new Error('Choose a spreadsheet up to 20 MB.')
      const path = new URL(url).pathname
      const next = /\.(xlsx|numbers)$/i.test(path) ? await readWorkbook(await blob.arrayBuffer()) : readCSV(await blob.text())
      const name = new URL(url).hostname === 'docs.google.com' ? 'Google Sheets CSV' : decodeURIComponent(path.split('/').at(-1) || 'Remote ledger')
      await accept(next, { kind: 'remote', name, at: new Date().toISOString() }, { ...data.settings, remote: url },
        data.source?.kind === 'remote' && data.settings.remote === url ? applicableMapping(next, data.mapping) : {})
    })
  }

  function drop(event: DragEvent) {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (!pending) importFile(event.dataTransfer.files[0])
  }

  return <div className="shell" onDragEnter={event => {
    if (!event.dataTransfer.types.includes('Files') || pending) return
    event.preventDefault(); dragDepth.current++; setDragging(true)
  }} onDragOver={event => {
    if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' }
  }} onDragLeave={() => { if (--dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false) } }} onDrop={drop}>
    <aside className="rail">
      <a className="brand" href="#overview" aria-label="GrokBot overview"><span className="brand-mark"><Activity size={23} strokeWidth={2.5} /></span>
        <span><strong>GrokBot</strong><small>Paper trading</small></span></a>
      <nav aria-label="Main navigation">
        {nav.map(({ key, name, Icon }) => <a key={key} href={'#' + key} aria-current={page === key ? 'page' : undefined}>
          <Icon size={18} strokeWidth={1.85} /><span>{name}</span></a>)}
      </nav>
      <div className="rail-bottom">
        <a className="rail-source" href="#settings"><Database size={16} /><span><strong>{source.name}</strong>
          <small>{source.kind === 'sample' ? 'Demo data' : 'Stored on this device'}</small></span><ChevronDown size={13} /></a>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <a className="brand mobile-brand" href="#overview" aria-label="GrokBot overview"><span className="brand-mark"><Activity size={21} strokeWidth={2.5} /></span><strong>GrokBot</strong></a>
        <div className="top-breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>Paper trading</strong></div>
        <div className="top-actions">
          <button className="button refresh-button" onClick={() => refresh()} disabled={!ready || busy} aria-label="Refresh data" title="Refresh remote data">
            <RefreshCw size={16} className={busy ? 'spin' : ''} /><span>Refresh</span></button>
          <button className="button primary" onClick={() => file.current?.click()} disabled={!ready || busy}><Upload size={16} /><span>Import<span className="desktop-only"> trades</span></span></button>
        </div>
      </header>
      <main className="main">
        <div className="page-heading">
          <div><h1>{titles[page].title}</h1><p>{titles[page].description}</p></div>
          <div className="page-meta">
            <span className={'source-pill ' + (source.kind === 'sample' ? 'is-sample' : '')}><i />{source.kind === 'sample' ? 'Sample data' : source.kind === 'file' ? 'Local ledger' : 'Remote ledger'}</span>
            {stats?.lastMark && <span className="as-of">Marked {prettyDate(stats.lastMark)}</span>}
          </div>
        </div>
        {notice && <div role={notice.error ? 'alert' : 'status'} className={'inline-message ' + (notice.error ? 'error' : '')}>
          {notice.error ? <AlertCircle size={18} /> : <Check size={18} />}<span>{notice.text}</span>
          <button className="icon-button" aria-label="Dismiss message" onClick={() => setNotice(undefined)}><X size={15} /></button>
        </div>}
        {!ready ? <div className="panel empty-state"><Activity size={27} /><h2>Loading ledger…</h2></div> :
          page === 'settings' ? <SettingsView data={data} source={source} ledger={ledger} busy={busy} onImport={() => file.current?.click()}
            onRefresh={refresh} onMap={() => {
              if (data.raw && parsed) setPending({ raw: data.raw, source, settings: data.settings, issues: parsed.issues, mapping: parsed.mapping })
            }} onSave={settings => void run(async () => {
              const next = { ...data, settings }; await save(next); setData(next); setNotice({ text: 'Assumptions saved.' })
            })} onDemo={() => void run(async () => {
              if (!sampleRaw) throw new Error('The bundled sample is unavailable.')
              const next = { settings: data.settings }; await save(next); setData(next); setNotice({ text: 'Sample ledger loaded.' })
            })} /> :
            !stats ? <div className="panel empty-state"><ArrowDownToLine size={27} /><h2>Load a spreadsheet</h2>
              <button className="button primary" onClick={() => file.current?.click()}>Choose file</button></div> :
            page === 'overview' ? <Overview stats={stats} active={active} asOf={asOf} onOpen={() => navTo('positions')}
              onPosition={id => { setSelected(id); navTo('positions') }} /> :
            page === 'positions' ? <Positions active={active} asOf={asOf} settings={data.settings} selected={selected} setSelected={setSelected} /> :
            <History positions={positions} asOf={asOf} settings={data.settings} />}
      </main>
    </div>
    <input type="file" ref={file} hidden accept=".csv,.xlsx,.numbers" aria-label="Import spreadsheet file"
      onChange={event => { importFile(event.target.files?.[0]); event.target.value = '' }} />
    {dragging && <div className="drop-overlay"><FolderUp size={42} /><strong>Drop your spreadsheet</strong><span>CSV, XLSX, or Numbers</span></div>}
    {pending && <MappingDialog pending={pending} busy={busy} onCancel={() => setPending(undefined)}
      onApply={mapping => void run(() => accept(pending.raw, pending.source, pending.settings, mapping))} />}
  </div>
}

function applicableMapping(raw: RawLedger, previous: Mapping = {}) {
  return Object.fromEntries(Object.entries(previous).filter(([, header]) => !header || raw.trades.headers.includes(header)))
}
