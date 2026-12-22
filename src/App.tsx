import { Canvas } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { KIND_LABEL, makeCabinet, PRESETS } from './catalog.ts'
import { Num, Pick, Price } from './fields.tsx'
import { describe, describeOpening, Inspector, LIMITS, OpeningForm, RoomForm, WALLS } from './Inspector.tsx'
import { assemblySteps, budget, buildParts, cutList, euros, findSlot, findWarnings, hardwareList, openingCodes, toCsv, type Cabinet, type Kind, type Wall } from './model.ts'
import { Plan } from './Plan.tsx'
import { download, fileName, saveFile, UNNAMED } from './project.ts'
import { Projects } from './Projects.tsx'
import { ExportDialog, Report, type Include } from './Report.tsx'
import { CabinetScene, KitchenScene, Lights } from './scenes.tsx'
import { codes, useStore, type View } from './store.ts'

const VIEWS: [View, string][] = [['kitchen', 'Cocina 3D'], ['walk', 'Recorrido'], ['plan', 'Planta 2D'], ['parts', 'Despiece']]
const WALL_NAME = { back: 'Fondo', left: 'Izquierda', right: 'Derecha', front: 'Entrada' }
type Tab = 'config' | 'pieces' | 'assembly'

export function App() {
  const s = useStore()
  const { cabinets, room, top, selected, view } = s
  const cab = cabinets.find((c) => c.id === selected) ?? null
  const opening = room.openings.find((o) => o.id === selected) ?? null
  const code = useMemo(() => new Map([...codes(cabinets), ...openingCodes(room.openings)]), [cabinets, room.openings])
  const warnings = useMemo(() => findWarnings(cabinets, room), [cabinets, room])
  const { total, missing } = useMemo(() => budget(cabinets, room, top), [cabinets, room, top])
  const [adding, setAdding] = useState(false)
  const [managing, setManaging] = useState(false)
  const [savedId, setSavedId] = useState('') // shows the confirmation only on the project that was saved
  const saved = savedId === s.id
  const save = useCallback(async () => {
    const p = useStore.getState()
    if (!(await saveFile(p))) return
    setSavedId(p.id)
    setTimeout(() => setSavedId(''), 2500)
  }, [])
  const [choosing, setChoosing] = useState(false)
  const [report, setReport] = useState<Include | null>(null)
  const closeReport = useCallback(() => setReport(null), [])
  // Small screens show one side panel at a time, next to the viewer. Wide layouts ignore this.
  const [sheet, setSheet] = useState<'list' | 'panel' | null>(null)
  const followSelection = () => setSheet((v) => (v === 'list' ? 'panel' : v))
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set()) // by hand, during a visit
  const [captured, setCaptured] = useState(false)
  const stage = useRef<HTMLElement>(null!)
  const [showTop, setShowTop] = useState(true)
  const [showWall, setShowWall] = useState(true)
  const [tab, setTab] = useState<Tab>('config')
  const [explode, setExplode] = useState(0.7)
  const [openParts, setOpenParts] = useState(false)
  const [hideFronts, setHideFronts] = useState(false)
  const [numbers, setNumbers] = useState(() => !matchMedia('(max-width: 820px), (max-height: 500px)').matches) // too crowded on a phone
  const [step, setStep] = useState(0)
  const [picked, setPicked] = useState<string | null>(null)

  useEffect(() => {
    const change = () => setCaptured(!!document.pointerLockElement)
    document.addEventListener('pointerlockchange', change)
    return () => document.removeEventListener('pointerlockchange', change)
  }, [])
  useEffect(() => { setPicked(null); setStep(0) }, [selected])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (!document.querySelector('.report')) save(); return }
      if (el.matches('input:not([type=checkbox]):not([type=range]), textarea, select') || document.querySelector('dialog[open], .report')) return
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); useStore.getState().undo() }
      if (e.key === 'Escape' && useStore.getState().view !== 'parts') useStore.getState().select(null)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [save])

  const parts = useMemo(() => (cab ? buildParts(cab) : []), [cab])
  const steps = useMemo(() => (cab ? assemblySteps(cab, parts) : []), [cab, parts])
  const rows = useMemo(() => (cab ? cutList(parts, cab.frontT) : []), [cab, parts])
  const hardware = useMemo(() => hardwareList(parts), [parts])
  const inParts = view === 'parts'
  const walking = view === 'walk'
  const toggleOpen = (id: string | null) => { if (id) setOpened((v) => { const n = new Set(v); if (!n.delete(id)) n.add(id); return n }) }
  const assembling = inParts && tab === 'assembly'
  const stepAt = Math.min(step, Math.max(0, steps.length - 1))
  // Highlight every identical piece, as the cut list groups them
  const highlight = useMemo(() => {
    if (!picked || assembling) return null
    const group = rows.find((r) => r.ids.includes(picked))?.ids ?? hardware.find((r) => r.ids.includes(picked))?.ids ?? [picked]
    return new Set(group)
  }, [picked, rows, hardware, assembling])

  const exportAll = () => download(`Despiece ${fileName(s.name)}.csv`, toCsv(cabinets.map((c) => ({ code: code.get(c.id)!, cabinet: c }))), 'text/csv')
  const openParts3D = (id: string) => { s.select(id); s.setView('parts') }

  return (
    <div className="app" data-sheet={sheet ?? 'none'} inert={!!report}>
      <header>
        <div className="row project">
          <h1>Taller de cocinas</h1>
          <button className="name" title="Proyectos" aria-label={`Proyecto actual: ${s.name || UNNAMED}. Abrir proyectos`} onClick={() => setManaging(true)}>{s.name || UNNAMED}</button>
          <button className="wide-only" onClick={save} aria-live="polite">{saved ? 'Guardado' : 'Guardar'}</button>
        </div>
        <nav aria-label="Vistas">
          {VIEWS.map(([v, l]) => <button key={v} aria-pressed={view === v} disabled={v === 'parts' && !cabinets.length} onClick={() => s.setView(v)}>{l}</button>)}
        </nav>
        <div className="row end">
          <button disabled={!s.past.length} onClick={s.undo}>Deshacer</button>
          <button className="wide-only" disabled={!cabinets.length} onClick={exportAll}>Exportar despiece</button>
          <button className="wide-only" disabled={!cabinets.length} onClick={() => setChoosing(true)}>Exportar PDF</button>
        </div>
      </header>

      <aside className="list" aria-label="Muebles">
        <button className="primary" onClick={() => setAdding(true)}>Añadir mueble</button>
        <p className="total">Total del proyecto <b>{euros(total)}</b>{missing > 0 && <small>{missing} {missing === 1 ? 'mueble' : 'muebles'} sin precio</small>}</p>
        {warnings.length > 0 && (
          <ul className="warnings" role="status">
            {warnings.slice(0, 5).map((w) => <li key={w.text + w.ids}><button onClick={() => s.select(w.ids[0])}>{w.text}</button></li>)}
            {warnings.length > 5 && <li>Y {warnings.length - 5} avisos más</li>}
          </ul>
        )}
        {WALLS.map(([wall, label]) => {
          const list = cabinets.filter((c) => c.wall === wall)
          return list.length > 0 && (
            <section key={wall}>
              <h2>{label}</h2>
              {list.map((c) => (
                <button key={c.id} className="cab" aria-pressed={c.id === selected} onClick={() => { s.select(c.id === selected && !inParts && !sheet ? null : c.id); followSelection() }} onDoubleClick={() => openParts3D(c.id)}>
                  <i style={{ background: c.zones.every((z) => z.type === 'open') ? c.bodyColor : c.frontColor }} />
                  <span><b>{code.get(c.id)}</b> {c.name}<small>{describe(c)}{c.price != null && <><br />{euros(c.price)}</>}</small></span>
                  {warnings.some((w) => w.ids.includes(c.id)) && <em title="Tiene avisos">!</em>}
                </button>
              ))}
            </section>
          )
        })}
        <section>
          <h2>Puertas y ventanas</h2>
          {room.openings.map((o) => (
            <button key={o.id} className="cab" aria-pressed={o.id === selected} onClick={() => { if (inParts) s.setView('kitchen'); s.select(o.id === selected && !sheet ? null : o.id); followSelection() }}>
              <i style={{ background: o.type === 'window' ? '#cfe2ec' : o.color }} />
              <span><b>{code.get(o.id)}</b> {WALL_NAME[o.wall]}<small>{describeOpening(o, room)}{o.price != null && <><br />{euros(o.price)}</>}</small></span>
              {warnings.some((w) => w.ids.includes(o.id)) && <em title="Tiene avisos">!</em>}
            </button>
          ))}
          <div className="row add">
            <button onClick={() => { s.addOpening('door'); followSelection() }}>Añadir puerta</button>
            <button onClick={() => { s.addOpening('window'); followSelection() }}>Añadir ventana</button>
          </div>
        </section>
        {!cabinets.length && <p className="hint">La cocina está vacía. Añade el primer mueble con sus medidas.</p>}
        <button className="small-only" disabled={!cabinets.length} onClick={exportAll}>Exportar despiece de la cocina</button>
        <button className="small-only" disabled={!cabinets.length} onClick={() => setChoosing(true)}>Exportar PDF</button>
      </aside>

      <main ref={stage} data-view={view}>
        <div className="canvas" style={{ visibility: view === 'plan' ? 'hidden' : 'visible' }}>
          <Canvas shadows="percentage" frameloop="demand" dpr={[1, 2]} onPointerMissed={(e) => { if (e.type !== 'click' || walking) return; inParts ? setPicked(null) : s.select(null) }}>
            <Lights fill={inParts ? 0.85 : 0.55} size={inParts && cab ? 2.6 : Math.max(room.w, room.d) * 0.00085} />
            {inParts && cab ? (
              <CabinetScene
                cabinet={cab} explode={explode} open={openParts && !assembling} hideFronts={hideFronts && !assembling} numbers={numbers}
                step={assembling ? stepAt : null} highlight={highlight} onPick={(id) => { setPicked(id); if (id && tab === 'config') setTab('pieces') }}
              />
            ) : (
              <KitchenScene cabinets={cabinets} room={room} top={top} selected={selected} open={open} showTop={showTop} showWall={showWall} walk={walking} opened={walking ? opened : undefined} onSelect={walking ? toggleOpen : s.select} onOpen={openParts3D} onMove={s.move} />
            )}
          </Canvas>
        </div>
        {view === 'plan' && <Plan cabinets={cabinets} room={room} top={top} selected={selected} onSelect={s.select} onOpen={openParts3D} onMove={s.move} onMoveOpening={(id, x) => s.patchOpening(id, { x })} />}
        {view === 'kitchen' && cab && <p className="overlay note">Arrastra {code.get(cab.id)} para moverlo {cab.wall === 'free' ? 'por el suelo' : 'por su pared'}.</p>}
        {walking && captured && <i className="aim" aria-hidden />}
        {walking && <p className="overlay note">{captured
          ? 'Clic para abrir o cerrar lo que tengas delante. Esc para soltar el ratón.'
          : <><span className="mouse">Haz clic en la imagen para mirar con el ratón. Camina con WASD o las flechas; con Mayús, más deprisa.</span><span className="touch">Arrastra para mirar, toca el suelo para ir hasta allí y toca un mueble para abrirlo.</span></>}</p>}
        {(view === 'kitchen' || walking) && (
          <div className="overlay top">
            <Chip label="Abrir todo" on={open} set={(v) => { setOpen(v); setOpened(new Set()) }} />
            <Chip label="Encimera" on={showTop} set={setShowTop} />
            <Chip label="Altos" on={showWall} set={setShowWall} />
            {walking && document.fullscreenEnabled && <button className="chip" onClick={() => { if (document.fullscreenElement) document.exitFullscreen(); else stage.current.requestFullscreen().catch(console.error) }}>Pantalla completa</button>}
          </div>
        )}
        {inParts && !assembling && (
          <div className="overlay bottom">
            <label className="slider">Separación<input type="range" min={0} max={1} step={0.01} value={explode} onChange={(e) => setExplode(+e.target.value)} /></label>
            <Chip label="Abrir frentes" on={openParts} set={setOpenParts} />
            <Chip label="Ocultar frentes" on={hideFronts} set={setHideFronts} />
            <Chip label="Números" on={numbers} set={setNumbers} />
          </div>
        )}
        {assembling && steps[stepAt] && (
          <div className="overlay bottom step">
            <button disabled={stepAt === 0} onClick={() => setStep(stepAt - 1)}>Anterior</button>
            <p><b>{stepAt + 1}. {steps[stepAt].title}</b></p>
            <button className="primary" disabled={stepAt === steps.length - 1} onClick={() => setStep(stepAt + 1)}>Siguiente</button>
          </div>
        )}
      </main>

      <aside className="panel" aria-label={cab ? `Configurar ${cab.name}` : 'Configurar la cocina'}>
        {cab ? (
          <>
            <div className="head">
              <h2><b>{code.get(cab.id)}</b> {cab.name}</h2>
              <div className="row">
                {!inParts && <button className="primary" onClick={() => s.setView('parts')}>Ver despiece</button>}
                <button onClick={() => s.duplicate(cab.id)}>Duplicar</button>
                <button onClick={() => s.remove(cab.id)}>Eliminar</button>
              </div>
            </div>
            {inParts && (
              <div className="tabs">
                {([['config', 'Configurar'], ['pieces', 'Piezas'], ['assembly', 'Montaje']] as const).map(([t, l]) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{l}</button>)}
              </div>
            )}
            {(!inParts || tab === 'config') && <Inspector key={cab.id} c={cab} />}
            {inParts && tab === 'pieces' && <Pieces cab={cab} code={code.get(cab.id)!} rows={rows} hardware={hardware} highlight={highlight} onPick={setPicked} />}
            {assembling && (
              <ol className="steps">
                {steps.map((st, i) => (
                  <li key={st.key} aria-current={i === stepAt ? 'step' : undefined}>
                    <button onClick={() => setStep(i)}>{st.title}</button>
                    {i === stepAt && <>
                      <p>{st.text}</p>
                      <ul>{count(st.parts.map((p) => p.hw?.n === 0.5 ? `${p.name} (unidad)` : p.name)).map(([n, q]) => <li key={n}><b>{q}</b> {n}</li>)}</ul>
                    </>}
                  </li>
                ))}
              </ol>
            )}
          </>
        ) : opening ? (
          <>
            <div className="head">
              <h2><b>{code.get(opening.id)}</b> {opening.type === 'door' ? 'Puerta' : 'Ventana'}</h2>
              <div className="row"><button onClick={() => s.removeOpening(opening.id)}>Eliminar</button></div>
            </div>
            <OpeningForm key={opening.id} o={opening} />
          </>
        ) : <RoomForm />}
      </aside>
      {sheet && <Grip onClose={() => setSheet(null)} />}
      <div className="bar" role="group" aria-label="Paneles">
        <button aria-expanded={sheet === 'list'} onClick={() => setSheet(sheet === 'list' ? null : 'list')}>
          Muebles{warnings.length > 0 && <em aria-label={`${warnings.length} avisos`}>{warnings.length}</em>}
        </button>
        <button aria-expanded={sheet === 'panel'} onClick={() => setSheet(sheet === 'panel' ? null : 'panel')}>
          {cab || opening ? `Configurar ${code.get(selected!)}` : 'Estancia'}
        </button>
        <button className="primary" onClick={() => setAdding(true)}>Añadir</button>
      </div>
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {managing && <Projects onSave={save} saved={saved} onClose={() => setManaging(false)} />}
      {choosing && <ExportDialog onExport={setReport} onClose={() => setChoosing(false)} />}
      {report && <Report include={report} onClose={closeReport} />}
    </div>
  )
}

/** Handle between the viewer and the open panel on small screens. Drag to resize, drag down to close. */
function Grip({ onClose }: { onClose: () => void }) {
  const resize = (px: number) => document.documentElement.style.setProperty('--sheet', `${Math.round(Math.min(Math.max(px, 60), innerHeight * 0.75))}px`)
  const height = () => document.querySelector<HTMLElement>('.app[data-sheet=list] .list, .app[data-sheet=panel] .panel')?.offsetHeight ?? 0
  const close = () => { document.documentElement.style.removeProperty('--sheet'); onClose() }
  const from = useRef<{ y: number; h: number } | null>(null)
  const end = () => { from.current = null; if (height() < 130) close() }
  return (
    <div
      className="grip" role="separator" aria-orientation="horizontal" aria-label="Alto del panel" tabIndex={0}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = { y: e.clientY, h: height() } }}
      onPointerMove={(e) => { if (from.current) resize(from.current.h + from.current.y - e.clientY) }}
      onPointerUp={end} onPointerCancel={end}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp') resize(height() + 60)
        else if (e.key === 'ArrowDown') { if (height() < 200) close(); else resize(height() - 60) }
      }}
    />
  )
}

const count = (names: string[]) => [...Map.groupBy(names, (n) => n)].map(([n, l]) => [n, l.length] as const)

function Chip({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return <label className="chip"><input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />{label}</label>
}

function Pieces({ cab, code, rows, hardware, highlight, onPick }: {
  cab: Cabinet; code: string; rows: ReturnType<typeof cutList>; hardware: ReturnType<typeof hardwareList>
  highlight: ReadonlySet<string> | null; onPick: (id: string | null) => void
}) {
  const on = (ids: string[]) => !!highlight && ids.some((id) => highlight.has(id))
  const toggle = (ids: string[]) => onPick(on(ids) ? null : ids[0])
  const area = rows.reduce((a, r) => a + (r.material.startsWith('Tablero') ? (r.qty * r.L * r.W) / 1e6 : 0), 0)
  const edge = rows.reduce((a, r) => a + r.edgeMm, 0) / 1000
  const nf = new Intl.NumberFormat('es', { maximumFractionDigits: 2 })
  return (
    <div className="pieces">
      <table>
        <thead><tr><th>Nº</th><th>Pieza</th><th>Ud</th><th>Largo × ancho × grueso</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.no} className={on(r.ids) ? 'on' : ''} onClick={() => toggle(r.ids)}>
              <td>{r.no}</td>
              <td><button aria-pressed={on(r.ids)}>{r.name}</button><small>{r.material}<br />Canto: {r.edges.toLowerCase()}</small></td>
              <td>{r.qty}</td>
              <td>{nf.format(r.L)} × {nf.format(r.W)} × {nf.format(r.T)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">{nf.format(area)} m² de tablero y {nf.format(edge)} m de canto. Medidas finales en mm, sin descontar el grueso del canto.</p>
      <h3>Herrajes</h3>
      <ul className="hardware">
        {hardware.map((h) => <li key={h.name} className={on(h.ids) ? 'on' : ''}><button aria-pressed={on(h.ids)} onClick={() => toggle(h.ids)}><b>{Math.ceil(h.qty)}</b> {h.name}</button></li>)}
        {!hardware.length && <li>Este mueble no lleva herrajes.</li>}
      </ul>
      <button onClick={() => download(`Despiece ${code}.csv`, toCsv([{ code, cabinet: cab }]), 'text/csv')}>Exportar este mueble</button>
    </div>
  )
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null!)
  const { cabinets, room, add } = useStore()
  const [preset, setPreset] = useState('door')
  const [draft, setDraft] = useState(() => makeCabinet('door'))
  const [wall, setWall] = useState<Wall>('right')
  useEffect(() => { ref.current.showModal() }, [])
  const choose = (p: string) => { setPreset(p); setDraft(makeCabinet(p)) }
  const lim = LIMITS[draft.kind]
  const final = useMemo((): Cabinet => {
    // New cabinets match the finish of the ones already there
    const like = cabinets.find((c) => c.kind === draft.kind && c.zones.some((z) => z.type === 'door' || z.type === 'drawer'))
    const look = like && { frontColor: like.frontColor, frontFinish: like.frontFinish, frontStyle: like.frontStyle, plinthColor: like.plinthColor, handle: { ...like.handle }, plinth: like.plinth }
    return { ...draft, ...look, wall }
  }, [cabinets, draft, wall])
  const slot = useMemo(() => findSlot(cabinets, final, room), [cabinets, final, room])
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="add-title">
      <form method="dialog" onSubmit={() => add({ ...final, ...(slot ?? {}) })}>
        <h2 id="add-title">Añadir mueble</h2>
        <div className="presets">
          {(['base', 'wall', 'tall'] as Kind[]).map((k) => (
            <fieldset key={k}>
              <legend>{k === 'base' ? 'Bajos' : k === 'wall' ? 'Altos' : `${KIND_LABEL[k]}s`}</legend>
              {Object.entries(PRESETS).filter(([, p]) => p.make().kind === k).map(([key, p]) => (
                <label key={key}><input type="radio" name="preset" checked={preset === key} onChange={() => choose(key)} /><span>{p.label}<small>{p.hint}</small></span></label>
              ))}
            </fieldset>
          ))}
        </div>
        <div className="grid4">
          <Num label="Ancho" value={draft.w} min={Math.max(150, draft.blind + 150)} max={2400} onChange={(w) => setDraft({ ...draft, w: w! })} />
          <Num label="Alto" value={draft.h} min={lim.h[0]} max={lim.h[1]} onChange={(h) => setDraft({ ...draft, h: h! })} />
          <Num label="Fondo" value={draft.d} min={lim.d[0]} max={lim.d[1]} onChange={(d) => setDraft({ ...draft, d: d! })} />
          <Pick label="Ubicación" value={wall} options={WALLS} onChange={setWall} />
          <Price value={draft.price} onChange={(price) => setDraft({ ...draft, price })} />
        </div>
        <p className={`hint${slot ? '' : ' warn'}`}>{slot
          ? 'Se coloca en el primer sitio libre. Después puedes moverlo en la planta.'
          : 'No queda sitio libre ahí con esas medidas. Se añadirá encima de otro mueble y verás un aviso.'}</p>
        <div className="row end actions">
          <button type="button" onClick={() => ref.current.close()}>Cancelar</button>
          <button className="primary" type="submit">Añadir mueble</button>
        </div>
      </form>
    </dialog>
  )
}
