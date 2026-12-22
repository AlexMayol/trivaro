// Pieces that help to find and use the less obvious features: export menu, next steps, stills and comparison.
import type { RootState } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PerspectiveCamera } from 'three'
import { colorOf } from './Budget.tsx'
import { euros, extents, type Cabinet } from './model.ts'
import { takePanorama, takePhoto } from './photo.ts'
import { fileName, UNNAMED, type Project } from './project.ts'
import { KitchenScene } from './scenes.tsx'
import { codes } from './store.ts'
import { Studio, type Photo, type Shot } from './studio.tsx'
import { find, FLOORS, WALLS, WORKTOPS } from './textures.ts'
import { budget } from './workshop.ts'

/** Remembers in this browser which suggestions are no longer needed. */
const KEY = 'cocina-3d-vistas'
const readSeen = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
export function useSeen() {
  const [seen, setSeen] = useState(readSeen)
  const mark = (id: string) => setSeen((v) => { if (v.includes(id)) return v; const n = [...v, id]; try { localStorage.setItem(KEY, JSON.stringify(n)) } catch { /* private mode: only this visit */ } return n })
  return [seen, mark] as const
}

export interface Suggestion { id: string; title: string; text: string; action: string; run: () => void }
/** At most three things worth doing now. Each one goes away once it is done. */
export function NextSteps({ list, onHide }: { list: Suggestion[]; onHide: () => void }) {
  if (!list.length) return null
  return (
    <section className="next" aria-labelledby="next-title">
      <h2 id="next-title">Siguientes pasos</h2>
      <ul>{list.slice(0, 3).map((s) => <li key={s.id}><span><b>{s.title}</b> {s.text}</span><button onClick={s.run}>{s.action}</button></li>)}</ul>
      <button className="plain" onClick={onHide}>Ocultar sugerencias</button>
    </section>
  )
}

export function ExportMenu({ empty, items }: { empty: boolean; items: { label: string; hint: string; run: () => void; always?: boolean }[] }) {
  const menu = useRef<HTMLDivElement>(null!)
  return (
    <>
      <button className="more" popoverTarget="export-menu">Exportar</button>
      <div ref={menu} id="export-menu" popover="auto" className="menu">
        {items.map((i) => <button key={i.label} disabled={empty && !i.always} onClick={() => { menu.current.hidePopover(); i.run() }}><b>{i.label}</b><small>{i.hint}</small></button>)}
      </div>
    </>
  )
}

/** Takes a still of the scene on screen and shows it before saving. */
export function StillDialog({ kind, name, night, three, onClose }: { kind: 'photo' | 'panorama'; name: string; night: boolean; three: () => RootState | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null!)
  const [done, setDone] = useState(0)
  const [url, setUrl] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => { ref.current.showModal() }, [])
  useEffect(() => {
    let live = true, made = ''
    // The view may have just changed: give the scene time to settle
    const timer = setTimeout(async () => {
      try {
        const s = three()
        if (!s) throw new Error('No hay escena')
        const small = matchMedia('(pointer: coarse)').matches, backdrop = night ? '#1b2126' : '#d3dad9', progress = (n: number, of: number) => { if (live) setDone(n / of) }
        const blob = kind === 'photo'
          ? await takePhoto(s.gl, s.scene, s.camera as PerspectiveCamera, small ? 1600 : 2560, backdrop, progress)
          : await takePanorama(s.gl, s.scene, s.camera as PerspectiveCamera, small ? 2048 : 4096, backdrop, progress)
        s.invalidate()
        if (live) setUrl((made = URL.createObjectURL(blob)))
      } catch (e) { console.error(e); if (live) setError(true) }
    }, 700)
    return () => { live = false; clearTimeout(timer); if (made) URL.revokeObjectURL(made) }
  }, [kind, night, three])
  const title = kind === 'photo' ? 'Foto' : 'Panorámica 360°'
  return (
    <dialog ref={ref} className="still" onClose={onClose} aria-labelledby="still-title">
      <h2 id="still-title">{title}</h2>
      {error ? <p className="error" role="alert">No se ha podido crear la imagen. Cierra otras pestañas con gráficos y vuelve a probar.</p>
        : url ? <img src={url} alt={`${title} de ${name}`} />
          : <label>Calculando luces y sombras<progress max={1} value={done} /></label>}
      {kind === 'panorama' && url && <p className="hint">Ábrela en una aplicación de fotos que admita 360°, o en unas gafas, para mirar alrededor.</p>}
      <div className="row end actions">
        <button onClick={() => ref.current.close()}>Cerrar</button>
        {url && <a className="button primary" href={url} download={`${fileName(name)} ${kind === 'photo' ? 'foto' : '360'}.jpg`}>Guardar imagen</a>}
      </div>
    </dialog>
  )
}

const noop = () => {}
const size = (c: Cabinet) => `${c.w} × ${c.h} × ${c.d}`
/** What changed in each cabinet from a to b, matching them by id, which copies keep. */
export function differences(a: Project, b: Project): string[] {
  const [ca, cb] = [codes(a.cabinets), codes(b.cabinets)], out: string[] = []
  for (const c of a.cabinets) {
    const d = b.cabinets.find((o) => o.id === c.id), name = `${ca.get(c.id)} ${c.name}`
    if (!d) { out.push(`${name}: ya no está`); continue }
    const parts = [
      c.name !== d.name && `ahora se llama ${d.name}`, size(c) !== size(d) && `mide ${size(d)} en vez de ${size(c)}`,
      c.frontColor !== d.frontColor && `frentes en ${colorOf(d.frontColor).toLowerCase()} en vez de ${colorOf(c.frontColor).toLowerCase()}`,
      (c.wall !== d.wall || c.x !== d.x || (c.wall === 'free' && c.z !== d.z)) && 'cambia de sitio',
      c.handle.type !== d.handle.type && 'cambia de tirador', JSON.stringify(c.zones) !== JSON.stringify(d.zones) && 'cambia el interior', c.price !== d.price && 'cambia de precio',
    ].filter(Boolean)
    if (parts.length) out.push(`${name}: ${parts.join(', ')}`)
  }
  for (const d of b.cabinets) if (!a.cabinets.some((c) => c.id === d.id)) out.push(`${cb.get(d.id)} ${d.name}: es nuevo`)
  return out
}

export function CompareDialog({ a, b, onClose }: { a: Project; b: Project; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null!)
  useEffect(() => { ref.current.showModal() }, [])
  const [photos, setPhotos] = useState<Record<string, Photo>>({})
  const [ready, setReady] = useState(false)
  const shots = useMemo(() => [a, b].map((p, i): Shot => {
    const [w, d, h] = [p.room.w / 2000, p.room.d / 2000, p.room.h / 1000]
    return {
      key: String(i), size: [900, 640], dpr: 1.5, light: { size: Math.max(p.room.w, p.room.d) * 0.00085, fill: 0.55 },
      view: { from: [0.24, 0.26, 1], fit: [-w, w].flatMap((x) => [-d, d].flatMap((z) => [0, h].map((y): [number, number, number] => [x, y, z]))) },
      node: <KitchenScene key={i} cabinets={p.cabinets} room={p.room} top={p.top} selected={null} open={false} showTop showWall instant onSelect={noop} onOpen={noop} onMove={noop} />,
    }
  }), [a, b])
  const urls = useRef<string[]>([])
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])
  const [take, finish] = useMemo(() => [(k: string, p: Photo) => { urls.current.push(p.url); setPhotos((v) => ({ ...v, [k]: p })) }, () => setReady(true)], [])
  const facts = [a, b].map((p) => ({
    Total: euros(budget(p.cabinets, p.room, p.top, p.shop).total), Muebles: String(p.cabinets.length),
    'Metros de bajos': `${new Intl.NumberFormat('es', { maximumFractionDigits: 2 }).format(p.cabinets.filter((c) => c.kind === 'base').reduce((s, c) => s + extents(c).w, 0) / 1000)} m`,
    Encimera: find(WORKTOPS, p.top.texture).name, Paredes: find(WALLS, p.room.wallTexture).name, Suelo: find(FLOORS, p.room.floorTexture).name, Estancia: `${p.room.w} × ${p.room.d} mm`,
  }))
  const changes = differences(a, b)
  return (
    <dialog ref={ref} className="compare" onClose={onClose} aria-labelledby="compare-title">
      <h2 id="compare-title">Comparar proyectos</h2>
      {!ready && <Studio shots={shots} onPhoto={take} onDone={finish} />}
      <div className="scroll">
        <table>
          <thead><tr><th /><th>{a.name || UNNAMED}</th><th>{b.name || UNNAMED}</th></tr></thead>
          <tbody>
            <tr><td />{[0, 1].map((i) => <td key={i}>{photos[i] ? <img src={photos[i].url} alt={`Vista de ${[a, b][i].name || UNNAMED}`} /> : <div className="blank" />}</td>)}</tr>
            {(Object.keys(facts[0]) as (keyof (typeof facts)[0])[]).map((k) => <tr key={k} className={facts[0][k] === facts[1][k] ? '' : 'on'}><td>{k}</td><td>{facts[0][k]}</td><td>{facts[1][k]}</td></tr>)}
          </tbody>
        </table>
      </div>
      <h3>Qué cambia en los muebles</h3>
      {changes.length ? <ul className="changes">{changes.slice(0, 60).map((c) => <li key={c}>{c}</li>)}{changes.length > 60 && <li>Y {changes.length - 60} cambios más</li>}</ul> : <p className="hint">Los muebles son iguales.</p>}
      <div className="row end actions"><button onClick={() => ref.current.close()}>Cerrar</button></div>
    </dialog>
  )
}
