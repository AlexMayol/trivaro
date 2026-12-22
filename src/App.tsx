import { Canvas, type RootState } from '@react-three/fiber'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BudgetView, ShopForm } from './Budget.tsx'
import { KIND_LABEL, makeCabinet, PRESETS } from './catalog.ts'
import { Num, Pick, Price } from './fields.tsx'
import { describe, describeOpening, Inspector, LIMITS, OpeningForm, RoomForm, ServiceForm, WALLS } from './Inspector.tsx'
import { ELEVATIONS, hasContent, hasServices, WallElevation } from './drawings.tsx'
import { findTips } from './ergonomics.ts'
import { CompareDialog, ExportMenu, NextSteps, StillDialog, useSeen, type Suggestion } from './Extras.tsx'
import { assemblySteps, buildParts, cutList, euros, findCorner, findSlot, findWarnings, hardwareList, openingCodes, toCsv, type Cabinet, type Kind, type ServiceType, type Wall } from './model.ts'
import { Plan } from './Plan.tsx'
import { download, fileName, saveFile, UNNAMED } from './project.ts'
import { Projects } from './Projects.tsx'
import { ExportDialog, Report, type Include } from './Report.tsx'
import { CabinetScene, KitchenScene, Lights } from './scenes.tsx'
import { serviceCodes, SERVICES } from './services.ts'
import { codes, useStore, type View } from './store.ts'
import { budget, priceOf } from './workshop.ts'

const VIEWS: [View, string][] = [['kitchen', 'Cocina 3D'], ['walk', 'Recorrido'], ['plan', 'Planos'], ['parts', 'Despiece'], ['shop', 'Presupuesto']]
const WALL_NAME = { back: 'Fondo', left: 'Izquierda', right: 'Derecha', front: 'Entrada' }
type Tab = 'config' | 'pieces' | 'assembly'

export function App() {
  const s = useStore()
  const { cabinets, room, top, shop, selected, view } = s
  const cab = cabinets.find((c) => c.id === selected) ?? null
  const opening = room.openings.find((o) => o.id === selected) ?? null
  const service = room.services.find((o) => o.id === selected) ?? null
  const code = useMemo(() => new Map([...codes(cabinets), ...openingCodes(room.openings), ...serviceCodes(room.services)]), [cabinets, room.openings, room.services])
  const warnings = useMemo(() => findWarnings(cabinets, room), [cabinets, room])
  const { total, missing } = useMemo(() => budget(cabinets, room, top, shop), [cabinets, room, top, shop])
  const tips = useMemo(() => findTips(cabinets, room, top, code), [cabinets, room, top, code])
  const [seen, mark] = useSeen()
  const [sheets, setSheets] = useState<'floor' | 'walls'>('floor') // which drawings
  const [money, setMoney] = useState<'prices' | 'cut'>('prices')
  const [night, setNight] = useState(false)
  const [still, setStill] = useState<'photo' | 'panorama' | null>(null)
  const [rival, setRival] = useState<string | null>(null) // project to compare with
  const three = useRef<RootState | null>(null)
  const getThree = useCallback(() => three.current?.get() ?? null, [])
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
  const takeStill = (kind: 'photo' | 'panorama') => {
    mark('photo')
    s.select(null)
    if (kind === 'panorama') s.setView('walk')
    else if (view !== 'kitchen' && view !== 'walk') s.setView('kitchen')
    setStill(kind)
  }
  const goCut = () => { mark('cut'); setMoney('cut'); s.setView('shop') }
  const needsServices = cabinets.some((c) => c.equipment !== 'none' || c.zones.some((z) => ['oven', 'microwave', 'fridge', 'dishwasher', 'hood'].includes(z.type)))
  const todo: Suggestion[] = seen.includes('hidden') || !cabinets.length ? [] : [
    ...(!room.services.length && needsServices ? [{ id: 'services', title: 'Instalaciones.', text: 'Coloca enchufes, agua y desagües según tus muebles.', action: 'Proponer', run: () => { s.proposeServices(); setSheets('walls'); s.setView('plan') } }] : []),
    ...(missing > 0 && !shop.auto ? [{ id: 'prices', title: 'Precio.', text: `${missing === 1 ? 'Falta 1 mueble' : `Faltan ${missing} muebles`} por valorar.`, action: 'Calcular', run: () => { s.setShop({ auto: true }); setMoney('prices'); s.setView('shop') } }] : []),
    ...(!seen.includes('cut') ? [{ id: 'cut', title: 'Tableros.', text: 'Mira cuántos necesitas y cómo cortarlos.', action: 'Ver corte', run: goCut }] : []),
    ...(!seen.includes('photo') ? [{ id: 'photo', title: 'Foto.', text: 'Saca una imagen con luz realista para enseñarla.', action: 'Hacer foto', run: () => takeStill('photo') }] : []),
    ...(!seen.includes('walk') ? [{ id: 'walk', title: 'Recorrido.', text: 'Camina por la cocina a la altura de tus ojos.', action: 'Entrar', run: () => { mark('walk'); s.setView('walk') } }] : []),
  ]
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
          {VIEWS.map(([v, l]) => <button key={v} aria-pressed={view === v} disabled={v === 'parts' && !cabinets.length} onClick={() => { if (v === 'walk') mark('walk'); s.setView(v) }}>{l}</button>)}
        </nav>
        <div className="row end">
          <button disabled={!s.past.length} onClick={s.undo}>Deshacer</button>
          <ExportMenu empty={!cabinets.length} items={[
            { label: 'PDF del proyecto', hint: 'Imágenes, planos, fichas y presupuesto', run: () => setChoosing(true) },
            { label: 'Lista de piezas', hint: 'CSV para abrir en una hoja de cálculo', run: exportAll },
            { label: 'Foto', hint: 'La vista actual, con luz realista', run: () => takeStill('photo'), always: true },
            { label: 'Panorámica 360°', hint: 'Todo alrededor, para móvil o gafas', run: () => takeStill('panorama'), always: true },
          ]} />
        </div>
      </header>

      <aside className="list" aria-label="Muebles">
        <button className="primary" onClick={() => setAdding(true)}>Añadir mueble</button>
        <button className="total" onClick={() => { setMoney('prices'); s.setView('shop') }}>
          Total del proyecto <b>{euros(total)}</b><small>{missing > 0 ? `${missing} ${missing === 1 ? 'mueble' : 'muebles'} sin precio` : shop.vat > 0 ? `IVA del ${shop.vat} % incluido` : 'Ver presupuesto'}</small>
        </button>
        {warnings.length > 0 && (
          <ul className="warnings" role="status">
            {warnings.slice(0, 5).map((w) => <li key={w.text + w.ids}><button onClick={() => s.select(w.ids[0])}>{w.text}</button></li>)}
            {warnings.length > 5 && <li>Y {warnings.length - 5} avisos más</li>}
          </ul>
        )}
        {tips.length > 0 && (
          <details className="tips">
            <summary>{tips.length} {tips.length === 1 ? 'consejo' : 'consejos'} de comodidad</summary>
            <ul>{tips.map((t) => <li key={t.text}>{t.ids.length ? <button onClick={() => s.select(t.ids[0])}>{t.text}</button> : t.text}</li>)}</ul>
          </details>
        )}
        {WALLS.map(([wall, label]) => {
          const list = cabinets.filter((c) => c.wall === wall)
          return list.length > 0 && (
            <section key={wall}>
              <h2>{label}</h2>
              {list.map((c) => (
                <button key={c.id} className="cab" aria-pressed={c.id === selected} onClick={() => { s.select(c.id === selected && !inParts && !sheet ? null : c.id); followSelection() }} onDoubleClick={() => openParts3D(c.id)}>
                  <i style={{ background: c.zones.every((z) => z.type === 'open') ? c.bodyColor : c.frontColor }} />
                  <span><b>{code.get(c.id)}</b> {c.name}<small>{describe(c)}{priceOf(c, shop) != null && <><br />{euros(priceOf(c, shop)!)}</>}</small></span>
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
        <section>
          <h2>Instalaciones</h2>
          {room.services.length > 0 && <details className="group">
            <summary>{room.services.length} {room.services.length === 1 ? 'punto' : 'puntos'}</summary>
            {room.services.map((o) => (
              <button key={o.id} className="cab" aria-pressed={o.id === selected} onClick={() => { if (inParts || view === 'shop') s.setView('plan'); s.select(o.id === selected && !sheet ? null : o.id); followSelection() }}>
                <i style={{ background: SERVICES[o.type].color }} />
                <span><b>{code.get(o.id)}</b> {SERVICES[o.type].name}<small>{[o.note, o.wall === 'floor' ? 'en el suelo' : `a ${o.h} mm`].filter(Boolean).join(', ')}</small></span>
              </button>
            ))}
          </details>}
          <div className="row add">
            {!room.services.length && <button disabled={!cabinets.length} onClick={() => { s.proposeServices(); setSheets('walls'); s.setView('plan') }}>Proponer puntos</button>}
            <select value="" aria-label="Añadir un punto de instalación" onChange={(e) => { s.addService(e.target.value as ServiceType); followSelection() }}>
              <option value="" disabled>Añadir punto</option>
              {(Object.keys(SERVICES) as ServiceType[]).map((t) => <option key={t} value={t}>{SERVICES[t].name}</option>)}
            </select>
          </div>
        </section>
        {!cabinets.length && <p className="hint">La cocina está vacía. Añade el primer mueble con sus medidas.</p>}
      </aside>

      <main ref={stage} data-view={view} data-night={night && (view === 'kitchen' || walking)}>
        <div className="canvas" style={{ visibility: view === 'plan' || view === 'shop' ? 'hidden' : 'visible' }}>
          <Canvas shadows="percentage" frameloop="demand" dpr={[1, 2]} onCreated={(state) => { three.current = state }} onPointerMissed={(e) => { if (e.type !== 'click' || walking) return; inParts ? setPicked(null) : s.select(null) }}>
            <Lights night={night && !inParts} fill={inParts ? 0.85 : 0.55} size={inParts && cab ? 2.6 : Math.max(room.w, room.d) * 0.00085} />
            {inParts && cab ? (
              <CabinetScene
                cabinet={cab} explode={explode} open={openParts && !assembling} hideFronts={hideFronts && !assembling} numbers={numbers}
                step={assembling ? stepAt : null} highlight={highlight} onPick={(id) => { setPicked(id); if (id && tab === 'config') setTab('pieces') }}
              />
            ) : (
              <KitchenScene cabinets={cabinets} room={room} top={top} selected={selected} open={open} showTop={showTop} showWall={showWall} night={night} walk={walking} opened={walking ? opened : undefined} onSelect={walking ? toggleOpen : s.select} onOpen={openParts3D} onMove={s.move} />
            )}
          </Canvas>
        </div>
        {view === 'plan' && sheets === 'floor' && <Plan cabinets={cabinets} room={room} top={top} selected={selected} onSelect={s.select} onOpen={openParts3D} onMove={s.move} onMoveOpening={(id, x) => s.patchOpening(id, { x })} onMoveService={s.patchService} />}
        {view === 'plan' && sheets === 'walls' && (
          <div className="elevations">
            {ELEVATIONS.filter((v) => hasContent(v, cabinets, room) || hasServices(v, room)).map((v) => <WallElevation key={v.key + v.rot} view={v} cabinets={cabinets} room={room} top={top} services />)}
            {room.services.length > 0 && <p className="hint">Los puntos de instalación se mueven en la planta, o con sus medidas al elegirlos en la lista. <button className="plain" onClick={s.proposeServices}>Volver a proponerlos según los muebles</button></p>}
          </div>
        )}
        {view === 'plan' && (
          <div className="tabs switch" role="group" aria-label="Tipo de plano">
            <button aria-pressed={sheets === 'floor'} onClick={() => setSheets('floor')}>Planta</button>
            <button aria-pressed={sheets === 'walls'} onClick={() => setSheets('walls')}>Alzados</button>
          </div>
        )}
        {view === 'shop' && <BudgetView tab={money} onTab={(t) => { if (t === 'cut') mark('cut'); setMoney(t) }} />}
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
            <Chip label="De noche" on={night} set={setNight} />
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
        {view === 'shop' ? <ShopForm /> : cab ? (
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
            {inParts && tab === 'pieces' && <Pieces cab={cab} code={code.get(cab.id)!} rows={rows} hardware={hardware} highlight={highlight} onPick={setPicked} onCut={goCut} />}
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
        ) : service ? (
          <>
            <div className="head">
              <h2><b>{code.get(service.id)}</b> {SERVICES[service.type].name}</h2>
              <div className="row"><button onClick={() => s.removeService(service.id)}>Eliminar</button></div>
            </div>
            <ServiceForm key={service.id} s={service} />
          </>
        ) : <><NextSteps list={todo} onHide={() => mark('hidden')} /><RoomForm /></>}
      </aside>
      {sheet && <Grip onClose={() => setSheet(null)} />}
      <div className="bar" role="group" aria-label="Paneles">
        <button aria-expanded={sheet === 'list'} onClick={() => setSheet(sheet === 'list' ? null : 'list')}>
          Muebles{warnings.length > 0 && <em aria-label={`${warnings.length} avisos`}>{warnings.length}</em>}
        </button>
        <button aria-expanded={sheet === 'panel'} onClick={() => setSheet(sheet === 'panel' ? null : 'panel')}>
          {view === 'shop' ? 'Tarifas' : cab || opening || service ? `Configurar ${code.get(selected!)}` : 'Estancia'}
        </button>
        <button className="primary" onClick={() => setAdding(true)}>Añadir</button>
      </div>
      {adding && <AddDialog onClose={() => setAdding(false)} />}
      {still && <StillDialog kind={still} name={s.name || UNNAMED} night={night} three={getThree} onClose={() => setStill(null)} />}
      {rival && s.others.some((o) => o.id === rival) && <CompareDialog a={s} b={s.others.find((o) => o.id === rival)!} onClose={() => setRival(null)} />}
      {managing && <Projects onCompare={setRival} onSave={save} saved={saved} onClose={() => setManaging(false)} />}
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

function Pieces({ cab, code, rows, hardware, highlight, onPick, onCut }: {
  onCut: () => void; cab: Cabinet; code: string; rows: ReturnType<typeof cutList>; hardware: ReturnType<typeof hardwareList>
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
      <button onClick={onCut}>Ver el corte de tableros</button>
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
  const corner = useMemo(() => (final.ret ? findCorner(cabinets, final, room) : null), [cabinets, final, room])
  const slot = useMemo(() => corner ?? findSlot(cabinets, final, room), [corner, cabinets, final, room])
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
          <Num label="Ancho" value={draft.w} min={draft.ret ? draft.d + draft.frontT + 150 : Math.max(150, draft.blind + 150)} max={2400} onChange={(w) => setDraft({ ...draft, w: w! })} />
          <Num label="Alto" value={draft.h} min={lim.h[0]} max={lim.h[1]} onChange={(h) => setDraft({ ...draft, h: h! })} />
          <Num label="Fondo" value={draft.d} min={lim.d[0]} max={lim.d[1]} onChange={(d) => setDraft({ ...draft, d: d! })} />
          <Pick label="Ubicación" value={wall} options={WALLS} onChange={setWall} />
          <Price value={draft.price} onChange={(price) => setDraft({ ...draft, price })} />
        </div>
        <p className={`hint${slot && (corner || !final.ret) ? '' : ' warn'}`}>{slot
          ? corner ? 'Se coloca en la primera esquina libre de la pared del fondo.' : final.ret ? 'No queda libre ninguna esquina del fondo con esas medidas. Se pondrá en la pared elegida y tendrás que moverlo.' : 'Se coloca en el primer sitio libre. Después puedes moverlo en la planta.'
          : 'No queda sitio libre ahí con esas medidas. Se añadirá encima de otro mueble y verás un aviso.'}</p>
        <div className="row end actions">
          <button type="button" onClick={() => ref.current.close()}>Cancelar</button>
          <button className="primary" type="submit">Añadir mueble</button>
        </div>
      </form>
    </dialog>
  )
}
