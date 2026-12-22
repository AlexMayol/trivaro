// Full project report. The browser's own "save as PDF" turns it into the file, so
// text stays selectable, drawings stay vector and to scale, and nothing leaves the device.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { FRONT_SWATCHES, HANDLE_SWATCHES, KIND_LABEL, ZONE_LABEL } from './catalog.ts'
import { CostTable, CutPlan, useStocks } from './Budget.tsx'
import { CabinetSheet, ELEVATIONS, hasContent, hasServices, WallElevation } from './drawings.tsx'
import { describeOpening, WALLS } from './Inspector.tsx'
import { assemblySteps, buildParts, cutList, euros, extents, findWarnings, hardwareList, openingCodes, resolveZones, type Cabinet, type Part, type Room, type V3, type Worktop, type Zone } from './model.ts'
import { Plan } from './Plan.tsx'
import { fileName, UNNAMED } from './project.ts'
import { CabinetScene, KitchenScene } from './scenes.tsx'
import { codes, useStore } from './store.ts'
import { find, FLOORS, WALLS as WALL_MATERIALS, WORKTOPS } from './textures.ts'
import { serviceCodes, SERVICES } from './services.ts'
import { budget, priceOf, topPrice, type Shop } from './workshop.ts'
import { Studio, type Photo, type Shot } from './studio.tsx'

const SECTIONS = {
  'Toda la cocina': {
    list: 'Lista de muebles', prices: 'Precios y total del proyecto', images: 'Imágenes 3D', plans: 'Plantas acotadas', walls: 'Alzados de paredes e isla',
    services: 'Plano de instalaciones', cutting: 'Corte de tableros', boards: 'Total de material', allHardware: 'Total de herrajes', costs: 'Desglose de costes (uso interno)',
  },
  'Ficha de cada mueble': {
    photos: 'Imágenes 3D', specs: 'Características', sheet: 'Plano 2D a escala', exploded: 'Despiece y lista de piezas', hardware: 'Herrajes', build: 'Montaje paso a paso',
  },
} as const
type Section = { [G in keyof typeof SECTIONS]: keyof (typeof SECTIONS)[G] }[keyof typeof SECTIONS]
export type Include = ReadonlySet<Section>

/** Asks what goes in the PDF. Everything starts ticked but the costs, which show the margin. */
export function ExportDialog({ onExport, onClose }: { onExport: (include: Include) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null!)
  useEffect(() => { ref.current.showModal() }, [])
  return (
    <dialog ref={ref} className="export" onClose={onClose} aria-labelledby="export-title">
      <form method="dialog" onSubmit={(e) => onExport(new Set(new FormData(e.currentTarget).getAll('section') as Section[]))}>
        <h2 id="export-title">Exportar PDF</h2>
        <p className="hint">Elige qué incluir. La portada, con la vista general y los datos de la estancia, va siempre.</p>
        <div className="grid2">
          {Object.entries(SECTIONS).map(([group, items]) => (
            <fieldset key={group}>
              <legend>{group}</legend>
              {Object.entries(items).map(([key, label]) => <label key={key} className="check"><input type="checkbox" name="section" value={key} defaultChecked={key !== 'costs'} />{label}</label>)}
            </fieldset>
          ))}
        </div>
        <div className="row end actions">
          <button type="button" onClick={() => ref.current.close()}>Cancelar</button>
          <button className="primary" type="submit">Exportar PDF</button>
        </div>
      </form>
    </dialog>
  )
}

const nf = new Intl.NumberFormat('es', { maximumFractionDigits: 2 })
const FINISH = { matte: 'mate', gloss: 'brillo', wood: 'madera' }
const HANDLE = { bar: 'Barra', knob: 'Pomo', cup: 'Concha', gola: 'Perfil gola', none: 'Sin tirador' }
const FACING = { 0: 'la entrada', 180: 'el fondo', 270: 'la izquierda', 90: 'la derecha' }
const WALL_NAME = { back: 'Pared del fondo', left: 'Pared izquierda', right: 'Pared derecha', front: 'Pared de entrada' }
const BOARD_COLORS = [{ name: 'Blanco', color: '#efeeea' }, ...FRONT_SWATCHES]
const capital = (t: string) => t[0].toUpperCase() + t.slice(1)
const colorName = (hex: string, list: { name: string; color: string }[]) => list.find((s) => s.color === hex)?.name

const noop = () => {}
const VIEWS: [key: string, caption: string][] = [
  ['general', 'Vista general'], ['front', 'Vista frontal'], ['right', 'Desde la derecha'], ['left', 'Desde la izquierda'],
  ['air', 'Vista aérea'], ['air2', 'Vista aérea desde la izquierda'], ['top', 'Desde arriba'], ['open', 'Con puertas y cajones abiertos'], ['low', 'Sin muebles altos'],
]

function kitchenShots(cabinets: Cabinet[], room: Room, top: Worktop, include: Include): Shot[] {
  const [w, d, h] = [room.w / 1000, room.d / 1000, room.h / 1000]
  const box = (y: number): V3[] => [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [0, y].map((v): V3 => [(a * w) / 2, v, (b * d) / 2])))
  const general: Shot['view'] = { from: [0.24, 0.26, 1], fit: box(h) }
  const views: Record<string, Shot['view']> = {
    general, open: general, low: general,
    front: { from: [0, 0.16, 1], fit: box(h) },
    right: { eye: [w * 0.47, 1.9, d / 2 + 1.5], target: [-w * 0.25, 0.95, -d * 0.2], fov: 46 },
    left: { eye: [-w * 0.47, 1.9, d / 2 + 1.5], target: [w * 0.25, 0.95, -d * 0.2], fov: 46 },
    air: { from: [0.55, 0.95, 1], fit: box(h * 0.8) },
    air2: { from: [-0.6, 0.95, 1], fit: box(h * 0.8) },
    top: { from: [0, 1, 0.001], fit: box(h * 0.5) },
  }
  const light = { size: Math.max(room.w, room.d) * 0.00085, fill: 0.55 }
  const size: Shot['size'] = [1200, 750]
  return VIEWS.filter(([key]) => key === 'general' || include.has('images')).map(([key]) => ({
    key, light, size, dpr: 1.75, view: views[key],
    node: <KitchenScene cabinets={cabinets} room={room} top={top} selected={null} open={key === 'open'} showTop showWall={key !== 'low'} instant onSelect={noop} onOpen={noop} onMove={noop} />,
  }))
}

const partsLight = { size: 2.6, fill: 0.85 }
const FROM: V3 = [0.6, 0.32, 0.74]
const WIDE: Shot['size'] = [1000, 750], TALL: Shot['size'] = [750, 1000]
const sizeOf = (c: Cabinet) => (extents(c).h > extents(c).w * 1.5 ? TALL : WIDE)

function cabinetShots(c: Cabinet, include: Include): Shot[] {
  const e = extents(c), parts = buildParts(c), steps = assemblySteps(c, parts), size = sizeOf(c)
  /** Corners of every part, moved by its explosion and by whatever its doors and drawers reach. */
  const corners = (k: number, open = false) => parts.flatMap((p) => {
    const m = open ? p.motion : undefined
    const reach = !m ? 0 : m.type === 'slide' ? m.dist : m.axis === 'x' ? p.size[1] : p.size[0]
    return [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((q): V3 => [
      (p.pos[0] + p.explode[0] * k + (a * p.size[0]) / 2 - e.w / 2) / 1000,
      (p.pos[1] + p.explode[1] * k + (b * p.size[1]) / 2) / 1000,
      (p.pos[2] + p.explode[2] * k + (q * p.size[2]) / 2 + (q > 0 ? reach : 0) - e.d / 2) / 1000,
    ])))
  })
  const dims: V3[] = [[-e.w / 2000, -0.1, e.d / 2000 + 0.1], [e.w / 2000 + 0.12, -0.1, e.d / 2000 + 0.1], [e.w / 2000 + 0.12, e.h / 1000, -e.d / 2000]]
  const shot = (name: string, dpr: number, fit: V3[], p: { explode?: number; open?: boolean; hideFronts?: boolean; step?: number; highlight?: Set<string> }): Shot => ({
    key: `${c.id}/${name}`, light: partsLight, size, dpr, view: { from: FROM, fit },
    node: <CabinetScene cabinet={c} explode={p.explode ?? 0} open={!!p.open} hideFronts={!!p.hideFronts} numbers step={p.step ?? null} highlight={p.highlight ?? null} instant onPick={noop} />,
  })
  const still = [...corners(0), ...dims]
  return [
    ...(include.has('photos') ? [
      shot('closed', 1, still, {}),
      shot('open', 1, corners(0, true), { open: true }),
      shot('inside', 1, still, { hideFronts: true }),
    ] : []),
    ...(include.has('exploded') ? [shot('exploded', 1.8, corners(1), { explode: 1 })] : []),
    // The first frame of a step shows its parts still apart; `instant` puts them in place
    ...(include.has('build') ? steps : []).map((s, i) => shot(`step${i}`, 0.7, corners(0), { step: i, highlight: new Set(s.parts.map((p) => p.id)) })),
  ]
}

export function Report({ include, onClose }: { include: Include; onClose: () => void }) {
  const { name, cabinets, room, top, shop } = useStore()
  // The kitchen cannot change while the report is open, so this runs once
  const shots = useMemo(() => [...kitchenShots(cabinets, room, top, include), ...cabinets.flatMap((c) => cabinetShots(c, include))], [cabinets, room, top, include])
  const photos = useRef(new Map<string, Photo>())
  const [count, setCount] = useState(0)
  const [state, setState] = useState<'shooting' | 'ready' | 'failed'>('shooting')
  const page = useRef<HTMLDivElement>(null!)
  const date = useMemo(() => new Date(), [])

  const onPhoto = useCallback((key: string, p: Photo) => {
    const old = photos.current.get(key)
    if (old) URL.revokeObjectURL(old.url)
    photos.current.set(key, p)
    setCount(photos.current.size)
  }, [])
  const onDone = useCallback((error?: unknown) => { if (error) console.error(error); setState(error ? 'failed' : 'ready') }, [])

  useEffect(() => {
    const [all, title] = [photos.current, document.title]
    document.title = `${fileName(name)} ${date.toLocaleDateString('sv')}` // browsers propose the title as file name
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    addEventListener('keydown', key)
    return () => { document.title = title; removeEventListener('keydown', key); all.forEach((p) => URL.revokeObjectURL(p.url)); all.clear() }
  }, [name, date, onClose])

  const print = useCallback(async () => {
    await Promise.all([document.fonts.ready, ...[...page.current.querySelectorAll('img')].map((i) => i.decode())])
    window.print()
  }, [])
  useEffect(() => { if (state === 'ready') print().catch(console.error) }, [state, print])
  useEffect(() => page.current.focus(), [state])

  return createPortal(
    <div className="report" ref={page} tabIndex={-1} role="dialog" aria-label="Exportar PDF">
      <div className="toolbar">
        {state === 'shooting' && <><label>Preparando imágenes, {count} de {shots.length}<progress max={shots.length} value={count} /></label><button onClick={onClose}>Cancelar</button></>}
        {state === 'failed' && <><p role="alert">No se han podido crear las imágenes 3D. Cierra otras pestañas con gráficos y vuelve a exportar.</p><button onClick={onClose}>Cerrar</button></>}
        {state === 'ready' && <><p>Elige «Guardar como PDF» como destino, con escala al 100 %.</p><button className="primary" onClick={print}>Guardar PDF</button><button onClick={onClose}>Cerrar</button></>}
      </div>
      {state === 'shooting' && <Studio shots={shots} onPhoto={onPhoto} onDone={onDone} />}
      {state === 'ready' && <Pages name={name || UNNAMED} cabinets={cabinets} room={room} top={top} shop={shop} photos={photos.current} include={include} date={date} />}
    </div>,
    document.body,
  )
}

type Photos = ReadonlyMap<string, Photo>

function Picture({ photo, caption, children }: { photo: Photo; caption: string; children?: ReactNode }) {
  return (
    <figure>
      <div className="photo">
        <img src={photo.url} width={photo.w} height={photo.h} alt={caption} />
        <Labels photo={photo} />
      </div>
      <figcaption>{caption}{children}</figcaption>
    </figure>
  )
}

/** Piece numbers and sizes over a photo. Numbers that overlap move apart and keep a line to their piece. */
function Labels({ photo: { w, h, labels } }: { photo: Photo }) {
  const placed = useMemo(() => {
    const D = 31
    const at = labels.map((l) => ({ ...l, x: l.x * w, y: l.y * h, ax: l.x * w, ay: l.y * h }))
    for (let round = 0; round < 80; round++)
      for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) {
        if (a.dim || b.dim) continue
        const [dx, dy] = [b.x - a.x || 0.1, b.y - a.y || 0.1]
        const gap = Math.hypot(dx, dy)
        if (gap >= D) continue
        const k = (D - gap) / 2 / gap
        a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k
      }
    return at
  }, [labels, w, h])
  return (
    <svg viewBox={`0 0 ${w} ${h}`} aria-hidden>
      {placed.map((l, i) => !l.dim && Math.hypot(l.x - l.ax, l.y - l.ay) > 14 && <g key={i} stroke="#1c2829" strokeWidth={1.2}><path d={`M${l.ax} ${l.ay}L${l.x} ${l.y}`} /><circle cx={l.ax} cy={l.ay} r={2.5} /></g>)}
      {placed.map((l, i) => l.dim
        ? <text key={i} x={l.x} y={l.y + 13} fontSize={38} fontWeight={600} textAnchor="middle" fill="#2456c4" stroke="#fff" strokeWidth={10} paintOrder="stroke">{l.text.replace('.', ',')}</text>
        : <g key={i}><circle cx={l.x} cy={l.y} r={14} fill="#fff" stroke="#1c2829" strokeWidth={1.6} /><text x={l.x} y={l.y + 6} fontSize={17} fontWeight={600} textAnchor="middle" fill="#1c2829">{l.text}</text></g>)}
    </svg>
  )
}

const Color = ({ hex, name, finish }: { hex: string; name?: string; finish?: keyof typeof FINISH }) => (
  <><i className="tone" style={{ background: hex }} />{capital([name, name && finish === 'wood' ? undefined : finish && FINISH[finish], hex].filter(Boolean).join(', '))}</>
)
const Specs = ({ rows }: { rows: [string, ReactNode][] }) => <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
const price = (v?: number | null) => (v == null ? 'Sin precio' : euros(v))
const mm = (...v: number[]) => `${v.map((n) => nf.format(n)).join(' × ')} mm`

interface Doc { cabinets: Cabinet[]; room: Room; top: Worktop; shop: Shop; photos: Photos; include: Include }

function Pages({ name, cabinets, room, top, shop, photos, include, date }: Doc & { name: string; date: Date }) {
  const code = codes(cabinets), openCode = openingCodes(room.openings)
  const all = cabinets.map((c) => { const parts = buildParts(c); return { c, parts, rows: cutList(parts, c.frontT), hardware: hardwareList(parts) } })
  const warnings = findWarnings(cabinets, room)
  const { total, missing } = budget(cabinets, room, top, shop), worktop = topPrice(cabinets, room, top, shop)
  const stocks = useStocks(cabinets, shop), points = serviceCodes(room.services)
  const prices = include.has('prices'), plans = include.has('plans'), material = include.has('boards'), hardwareTotal = include.has('allHardware')
  const upper = cabinets.some((c) => c.kind === 'wall'), lower = cabinets.some((c) => c.kind !== 'wall')
  const views = ELEVATIONS.filter((v) => hasContent(v, cabinets, room))

  // Shopping list: boards by material and colour, hardware by name
  const boards = new Map<string, { material: string; color: string; pieces: number; area: number; edge: number }>()
  const hardware = new Map<string, number>()
  for (const { parts, rows, hardware: hw } of all) {
    const color = new Map(parts.map((p) => [p.id, p.color]))
    for (const r of rows) {
      const key = r.material + color.get(r.ids[0])
      const b = boards.get(key) ?? { material: r.material, color: color.get(r.ids[0])!, pieces: 0, area: 0, edge: 0 }
      boards.set(key, { ...b, pieces: b.pieces + r.qty, area: b.area + (r.qty * r.L * r.W) / 1e6, edge: b.edge + r.edgeMm / 1000 })
    }
    for (const h of hw) hardware.set(h.name, (hardware.get(h.name) ?? 0) + h.qty)
  }

  return (
    <article>
      <section>
        <h1>{name}</h1>
        <p className="lead">{date.toLocaleDateString('es', { dateStyle: 'long' })}. {cabinets.length} {cabinets.length === 1 ? 'mueble' : 'muebles'} en una estancia de {mm(room.w, room.d)} y {nf.format(room.h)} mm de alto.</p>
        {prices && <p className="sum">Total del proyecto <b>{euros(total)}</b>{shop.vat > 0 && <small>IVA del {nf.format(shop.vat)} % incluido. </small>}{missing > 0 && <small>{missing} {missing === 1 ? 'mueble' : 'muebles'} sin precio</small>}</p>}
        <Picture photo={photos.get('general')!} caption="Vista general" />
        <Specs rows={[
          ['Encimera', <Color key="c" hex={top.color} name={find(WORKTOPS, top.texture).name} />],
          ['Grueso y vuelo', `${nf.format(top.t)} mm, vuelo frontal de ${nf.format(top.overhang)} mm`],
          ['Aplacado', top.splash ? `${nf.format(top.splash)} mm de alto` : 'Sin aplacado'],
          ...(!prices || worktop == null ? [] : [['Precio de la encimera', euros(worktop)] as [string, ReactNode]]),
          ['Paredes', <Color key="w" hex={room.wallColor} name={find(WALL_MATERIALS, room.wallTexture).name} />], ['Suelo', <Color key="f" hex={room.floorColor} name={find(FLOORS, room.floorTexture).name} />],
          ...room.openings.map((o): [string, ReactNode] => [openCode.get(o.id)!, `${describeOpening(o, room)} mm. ${WALL_NAME[o.wall]}, a ${nf.format(o.x)} mm ${o.wall === 'back' || o.wall === 'front' ? 'de la izquierda' : 'del fondo'}${o.type === 'window' ? `, antepecho a ${nf.format(o.sill)} mm` : ''}${!prices || o.price == null ? '' : `. ${euros(o.price)}`}`]),
        ]} />
      </section>

      {include.has('list') && <section>
        <h2>{prices ? 'Muebles y presupuesto' : 'Muebles'}</h2>
        {warnings.length > 0 && <ul className="warnings">{warnings.map((w) => <li key={w.text + w.ids}>{w.text}</li>)}</ul>}
        <table className={prices ? 'prices' : undefined}>
          <thead><tr><th>Código</th><th>Mueble</th><th>Ubicación</th><th>Color</th><th>Ancho × alto × fondo</th>{prices && <th>Precio</th>}</tr></thead>
          <tbody>{cabinets.map((c) => {
            const open = c.zones.every((z) => z.type === 'open'), hex = open ? c.bodyColor : c.frontColor
            return <tr key={c.id}><td><b>{code.get(c.id)}</b></td><td>{c.name}</td><td>{WALLS.find(([w]) => w === c.wall)![1]}</td><td><Color hex={hex} name={colorName(hex, FRONT_SWATCHES)} /></td><td>{mm(c.w, c.h, c.d)}</td>{prices && <td>{price(priceOf(c, shop))}</td>}</tr>
          })}
          {prices && worktop != null && <tr><td /><td>Encimera</td><td /><td><Color hex={top.color} name={find(WORKTOPS, top.texture).name} /></td><td>{nf.format(top.t)} mm de grueso</td><td>{euros(worktop)}</td></tr>}
          {prices && room.openings.map((o) => o.price != null && <tr key={o.id}><td><b>{openCode.get(o.id)}</b></td><td>{o.type === 'door' ? 'Puerta' : 'Ventana'}</td><td>{WALL_NAME[o.wall]}</td><td><Color hex={o.color} name={colorName(o.color, FRONT_SWATCHES)} /></td><td>{mm(o.w, o.h)}</td><td>{euros(o.price)}</td></tr>)}
          {prices && shop.vat > 0 && <tr><td colSpan={5}>IVA del {nf.format(shop.vat)} %</td><td>{euros(budget(cabinets, room, top, shop).vat)}</td></tr>}
          {prices && <tr className="sumrow"><td colSpan={5}>Total del proyecto</td><td>{euros(total)}</td></tr>}</tbody>
        </table>
      </section>}

      {include.has('images') && <section>
        <h2>Imágenes 3D</h2>
        {VIEWS.slice(1).map(([key, caption]) => <Picture key={key} photo={photos.get(key)!} caption={caption} />)}
      </section>}

      {plans && lower && <section><h2>Planta de bajos y columnas</h2><Plan cabinets={cabinets} room={room} top={top} print={{ lower: true, upper: false }} /></section>}
      {plans && upper && <section><h2>Planta de altos</h2><Plan cabinets={cabinets} room={room} top={top} print={{ lower: false, upper: true }} /></section>}
      {plans && upper && lower && <section><h2>Planta completa</h2><Plan cabinets={cabinets} room={room} top={top} print={{ lower: true, upper: true }} /></section>}
      {include.has('walls') && views.length > 0 && <section>{views.map((v) => <WallElevation key={v.key + v.rot} view={v} cabinets={cabinets} room={room} top={top} />)}</section>}

      {include.has('services') && room.services.length > 0 && <>
        <section><h2>Instalaciones</h2><Plan cabinets={cabinets} room={room} top={top} print={{ lower: true, upper: false, services: true, dims: false }} /></section>
        <section>
          <h2>Puntos de instalación</h2>
          <table>
            <thead><tr><th>Código</th><th>Punto</th><th>Para</th><th>Dónde</th><th>Distancia</th><th>Altura</th></tr></thead>
            <tbody>{room.services.map((q) => <tr key={q.id}><td><b>{points.get(q.id)}</b></td><td>{SERVICES[q.type].name}</td><td>{q.note}</td><td>{q.wall === 'floor' ? 'Suelo' : WALL_NAME[q.wall]}</td>
              <td>{q.wall === 'floor' ? `${mm(q.x)} de la izquierda, ${mm(q.z)} del fondo` : `${mm(q.x)} ${q.wall === 'left' || q.wall === 'right' ? 'del fondo' : 'de la izquierda'}`}</td><td>{q.wall === 'floor' ? '' : mm(q.h)}</td></tr>)}</tbody>
          </table>
          <p className="caption">Propuesta para revisar con el instalador. No sustituye al proyecto eléctrico ni de fontanería.</p>
          {ELEVATIONS.filter((v) => hasServices(v, room)).map((v) => <WallElevation key={v.key + v.rot} view={v} cabinets={cabinets} room={room} top={top} services />)}
        </section>
      </>}

      {Object.keys(SECTIONS['Ficha de cada mueble']).some((k) => include.has(k as Section)) && all.map(({ c, parts, rows, hardware: hw }) => <CabinetPages key={c.id} c={c} code={code.get(c.id)!} parts={parts} rows={rows} hardware={hw} photos={photos} include={include} price={priceOf(c, shop)} />)}

      {include.has('cutting') && cabinets.length > 0 && <section><h2>Corte de tableros</h2><p className="caption">Cada pieza lleva el código del mueble y su número en el despiece.</p><CutPlan stocks={stocks} shop={shop} /></section>}

      {(material || hardwareTotal) && (
        <section>
          <h2>Material total</h2>
          {material && <><table>
            <thead><tr><th>Material</th><th>Color</th><th>Piezas</th><th>Superficie</th><th>Canto</th></tr></thead>
            <tbody>{[...boards.values()].sort((a, b) => a.material.localeCompare(b.material)).map((b) => (
              <tr key={b.material + b.color}><td>{b.material}</td><td><Color hex={b.color} name={colorName(b.color, BOARD_COLORS)} /></td><td>{b.pieces}</td><td>{nf.format(b.area)} m²</td><td>{b.edge ? `${nf.format(b.edge)} m` : 'No lleva'}</td></tr>
            ))}</tbody>
          </table>
          <p className="caption">Superficie neta de las piezas, sin contar desperdicio de corte.</p></>}
          {hardwareTotal && <><h3>Herrajes</h3><Hardware list={[...hardware].map(([name, qty]) => ({ name, qty }))} /></>}
        </section>
      )}
      {include.has('costs') && cabinets.length > 0 && <section><h2>Desglose de costes</h2><CostTable /></section>}
    </article>
  )
}

const Hardware = ({ list }: { list: { name: string; qty: number }[] }) => list.length
  ? <ul className="hw">{list.map((h) => <li key={h.name}><b>{Math.ceil(h.qty)}</b> {h.name}</li>)}</ul>
  : <p>Este mueble no lleva herrajes.</p>

function zoneText(z: Zone, h: number) {
  const opening = z.type === 'door' || z.type === 'fridge'
    ? z.hinge === 'up' ? 'elevable' : z.doors === 2 ? 'dos puertas' : `bisagra ${z.hinge === 'left' ? 'izquierda' : 'derecha'}` : ''
  const shelves = (z.type === 'door' || z.type === 'open') && z.shelves ? `${z.shelves} ${z.shelves === 1 ? 'balda' : 'baldas'}` : ''
  return [ZONE_LABEL[z.type], `${Math.round(h)} mm de alto`, opening, z.type === 'door' && z.glass ? 'de vidrio' : '', shelves].filter(Boolean).join(', ')
}

function CabinetPages({ c, code, parts, rows, hardware, photos, include, price: worth }: {
  price: number | null; c: Cabinet; code: string; parts: Part[]; rows: ReturnType<typeof cutList>; hardware: ReturnType<typeof hardwareList>; photos: Photos; include: Include
}) {
  const e = extents(c), heights = resolveZones(c), steps = assemblySteps(c, parts)
  const shot = (name: string) => photos.get(`${c.id}/${name}`)!
  const isDw = c.zones.some((z) => z.type === 'dishwasher')
  const extras = [
    c.equipment === 'sink' && 'Fregadero', c.equipment === 'hob' && 'Placa de cocción',
    c.fillerL && `regleta izquierda de ${nf.format(c.fillerL)} mm`, c.fillerR && `regleta derecha de ${nf.format(c.fillerR)} mm`,
    c.ret && `rincón en L con segundo lado de ${nf.format(c.ret)} mm a la ${c.blindSide === 'left' ? 'izquierda' : 'derecha'}`,
    c.blind && `parte ciega de ${nf.format(c.blind)} mm a la ${c.blindSide === 'left' ? 'izquierda' : 'derecha'}`,
    c.sideL && 'costado visto izquierdo', c.sideR && 'costado visto derecho', c.backPanel && 'trasera vista',
  ].filter(Boolean).join(', ')
  const area = rows.reduce((a, r) => a + (r.material.startsWith('Tablero') ? (r.qty * r.L * r.W) / 1e6 : 0), 0)
  const edge = rows.reduce((a, r) => a + r.edgeMm, 0) / 1000
  const specs: [string, ReactNode][] = [
    ...(include.has('prices') ? [['Precio', price(worth)] as [string, ReactNode]] : []),
    ['Tipo', KIND_LABEL[c.kind]],
    ['Cuerpo', `${mm(c.w, c.h, c.d)} (ancho × alto × fondo)`],
    ['Total ocupado', `${mm(e.w, e.h, e.d)}, con frentes${c.kind === 'wall' ? '' : ' y zócalo'}`],
    [c.kind === 'wall' ? 'Altura al suelo' : 'Zócalo', c.kind === 'wall' ? mm(c.elevation) : <Color key="z" hex={c.plinthColor} name={`${nf.format(c.plinth)} mm`} />],
    ['Ubicación', `${WALLS.find(([w]) => w === c.wall)![1]}, a ${nf.format(c.x)} mm ${c.wall === 'back' || c.wall === 'free' ? 'de la izquierda' : 'del fondo'}${c.wall === 'free' ? ` y ${nf.format(c.z)} mm del fondo, con el frente hacia ${FACING[c.rot]}` : ''}`],
    ['Frentes', <Color key="f" hex={c.frontColor} name={colorName(c.frontColor, FRONT_SWATCHES)} finish={c.frontFinish} />],
    ['Estilo', c.frontStyle === 'slab' ? 'Liso' : 'Enmarcado'],
    ['Interior', <Color key="i" hex={c.bodyColor} name={colorName(c.bodyColor, BOARD_COLORS)} finish={c.bodyFinish} />],
    ['Tirador', c.handle.type === 'none' ? 'Sin tirador' : <Color key="t" hex={c.handle.color} name={[HANDLE[c.handle.type] + (c.handle.type === 'bar' ? ` de ${nf.format(c.handle.length)} mm` : ''), colorName(c.handle.color, HANDLE_SWATCHES)?.toLowerCase()].filter(Boolean).join(', ')} />],
    ...(isDw ? [] : [
      ['Tableros', `Cuerpo de ${c.board} mm, frente de ${c.frontT} mm`],
      ['Trasera', c.backMode === 'none' ? 'Sin trasera' : `${c.backT} mm, ${c.backMode === 'groove' ? 'en ranura' : 'clavada'}`],
      ['Cierre superior', c.topMode === 'rails' ? 'Dos travesaños' : 'Tapa entera'],
      ['Unión', c.joint === 'confirmat' ? 'Confirmat' : 'Minifix y taco'],
    ] as [string, ReactNode][]),
    ['Huecos, de arriba abajo', <ol key="h">{c.zones.map((z, i) => <li key={z.id}>{zoneText(z, heights[i])}</li>)}</ol>],
    ...(extras ? [['Remates y equipo', capital(extras)] as [string, ReactNode]] : []),
  ]
  return (
    <section className={`${sizeOf(c) === TALL ? 'tall' : ''} ${c.kind === 'tall' ? 'column' : ''}`}>
      <h2>{code}. {c.name}</h2>
      {include.has('photos') && <div className="trio">
        <Picture photo={shot('closed')} caption="Cerrado" /><Picture photo={shot('open')} caption="Abierto" /><Picture photo={shot('inside')} caption="Sin frentes" />
      </div>}
      {include.has('specs') && <Specs rows={specs} />}
      {include.has('sheet') && <div className="sheet"><h3>Plano de {code}</h3><CabinetSheet c={c} /></div>}
      {include.has('exploded') && <><div className="exploded"><h3>Despiece de {code}</h3><Picture photo={shot('exploded')} caption="Los números corresponden a la lista de piezas." /></div>
      <table>
        <thead><tr><th>Nº</th><th>Pieza</th><th>Ud</th><th>Material</th><th>Canto</th><th>Largo × ancho × grueso</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.no}><td>{r.no}</td><td>{r.name}</td><td>{r.qty}</td><td>{r.material}</td><td>{r.edges}</td><td>{mm(r.L, r.W, r.T)}</td></tr>)}</tbody>
      </table>
      <p className="caption">{nf.format(area)} m² de tablero y {nf.format(edge)} m de canto. Medidas finales, sin descontar el grueso del canto.</p></>}
      {include.has('hardware') && <div className="keep"><h3>Herrajes de {code}</h3><Hardware list={hardware} /></div>}
      {include.has('build') && <><h3>Montaje de {code}</h3>
      <ol className="build">{steps.map((s, i) => (
        <li key={s.key}><Picture photo={shot(`step${i}`)} caption=""><b>{i + 1}. {s.title}.</b> {s.text}</Picture></li>
      ))}</ol></>}
    </section>
  )
}
