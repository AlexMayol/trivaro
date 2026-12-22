import { useState } from 'react'
import { FRONT_SWATCHES, HANDLE_SWATCHES, KIND_LABEL, ZONE_LABEL, zone } from './catalog.ts'
import { Check, Materials, Num, Pick, Price, Section, Swatches } from './fields.tsx'
import { SERVICES } from './services.ts'
import { costOf, topPrice } from './workshop.ts'
import { extents, findSlot, resolveZones, type Cabinet, type Finish, type Opening, type Room, type RoomWall, type Service, type ServiceType, type Rot, type Wall, type Zone, type ZoneType } from './model.ts'
import { useStore } from './store.ts'
import { FLOORS, WALLS as WALL_MATERIALS, WORKTOPS } from './textures.ts'

export const WALLS: [Wall, string][] = [['back', 'Pared del fondo'], ['left', 'Pared izquierda'], ['right', 'Pared derecha'], ['free', 'Isla (libre)']]
const FINISHES: [Finish, string][] = [['matte', 'Mate'], ['gloss', 'Brillo'], ['wood', 'Madera']]
export const LIMITS = { base: { h: [300, 1000], d: [250, 900] }, wall: { h: [200, 1400], d: [200, 600] }, tall: { h: [1200, 2700], d: [250, 900] } } as const

export function Inspector({ c }: { c: Cabinet }) {
  const { patch, applyFinish, cabinets, room, top, shop } = useStore()
  const set = (p: Partial<Cabinet>) => patch(c.id, p)
  const lim = LIMITS[c.kind]
  const e = extents(c)
  const isDw = c.zones.some((z) => z.type === 'dishwasher')
  return (
    <>
      <div className="field wide">
        <label htmlFor="cab-name">Nombre</label>
        <input id="cab-name" value={c.name} maxLength={60} onChange={(ev) => set({ name: ev.target.value })} />
      </div>
      <div className="wide"><Price value={c.price} auto={shop.auto ? costOf(c, shop).price : null} onChange={(price) => set({ price })} /></div>

      <Section title="Medidas">
        <div className="grid3">
          <Num label="Ancho" value={c.w} min={c.ret ? c.d + c.frontT + 150 : Math.max(150, c.blind + 150)} max={2400} onChange={(w) => set({ w: w! })} />
          <Num label="Alto" value={c.h} min={lim.h[0]} max={lim.h[1]} onChange={(h) => set({ h: h! })} />
          <Num label="Fondo" value={c.d} min={lim.d[0]} max={lim.d[1]} onChange={(d) => set({ d: d! })} />
          {c.ret > 0 && <Num label="Segundo lado" value={c.ret} min={c.d + c.frontT + 150} max={2000} onChange={(ret) => set({ ret: ret! })} />}
          {c.kind === 'wall'
            ? <Num label="Altura al suelo" value={c.elevation} min={0} max={2600} onChange={(v) => set({ elevation: v! })} />
            : <Num label="Zócalo" value={c.plinth} min={0} max={300} onChange={(v) => set({ plinth: v! })} />}
        </div>
        <p className="hint">Ocupa {Math.round(e.w)} × {Math.round(e.h)} × {Math.round(e.d)} mm con frentes{c.kind === 'wall' ? '' : ' y zócalo'}{c.kind === 'base' ? `; ${Math.round(e.h + top.t)} mm de alto con encimera` : ''}.</p>
      </Section>

      <Section title="Frentes e interior">
        {c.ret > 0 ? <div className="grid2">
          <Num label="Baldas en L" value={c.zones[0].shelves} max={6} unit="ud" onChange={(v) => set({ zones: [{ ...c.zones[0], shelves: Math.round(v!) }] })} />
          <Pick label="El segundo lado va a la" value={c.blindSide} options={[['left', 'Izquierda'], ['right', 'Derecha']]} onChange={(blindSide) => set({ blindSide })} />
        </div> : <Zones c={c} set={set} />}
      </Section>

      <Section title="Acabados">
        <Swatches label="Frentes" color={c.frontColor} finish={c.frontFinish} options={FRONT_SWATCHES} onChange={(frontColor, f) => set(f ? { frontColor, frontFinish: f } : { frontColor })} />
        <div className="grid2">
          <Pick label="Acabado del frente" value={c.frontFinish} options={FINISHES} onChange={(frontFinish) => set({ frontFinish })} />
          <Pick label="Estilo" value={c.frontStyle} options={[['slab', 'Liso'], ['shaker', 'Enmarcado']]} onChange={(frontStyle) => set({ frontStyle })} />
        </div>
        <Swatches label="Tirador" color={c.handle.color} options={HANDLE_SWATCHES} onChange={(color) => set({ handle: { ...c.handle, color } })} />
        <div className="grid2">
          <Pick label="Tipo de tirador" value={c.handle.type} options={[['bar', 'Barra'], ['knob', 'Pomo'], ['cup', 'Concha'], ['gola', 'Perfil gola'], ['none', 'Sin tirador']]} onChange={(type) => set({ handle: { ...c.handle, type } })} />
          {c.handle.type === 'bar' && <Num label="Largo" value={c.handle.length} min={60} max={1200} onChange={(length) => set({ handle: { ...c.handle, length: length! } })} />}
        </div>
        <Swatches label="Interior" color={c.bodyColor} finish={c.bodyFinish} options={[{ name: 'Blanco', color: '#efeeea', finish: 'matte' }, ...FRONT_SWATCHES.slice(1)]} onChange={(bodyColor, f) => set(f ? { bodyColor, bodyFinish: f } : { bodyColor })} />
        {c.kind !== 'wall' && <Swatches label="Zócalo" color={c.plinthColor} options={[{ name: 'Verde sombra', color: '#2c3a34' }, { name: 'Acero', color: '#a9adaf' }, { name: 'Negro', color: '#222325' }, { name: 'Blanco', color: '#ebe8e0' }]} onChange={(plinthColor) => set({ plinthColor })} />}
        <div className="row">
          <button onClick={() => applyFinish(c, true)}>Aplicar a {c.kind === 'base' ? 'bajos' : c.kind === 'wall' ? 'altos' : 'columnas'}</button>
          <button onClick={() => applyFinish(c, false)}>Aplicar a todos</button>
        </div>
      </Section>

      <Section title="Posición">
        <div className="grid2">
          <Pick label="Ubicación" value={c.wall} options={WALLS} onChange={(wall) => {
            const next = { ...c, wall }
            set({ wall, ...(findSlot(cabinets, next, room) ?? {}) })
          }} />
          <Num label={c.wall === 'back' || c.wall === 'free' ? 'Desde la izquierda' : 'Desde el fondo'} value={c.x} min={0} max={20000} onChange={(x) => set({ x: x! })} />
          {c.wall === 'free' && <>
            <Num label="Desde el fondo" value={c.z} min={0} max={20000} onChange={(z) => set({ z: z! })} />
            <Pick label="Frente hacia" value={String(c.rot) as '0'} options={[['0', 'La entrada'], ['180', 'El fondo'], ['270', 'La izquierda'], ['90', 'La derecha']] as [string, string][] as ['0', string][]} onChange={(r) => set({ rot: Number(r) as Rot })} />
          </>}
        </div>
      </Section>

      {!isDw && !c.ret && <Section title="Construcción" open={false}>
        <div className="grid2">
          <Pick label="Tablero del cuerpo" value={String(c.board)} options={['16', '18', '19', '22'].map((v) => [v, `${v} mm`] as [string, string])} onChange={(v) => set({ board: Number(v) })} />
          <Pick label="Tablero del frente" value={String(c.frontT)} options={['16', '18', '19', '22'].map((v) => [v, `${v} mm`] as [string, string])} onChange={(v) => set({ frontT: Number(v) })} />
          <Pick label="Trasera" value={c.backMode} options={[['groove', 'En ranura'], ['nailed', 'Clavada'], ['none', 'Sin trasera']]} onChange={(backMode) => set({ backMode })} />
          {c.backMode !== 'none' && <Pick label="Grueso de trasera" value={String(c.backT)} options={['3', '5', '8', '10'].map((v) => [v, `${v} mm`] as [string, string])} onChange={(v) => set({ backT: Number(v) })} />}
          <Pick label="Cierre superior" value={c.topMode} options={[['rails', 'Dos travesaños'], ['panel', 'Tapa entera']]} onChange={(topMode) => set({ topMode })} />
          <Pick label="Unión" value={c.joint} options={[['confirmat', 'Confirmat'], ['minifix', 'Minifix y taco']]} onChange={(joint) => set({ joint })} />
        </div>
      </Section>}

      {!c.ret && <Section title="Remates y equipamiento" open={false}>
        {c.kind === 'base' && <Pick label="Sobre la encimera" value={c.equipment} options={[['none', 'Nada'], ['sink', 'Fregadero'], ['hob', 'Placa de cocción']]} onChange={(equipment) => set({ equipment })} />}
        <div className="grid2">
          <Num label="Regleta izquierda" value={c.fillerL} max={200} onChange={(v) => set({ fillerL: v! })} />
          <Num label="Regleta derecha" value={c.fillerR} max={200} onChange={(v) => set({ fillerR: v! })} />
          <Num label="Parte ciega (rincón)" value={c.blind} max={Math.max(0, c.w - 150)} onChange={(v) => set({ blind: v! })} />
          {c.blind > 0 && <Pick label="Lado ciego" value={c.blindSide} options={[['left', 'Izquierda'], ['right', 'Derecha']]} onChange={(blindSide) => set({ blindSide })} />}
        </div>
        <Check label="Costado visto izquierdo" value={c.sideL} onChange={(sideL) => set({ sideL })} />
        <Check label="Costado visto derecho" value={c.sideR} onChange={(sideR) => set({ sideR })} />
        <Check label="Trasera vista" value={c.backPanel} onChange={(backPanel) => set({ backPanel })} />
      </Section>}
    </>
  )
}

function Zones({ c, set }: { c: Cabinet; set: (p: Partial<Cabinet>) => void }) {
  const [sel, setSel] = useState(0)
  const i = Math.min(sel, c.zones.length - 1)
  const z = c.zones[i]
  const heights = resolveZones(c)
  const isDw = c.zones.some((q) => q.type === 'dishwasher')
  const edit = (p: Partial<Zone>) => set({ zones: c.zones.map((q, j) => (j === i ? { ...q, ...p } : q)) })
  const swap = (j: number) => {
    const zones = [...c.zones]
    ;[zones[i], zones[j]] = [zones[j], zones[i]]
    set({ zones })
    setSel(j)
  }
  const types = (Object.keys(ZONE_LABEL) as ZoneType[]).filter((t) =>
    t === z.type
    || (t === 'dishwasher' ? c.kind === 'base' && c.zones.length === 1
      : t === 'hood' ? c.kind === 'wall'
        : t === 'pullout' || t === 'bins' ? c.kind !== 'wall'
        : t === 'fridge' ? c.kind !== 'wall'
          : t === 'oven' ? c.kind !== 'wall' : true))
  const free = c.h - c.zones.reduce((s, q) => s + (q.h ?? 60), 0)
  const mismatch = c.zones.every((q) => q.h != null) ? free !== 0 : free < 0
  return (
    <div className="zones">
      <Elevation c={c} heights={heights} sel={i} onSel={setSel} />
      <div className="zone-form">
        <Pick label={`Hueco ${i + 1} de ${c.zones.length}`} value={z.type} options={types.map((t) => [t, ZONE_LABEL[t]] as const)} onChange={(type) => edit({ type, ...(type === 'hood' ? { h: z.h ?? 110 } : {}) })} />
        <Num label="Alto del hueco" optional value={z.h} min={60} max={c.h} placeholder={`auto, ${Math.round(heights[i])}`} onChange={(h) => edit({ h })} />
        {(z.type === 'door' || z.type === 'fridge') && (
          <Pick label="Apertura" value={z.hinge === 'up' ? 'up' : z.doors === 2 ? 'two' : z.hinge}
            options={[['left', 'Bisagra izquierda'], ['right', 'Bisagra derecha'], ['two', 'Dos puertas'], ...(z.type === 'door' ? [['up', 'Elevable'] as const] : [])] as [string, string][]}
            onChange={(v) => edit(v === 'two' ? { doors: 2, hinge: 'left' } : { doors: 1, hinge: v as Zone['hinge'] })} />
        )}
        {(z.type === 'door' || z.type === 'open') && <Num label="Baldas regulables" value={z.shelves} max={12} unit="ud" onChange={(v) => edit({ shelves: Math.round(v!) })} />}
        {z.type === 'door' && <Check label="Puerta de vidrio" value={z.glass} onChange={(glass) => edit({ glass })} />}
        <div className="row">
          <button disabled={isDw || c.zones.length >= 8} onClick={() => { set({ zones: [...c.zones.slice(0, i + 1), zone('drawer'), ...c.zones.slice(i + 1)] }); setSel(i + 1) }}>Añadir hueco</button>
          <button disabled={i === 0} aria-label="Subir hueco" onClick={() => swap(i - 1)}>↑</button>
          <button disabled={i === c.zones.length - 1} aria-label="Bajar hueco" onClick={() => swap(i + 1)}>↓</button>
          <button disabled={c.zones.length === 1} onClick={() => set({ zones: c.zones.filter((_, j) => j !== i) })}>Quitar</button>
        </div>
      </div>
      {mismatch && <p className="hint warn">Los altos fijados no suman {c.h} mm. Se reparten en proporción; deja uno vacío para que tome el resto.</p>}
    </div>
  )
}

/** Clickable front drawing of the cabinet. */
function Elevation({ c, heights, sel, onSel }: { c: Cabinet; heights: number[]; sel: number; onSel: (i: number) => void }) {
  const legs = c.kind === 'wall' ? 0 : c.plinth
  const total = c.h + legs
  const pad = Math.max(c.w, total) * 0.17
  const fs = Math.max(c.w, total) * 0.09
  const x0 = c.blindSide === 'left' ? c.blind : 0
  const fw = c.w - c.blind
  let y = 0
  return (
    <svg className="elevation" viewBox={`${-pad} ${-10} ${c.w + pad + 20} ${total + pad + 10}`} aria-label="Alzado del mueble">
      <rect width={c.w} height={c.h} fill={c.bodyColor} stroke="#1c2829" strokeWidth={fs * 0.12} />
      {legs > 0 && <rect x={0} y={c.h} width={c.w} height={legs} fill={c.plinthColor} />}
      {c.blind > 0 && <rect x={c.blindSide === 'left' ? 0 : fw} width={c.blind} height={c.h} fill={c.frontColor} fillOpacity={0.55} />}
      {c.zones.map((z, i) => {
        const h = heights[i], top = y
        y += h
        const m = Math.max(4, fs * 0.12)
        const appliance = z.type === 'oven' || z.type === 'microwave' || z.type === 'hood'
        const n = (z.type === 'door' || z.type === 'fridge') && z.hinge !== 'up' ? z.doors : 1
        const line = { stroke: '#fff', strokeOpacity: 0.75, strokeWidth: fs * 0.09, fill: 'none' }
        return (
          <g key={z.id} className="zone" role="button" tabIndex={0} aria-label={`Hueco ${i + 1}: ${ZONE_LABEL[z.type]}`} aria-pressed={i === sel}
            onClick={() => onSel(i)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSel(i) } }}>
            {Array.from({ length: n }, (_, j) => {
              const w = fw / n, x = x0 + j * w
              const left = n === 2 ? j === 0 : z.hinge === 'left'
              return (
                <g key={j}>
                  <rect x={x + m} y={top + m} width={w - 2 * m} height={h - 2 * m} fill={z.type === 'open' ? '#5b534b' : appliance ? '#2a2d30' : c.frontColor} fillOpacity={z.type === 'open' ? 0.35 : z.glass && z.type === 'door' ? 0.4 : 1} />
                  {(z.type === 'door' || z.type === 'fridge') && <path {...line} strokeDasharray={`${fs * 0.5} ${fs * 0.3}`} style={{ mixBlendMode: 'difference' }}
                    d={z.hinge === 'up' && n === 1 ? `M${x + m} ${top + h - m}L${x + w / 2} ${top + m}L${x + w - m} ${top + h - m}` : left ? `M${x + w - m} ${top + m}L${x + m} ${top + h / 2}L${x + w - m} ${top + h - m}` : `M${x + m} ${top + m}L${x + w - m} ${top + h / 2}L${x + m} ${top + h - m}`} />}
                </g>
              )
            })}
            {(z.type === 'open' || z.type === 'door') && Array.from({ length: z.shelves }, (_, k) => <path key={k} d={`M${x0 + m} ${top + ((k + 1) * h) / (z.shelves + 1)}H${x0 + fw - m}`} stroke={z.type === 'open' ? '#fff' : '#8b9998'} strokeOpacity={z.type === 'open' ? 1 : 0.5} strokeWidth={fs * 0.12} />)}
            {i === sel && <rect x={x0 + m / 2} y={top + m / 2} width={fw - m} height={h - m} fill="none" stroke="#2456c4" strokeWidth={fs * 0.28} />}
            <text x={-fs * 0.5} y={top + h / 2} fontSize={fs} textAnchor="middle" transform={`rotate(-90 ${-fs * 0.5} ${top + h / 2})`} fill="#2456c4">{Math.round(h)}</text>
          </g>
        )
      })}
      <text x={c.w / 2} y={total + fs * 1.5} fontSize={fs} textAnchor="middle" fill="#2456c4">{c.w}</text>
    </svg>
  )
}

export function RoomForm() {
  const { cabinets, room, top, shop, setRoom, setTop, reset } = useStore()
  return (
    <>
      <p className="hint">Selecciona un mueble para configurarlo. Aquí ajustas lo común a toda la cocina.</p>
      <Section title="Estancia">
        <div className="grid3">
          <Num label="Ancho" value={room.w} min={1000} max={15000} onChange={(w) => setRoom({ w: w! })} />
          <Num label="Fondo" value={room.d} min={1000} max={15000} onChange={(d) => setRoom({ d: d! })} />
          <Num label="Alto" value={room.h} min={2000} max={5000} onChange={(h) => setRoom({ h: h! })} />
        </div>
        <Check label="Cerrar la entrada con una pared" value={room.front} onChange={(front) => setRoom({ front })} />
      </Section>
      <Section title="Paredes" open={false}>
        <Materials label="Material" list={WALL_MATERIALS} value={room.wallTexture} color={room.wallColor} onChange={(wallTexture, wallColor) => setRoom({ wallTexture, wallColor })}
          tints={[{ name: 'Cal', color: '#e9e8e3' }, { name: 'Gris perla', color: '#cfd3d2' }, { name: 'Salvia claro', color: '#cdd4c6' }, { name: 'Azul humo', color: '#a9b7c2' }, { name: 'Arcilla', color: '#c9a58f' }, { name: 'Verde bosque', color: '#4c6658' }]} />
      </Section>
      <Section title="Suelo" open={false}>
        <Materials label="Material" list={FLOORS} value={room.floorTexture} color={room.floorColor} onChange={(floorTexture, floorColor) => setRoom({ floorTexture, floorColor })}
          tints={[{ name: 'Claro', color: '#dedad1' }, { name: 'Arena', color: '#cbb796' }, { name: 'Barro', color: '#b98b6d' }, { name: 'Gris', color: '#9b9d9b' }, { name: 'Pizarra', color: '#5d6364' }]} />
      </Section>
      <Section title="Encimera" open={false}>
        <Materials label="Material" list={WORKTOPS} value={top.texture} color={top.color} onChange={(texture, color) => setTop({ texture, color })} />
        <div className="grid3">
          <Num label="Grueso" value={top.t} min={8} max={100} onChange={(t) => setTop({ t: t! })} />
          <Num label="Vuelo frontal" value={top.overhang} min={0} max={400} onChange={(v) => setTop({ overhang: v! })} />
          <Num label="Alto del aplacado" value={top.splash} min={0} max={1500} onChange={(v) => setTop({ splash: v! })} />
        </div>
        <Price value={top.price} auto={shop.auto ? topPrice(cabinets, room, { ...top, price: null }, shop) : null} onChange={(price) => setTop({ price })} />
      </Section>
      <button onClick={reset}>Volver a la cocina de ejemplo</button>
      <p className="hint">Puedes deshacer este cambio.</p>
    </>
  )
}

const ROOM_WALLS: [RoomWall, string][] = [['back', 'Pared del fondo'], ['left', 'Pared izquierda'], ['right', 'Pared derecha'], ['front', 'Pared de entrada']]

export function OpeningForm({ o }: { o: Opening }) {
  const { room, patchOpening } = useStore()
  const set = (p: Partial<Opening>) => patchOpening(o.id, p)
  const door = o.type === 'door'
  return (
    <>
      <div className="wide"><Price value={o.price} onChange={(price) => set({ price })} /></div>
      <Section title="Medidas">
        <div className="grid3">
          <Num label="Ancho" value={o.w} min={door ? 500 : 300} max={door ? 2400 : 4000} onChange={(w) => set({ w: w! })} />
          <Num label="Alto" value={o.h} min={door ? 1800 : 200} max={door ? 2700 : 2500} onChange={(h) => set({ h: h! })} />
          {!door && <Num label="Antepecho" value={o.sill} min={0} max={2300} onChange={(sill) => set({ sill: sill! })} />}
        </div>
        <p className="hint">Medidas del hueco en la pared, marco incluido.</p>
      </Section>
      <Section title="Posición">
        <div className="grid2">
          <Pick label="Pared" value={o.wall} options={ROOM_WALLS} onChange={(wall) => set({ wall })} />
          <Num label={o.wall === 'back' || o.wall === 'front' ? 'Desde la izquierda' : 'Desde el fondo'} value={o.x} max={20000} onChange={(x) => set({ x: x! })} />
        </div>
        {o.wall === 'front' && !room.front && <p className="hint warn">La entrada está abierta, así que no se ve. Ciérrala con una pared en los ajustes de la estancia.</p>}
      </Section>
      <Section title="Apertura">
        <div className="grid2">
          <Pick label="Hojas" value={o.leaves === 2 ? 'two' : o.hinge} options={[['left', 'Bisagra izquierda'], ['right', 'Bisagra derecha'], ['two', 'Dos hojas']]}
            onChange={(v) => set(v === 'two' ? { leaves: 2 } : { leaves: 1, hinge: v })} />
          {door && <Pick label="Abre hacia" value={o.swing} options={[['in', 'Dentro'], ['out', 'Fuera']]} onChange={(swing) => set({ swing })} />}
        </div>
        {door && <Check label="Acristalada" value={o.glass} onChange={(glass) => set({ glass })} />}
      </Section>
      <Section title="Acabado">
        <Swatches label="Marco y hojas" color={o.color} finish={o.finish} options={[{ name: 'Blanco', color: '#f4f3ef', finish: 'matte' }, ...FRONT_SWATCHES.slice(1)]} onChange={(color, finish) => set(finish ? { color, finish } : { color })} />
      </Section>
    </>
  )
}

export const describeOpening = (o: Opening, room: Room) =>
  `${o.type === 'door' ? 'Puerta' : 'Ventana'}, ${o.w} × ${o.h}${o.wall === 'front' && !room.front ? ', oculta' : ''}`

export const describe = (c: Cabinet) => `${KIND_LABEL[c.kind]}, ${c.w} × ${c.h} × ${c.d}`

/** One water, power or extraction point. */
export function ServiceForm({ s }: { s: Service }) {
  const { room, patchService } = useStore()
  const set = (p: Partial<Service>) => patchService(s.id, p)
  const floor = s.wall === 'floor'
  return (
    <Section title="Punto de instalación">
      <div className="grid2">
        <Pick label="Tipo" value={s.type} options={(Object.keys(SERVICES) as ServiceType[]).map((t) => [t, SERVICES[t].name] as const)} onChange={(type) => set({ type })} />
        <Pick label="Dónde" value={s.wall} options={[...ROOM_WALLS, ['floor', 'En el suelo']] as [Service['wall'], string][]} onChange={(wall) => set({ wall, ...(wall === 'floor' ? { h: 0 } : floor ? { h: 500 } : {}) })} />
        <Num label={s.wall === 'left' || s.wall === 'right' ? 'Desde el fondo' : 'Desde la izquierda'} value={s.x} max={20000} onChange={(x) => set({ x: x! })} />
        {floor ? <Num label="Desde el fondo" value={s.z} max={20000} onChange={(z) => set({ z: z! })} /> : <Num label="Altura al suelo" value={s.h} max={room.h} onChange={(h) => set({ h: h! })} />}
      </div>
      <div className="field"><label htmlFor="service-note">Para qué es</label><input id="service-note" value={s.note} maxLength={60} onChange={(e) => set({ note: e.target.value })} /></div>
      <p className="hint">Es una propuesta para hablarla con el instalador. No sustituye al proyecto eléctrico ni de fontanería.</p>
    </Section>
  )
}
