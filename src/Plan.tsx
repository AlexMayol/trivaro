// Top view with dimensions. One SVG user unit is one millimetre.
import { useEffect, useMemo, useRef, useState } from 'react'
import { buildParts, doorSwings, equipmentRect, extents, floorRects, footprint, openingCodes, openingOrigin, origin, toRoom, WALL_T, wallLength, worktopRuns, type Cabinet, type Opening, type Rect, type Room, type RoomWall, type Service, type Worktop } from './model.ts'
import { serviceCodes, servicePlace, SERVICES } from './services.ts'
import { codes, snapMove, snapOpening } from './store.ts'

const WALL = WALL_T
const INK = '#1c2829', BLUE = '#2456c4', MUTED = '#6d7b7c'

export function Dim({ a, b, axis, at, text, color = BLUE, size = 82 }: { a: number; b: number; axis: 'x' | 'y'; at: number; text?: string; color?: string; size?: number }) {
  if (Math.abs(b - a) < 1) return null
  const m = (a + b) / 2
  const label = text ?? String(Math.round(b - a))
  // Narrow gaps get their figure outside the line
  const fits = b - a > label.length * size * 0.5
  const tick = (v: number) => (axis === 'x' ? `M${v - 22} ${at + 22}L${v + 22} ${at - 22}M${v} ${at - 38}V${at + 38}` : `M${at - 22} ${v + 22}L${at + 22} ${v - 22}M${at - 38} ${v}H${at + 38}`)
  return (
    <g stroke={color} fill="none" strokeWidth={5}>
      <path d={axis === 'x' ? `M${a} ${at}H${b}` : `M${at} ${a}V${b}`} />
      <path d={tick(a) + tick(b)} strokeWidth={8} />
      <text
        transform={axis === 'x' ? `translate(${m} ${at - (fits ? 24 : 58)})` : `translate(${at - (fits ? 24 : 58)} ${m}) rotate(-90)`}
        fontSize={fits ? size : size * 0.8} textAnchor="middle" fill={color} stroke="#fff" strokeWidth={14} paintOrder="stroke" fontWeight={500}
      >{label}</text>
    </g>
  )
}

export type Span = [start: number, end: number, code: string]

/** Dimension chain with every start and end along a wall, gaps included. */
export function Chain({ spans, len, axis, at }: { spans: Span[]; len: number; axis: 'x' | 'y'; at: number }) {
  const cuts = [...new Set([0, len, ...spans.flatMap(([s, e]) => [s, e])].map(Math.round))].filter((v) => v >= 0 && v <= len).sort((a, b) => a - b)
  return cuts.slice(1).map((b, i) => {
    const a = cuts[i]
    const used = spans.find(([s, e]) => s < b - 1 && e > a + 1)
    return <Dim key={a} a={a} b={b} axis={axis} at={at} text={used ? `${used[2]}  ${b - a}` : undefined} color={used ? BLUE : MUTED} />
  })
}

/** Largest usual drawing scale (1:n) at which w × h mm fits in a box of paper mm. */
export const scaleFor = (w: number, h: number, maxW: number, maxH: number) =>
  [5, 10, 15, 20, 25, 30, 40, 50, 75, 100].find((n) => w / n <= maxW && h / n <= maxH) ?? 200

const noop = () => {}
/** The second leg of an L also takes up the wall it runs along. */
export const touches = (f: Rect, wall: Cabinet['wall'], room: Room) => (wall === 'left' ? f.x0 < 5 : wall === 'right' ? f.x1 > room.w - 5 : wall === 'back' && f.z0 < 5)

export function Plan({ cabinets, room, top, selected = null, onSelect = noop, onOpen = noop, onMove = noop, onMoveOpening = noop, onMoveService = noop, print }: {
  cabinets: Cabinet[]; room: Room; top: Worktop; selected?: string | null
  onSelect?: (id: string | null) => void; onOpen?: (id: string) => void; onMove?: (id: string, x: number, z: number) => void
  onMoveOpening?: (id: string, x: number) => void; onMoveService?: (id: string, p: { x: number; z?: number }) => void
  print?: { lower: boolean; upper: boolean; services?: boolean; dims?: boolean } // drawing to scale on paper, without controls
}) {
  const svg = useRef<SVGSVGElement>(null!)
  const [layers, setLayers] = useState({ lower: true, upper: true, dims: true, swings: true, services: !print, ...print })
  const hasRight = cabinets.some((c) => c.wall === 'right') || room.openings.some((o) => o.wall === 'right')
  const home = useMemo(() => (print ? { x: -800, y: -900, w: room.w + 800 + (hasRight ? 500 : 200), h: room.d + 1100 + (room.front ? 200 : 0) } : { x: -880, y: -1180, w: room.w + 880 + (hasRight ? 760 : 260), h: room.d + 1530 + (room.front ? 200 : 0) }), [room.w, room.d, room.front, hasRight, !print])
  const [box, setBox] = useState(home)
  useEffect(() => setBox(home), [home])
  const drag = useRef<{ id: string | null; px: number; py: number; x: number; z: number; tap?: { id: string | null; x: number; y: number } } | null>(null)
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const code = useMemo(() => new Map([...codes(cabinets), ...openingCodes(room.openings), ...serviceCodes(room.services)]), [cabinets, room.openings, room.services])

  const local = (e: { clientX: number; clientY: number }) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current.getScreenCTM()!.inverse())

  // React attaches wheel listeners as passive, so zoom needs a native one
  useEffect(() => {
    if (print) return
    const el = svg.current
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = local(e)
      const k = Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.004)
      setBox((b) => {
        const w = Math.min(Math.max(b.w * k, 800), 40000), r = w / b.w
        return { x: p.x - (p.x - b.x) * r, y: p.y - (p.y - b.y) * r, w, h: b.h * r }
      })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [print])

  const down = (e: React.PointerEvent, c: { id: string; x: number; z?: number } | null) => {
    if (e.button) return
    e.stopPropagation()
    svg.current.setPointerCapture(e.pointerId)
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (fingers.current.size > 1) { drag.current = null; return } // second finger: pinch
    const p = local(e)
    // With a finger, only the selected piece moves; anything else pans, so scrolling never drags furniture
    const grab = c && (e.pointerType !== 'touch' || c.id === selected) ? c : null
    drag.current = {
      id: grab?.id ?? null, px: p.x, py: p.y, x: grab?.x ?? 0, z: grab?.z ?? 0,
      tap: grab ? undefined : { id: c?.id ?? null, x: e.clientX, y: e.clientY },
    }
    if (grab) onSelect(grab.id)
  }
  const up = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId)
    const tap = drag.current?.tap
    if (tap && e.type === 'pointerup' && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 9) onSelect(tap.id)
    drag.current = null
  }
  const pinch = (e: React.PointerEvent) => {
    const now = { x: e.clientX, y: e.clientY }
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)![1]
    const old = fingers.current.get(e.pointerId)!
    fingers.current.set(e.pointerId, now)
    const k = Math.hypot(old.x - other.x, old.y - other.y) / Math.max(1, Math.hypot(now.x - other.x, now.y - other.y))
    const from = local({ clientX: (old.x + other.x) / 2, clientY: (old.y + other.y) / 2 })
    const to = local({ clientX: (now.x + other.x) / 2, clientY: (now.y + other.y) / 2 })
    // The point under the fingers' midpoint stays under it
    setBox((b) => {
      const w = Math.min(Math.max(b.w * k, 800), 40000), r = w / b.w
      return { x: from.x - (to.x - b.x) * r, y: from.y - (to.y - b.y) * r, w, h: b.h * r }
    })
  }
  const move = (e: React.PointerEvent) => {
    if (fingers.current.size > 1 && fingers.current.has(e.pointerId)) return pinch(e)
    const d = drag.current
    if (!d) return
    const p = local(e)
    const [dx, dy] = [p.x - d.px, p.y - d.py]
    if (!d.id) return setBox((b) => ({ ...b, x: b.x - dx, y: b.y - dy }))
    if (Math.hypot(dx, dy) < 15) return
    const o = room.openings.find((q) => q.id === d.id)
    if (o) {
      const x = snapOpening(o, room, d.x + (o.wall === 'left' || o.wall === 'right' ? dy : dx))
      if (x !== o.x) onMoveOpening(o.id, x)
      return
    }
    const service = room.services.find((q) => q.id === d.id)
    if (service) {
      const at = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)) / 10) * 10
      onMoveService(service.id, service.wall === 'floor' ? { x: at(d.x + dx, room.w), z: at(d.z + dy, room.d) }
        : { x: at(d.x + (service.wall === 'left' || service.wall === 'right' ? dy : dx), wallLength(service.wall, room)) })
      return
    }
    const c = cabinets.find((q) => q.id === d.id)
    if (!c) return
    const along = c.wall === 'left' || c.wall === 'right' ? dy : dx
    const next = snapMove(cabinets, c, room, d.x + along, d.z + dy)
    if (next.x !== c.x || next.z !== c.z) onMove(c.id, next.x, next.z)
  }

  const visible = cabinets.filter((c) => (c.kind === 'wall' ? layers.upper : layers.lower))
  const runs = layers.lower ? worktopRuns(cabinets, room, top) : []
  const spans = (wall: Cabinet['wall'], upper: boolean) =>
    visible.filter((c) => (c.wall === wall || (c.ret > 0 && touches(footprint(c, room), wall, room))) && (c.kind === 'wall') === upper).map((c): Span => {
      const f = footprint(c, room)
      return wall === 'back' ? [f.x0, f.x1, code.get(c.id)!] : [f.z0, f.z1, code.get(c.id)!]
    })

  const holes = (wall: RoomWall) => room.openings.filter((o) => o.wall === wall).map((o): Span => [o.x, o.x + o.w, code.get(o.id)!])
  const chains = (['back', 'left', 'right'] as const).flatMap((wall) => {
    const len = wallLength(wall, room)
    const axis = wall === 'back' ? 'x' as const : 'y' as const
    const at = (n: number) => (wall === 'right' ? room.w + WALL + 60 + n * 170 : -WALL - 60 - n * 170)
    const lower = spans(wall, false), upper = spans(wall, true)
    const levels = [lower, upper, holes(wall)].filter((s) => s.length)
    return [
      ...levels.map((s, i) => <Chain key={wall + i} spans={s} len={len} axis={axis} at={at(i + (wall === 'right' ? 0.6 : 0))} />),
      wall !== 'right' && <Dim key={wall + 't'} a={0} b={len} axis={axis} at={at(levels.length)} color={INK} size={86} />,
    ]
  })

  const free = visible.filter((c) => c.wall === 'free')
  const sel = cabinets.find((c) => c.id === selected)
  const n = scaleFor(home.w, home.h, 186, 225)

  return (
    <div className={print ? undefined : 'plan'}>
      <svg
        ref={svg} viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} role="img" aria-label="Planta de la cocina con medidas en milímetros"
        style={print && { width: `${home.w / n}mm` }}
        onPointerDown={(e) => down(e, null)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      >
        <defs>
          <pattern id="wall" width="60" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="60" height="60" fill="#c9d1d0" /><path d="M0 0V60" stroke="#8b9998" strokeWidth="14" />
          </pattern>
        </defs>
        {room.front
          ? <rect x={-WALL} y={-WALL} width={room.w + 2 * WALL} height={room.d + 2 * WALL} fill="url(#wall)" stroke={INK} strokeWidth={10} />
          : <path d={`M${-WALL} ${room.d}V${-WALL}H${room.w + WALL}V${room.d}H${room.w}V0H0V${room.d}Z`} fill="url(#wall)" stroke={INK} strokeWidth={10} />}
        <rect width={room.w} height={room.d} fill="#fff" stroke={room.front ? INK : 'none'} strokeWidth={10} />
        {!room.front && <path d={`M0 ${room.d}H${room.w}`} stroke={MUTED} strokeWidth={6} strokeDasharray="60 40" />}

        {visible.filter((c) => c.kind !== 'wall').map((c) => <Footprint key={c.id} c={c} room={room} code={code.get(c.id)!} on={c.id === selected} swings={layers.swings} onDown={down} onOpen={onOpen} />)}
        {runs.map((r, i) => <rect key={i} x={r.rect.x0} y={r.rect.z0} width={r.rect.x1 - r.rect.x0} height={r.rect.z1 - r.rect.z0} fill="none" stroke={INK} strokeWidth={10} pointerEvents="none" />)}
        {visible.filter((c) => c.kind === 'wall').map((c) => <Footprint key={c.id} c={c} room={room} code={code.get(c.id)!} on={c.id === selected} swings={false} onDown={down} onOpen={onOpen} />)}

        {room.openings.filter((o) => o.wall !== 'front' || room.front).map((o) => (
          <OpeningSymbol key={o.id} o={o} room={room} code={code.get(o.id)!} on={o.id === selected} swings={layers.swings} onDown={(e) => down(e, o)} />
        ))}
        {visible.filter((c) => c.kind !== 'wall' || !layers.lower).map((c) => <Label key={c.id} c={c} room={room} code={code.get(c.id)!} on={c.id === selected} />)}

        {layers.services && room.services.filter((q) => q.wall !== 'front' || room.front).map((q) => <ServiceSymbol key={q.id} s={q} room={room} code={code.get(q.id)!} on={q.id === selected} onDown={(e) => down(e, q)} />)}

        {layers.dims && (
          <g pointerEvents="none">
            {chains}
            {room.front && holes('front').length > 0 && <Chain spans={holes('front')} len={room.w} axis="x" at={room.d + WALL + 170} />}
            {layers.lower && <FreeDims free={free} all={cabinets.filter((c) => c.kind !== 'wall')} room={room} />}
            {sel && visible.includes(sel) && sel.wall !== 'free' && <DepthDim c={sel} room={room} />}
          </g>
        )}
      </svg>
      {print ? <p className="caption">Escala 1:{n}. Medidas en mm.</p> : <><div className="overlay top">
        {([['lower', 'Bajos y columnas'], ['upper', 'Altos'], ['swings', 'Aperturas'], ['dims', 'Cotas'], ['services', 'Instalaciones']] as const).map(([k, label]) => (
          <label key={k} className="chip"><input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} />{label}</label>
        ))}
        <button className="chip" onClick={() => setBox(home)}>Encuadrar</button>
      </div>
      <p className="overlay note">Medidas en mm. <span className="mouse">Arrastra muebles, puertas y ventanas para moverlos.</span><span className="touch">Toca una pieza para elegirla y arrástrala. Pellizca para ampliar.</span></p></>}
    </div>
  )
}

function ServiceSymbol({ s, room, code, on, onDown }: { s: Service; room: Room; code: string; on: boolean; onDown: (e: React.PointerEvent) => void }) {
  const at = servicePlace(s, room), { color, name } = SERVICES[s.type]
  // Points on a wall sit just inside it, staggered by height so those above each other can be told apart
  const out = s.wall === 'floor' ? 0 : 70 + (s.h > 1700 ? 250 : s.h > 800 ? 125 : 0)
  return (
    <g transform={`translate(${at.x} ${at.z}) rotate(${-at.rot})`} onPointerDown={onDown} style={{ cursor: 'move' }}>
      <title>{`${code} ${name}${s.note ? `: ${s.note}` : ''}${s.wall === 'floor' ? '' : `, a ${s.h} mm del suelo`}`}</title>
      {out > 0 && <path d={`M0 0V${out}`} stroke={color} strokeWidth={5} />}
      <circle cy={out} r={60} fill={on ? color : '#fff'} stroke={color} strokeWidth={on ? 16 : 9} />
      <text transform={`translate(0 ${out}) rotate(${at.rot})`} y={17} fontSize={50} fontWeight={600} textAnchor="middle" fill={on ? '#fff' : color}>{code}</text>
    </g>
  )
}

function OpeningSymbol({ o, room, code, on, swings, onDown }: {
  o: Opening; room: Room; code: string; on: boolean; swings: boolean; onDown: (e: React.PointerEvent) => void
}) {
  const at = openingOrigin(o, room)
  const color = on ? BLUE : INK
  const door = o.type === 'door'
  // Same leaves as an inward door, mirrored to the outer face when it opens outwards
  const leaves = doorSwings({ ...o, swing: 'in', x: 0, wall: 'back' }, room)
  return (
    <g transform={`translate(${at.x} ${at.z}) rotate(${-at.rot})`} stroke={color} strokeWidth={on ? 14 : 7} fill="none" onPointerDown={onDown} style={{ cursor: 'move' }}>
      <title>{`${code} ${door ? 'Puerta' : 'Ventana'}: ${o.w} × ${o.h} mm${door ? '' : `, antepecho a ${o.sill}`}`}</title>
      <rect y={-WALL} width={o.w} height={WALL} fill="#fff" />
      {!door && <path d={`M0 ${-WALL * 0.62}H${o.w}M0 ${-WALL * 0.38}H${o.w}`} />}
      {door && swings && (
        <g transform={o.swing === 'out' ? `translate(0 ${-WALL}) scale(1 -1)` : undefined}>
          {leaves.map(({ rect, hinge: [hx], r }) => {
            const left = hx === rect.x0
            return (
              <g key={hx}>
                <path d={`M${hx} 0V${r}`} strokeWidth={on ? 24 : 18} />
                <path d={`M${hx} ${r}A${r} ${r} 0 0 ${left ? 0 : 1} ${left ? rect.x1 : rect.x0} 0`} strokeWidth={5} strokeOpacity={0.6} />
              </g>
            )
          })}
        </g>
      )}
    </g>
  )
}

function Footprint({ c, room, code, on, swings, onDown, onOpen }: {
  c: Cabinet; room: Room; code: string; on: boolean; swings: boolean
  onDown: (e: React.PointerEvent, c: Cabinet) => void; onOpen: (id: string) => void
}) {
  const f = footprint(c, room), o = origin(c, room), e = extents(c)
  const upper = c.kind === 'wall'
  const [w, h] = [f.x1 - f.x0, f.z1 - f.z0]
  const doors = useMemo(() => {
    const seen = new Set<string>()
    return buildParts(c).filter((p) => {
      if (!/^z\d+-(d\d|f)$/.test(p.id) || !p.motion) return false
      const k = `${p.motion.type}${Math.round(p.pos[0])}`
      return !seen.has(k) && seen.add(k)
    })
  }, [c])
  const eq = c.equipment !== 'none' ? toRoom(c, room, equipmentRect(c)) : null
  const face = c.ret ? c.d + c.frontT : e.d, zf = face - c.frontT
  return (
    <g onPointerDown={(ev) => onDown(ev, c)} onDoubleClick={() => onOpen(c.id)} style={{ cursor: 'move' }}>
      <title>{`${code} ${c.name}: ${e.w} × ${e.d} × ${e.h} mm`}</title>
      <Shape
        c={c} o={o} x={f.x0} y={f.z0} width={w} height={h} fill={c.frontColor} fillOpacity={upper ? 0.05 : c.kind === 'tall' ? 0.55 : 0.2}
        stroke={on ? BLUE : INK} strokeWidth={on ? 20 : 6} strokeDasharray={upper ? '36 22' : undefined}
      />
      {c.kind === 'tall' && <path d={`M${f.x0} ${f.z0}L${f.x1} ${f.z1}M${f.x1} ${f.z0}L${f.x0} ${f.z1}`} stroke={INK} strokeOpacity={0.3} strokeWidth={4} />}
      <g transform={`translate(${o.x} ${o.z}) rotate(${-o.rot})`} fill="none" stroke={INK} strokeWidth={5} pointerEvents="none">
        {!upper && !c.ret && <path d={`M0 ${zf}H${e.w}`} />}
        {swings && doors.map((p) => {
          const [x0, x1] = [p.pos[0] - p.size[0] / 2, p.pos[0] + p.size[0] / 2]
          if (p.motion!.type === 'slide') return <path key={p.id} d={`M${x0} ${face}V${face + 260}H${x1}V${face}`} strokeDasharray="24 18" strokeOpacity={0.5} />
          if (p.motion!.axis === 'x') return <path key={p.id} d={`M${x0} ${face}V${face + p.size[1]}H${x1}V${face}`} strokeDasharray="24 18" strokeOpacity={0.5} />
          const left = Math.abs(p.motion!.pivot[0] - x0) < 1
          const [px, qx] = left ? [x0, x1] : [x1, x0]
          return <path key={p.id} strokeOpacity={0.5} d={`M${px} ${face}V${face + p.size[0]}A${p.size[0]} ${p.size[0]} 0 0 ${left ? 0 : 1} ${qx} ${face}`} />
        })}
      </g>
      {eq && c.equipment === 'sink' && <rect x={eq.x0} y={eq.z0} width={eq.x1 - eq.x0} height={eq.z1 - eq.z0} rx={40} fill="#fff" stroke={INK} strokeWidth={6} />}
      {eq && c.equipment === 'hob' && (
        <g fill="none" stroke={INK} strokeWidth={6}>
          <rect x={eq.x0} y={eq.z0} width={eq.x1 - eq.x0} height={eq.z1 - eq.z0} fill="#fff" />
          {[[0.22, 0.28, 85], [0.22, 0.74, 70], [0.78, 0.28, 70], [0.78, 0.72, 95]].map(([u, v, r], i) => <circle key={i} cx={eq.x0 + u * (eq.x1 - eq.x0)} cy={eq.z0 + v * (eq.z1 - eq.z0)} r={r} />)}
        </g>
      )}
    </g>
  )
}

/** Outline on the floor: a rectangle, or an L. */
function Shape({ c, o, ...rect }: { c: Cabinet; o: { x: number; z: number; rot: number } } & React.SVGProps<SVGRectElement>) {
  if (!c.ret) return <rect {...rect} />
  const D = c.d + c.frontT, m = (x: number) => (c.blindSide === 'left' ? x : c.w - x)
  const { x: _x, y: _y, width: _w, height: _h, ...look } = rect
  return <path {...(look as React.SVGProps<SVGPathElement>)} transform={`translate(${o.x} ${o.z}) rotate(${-o.rot})`} d={`M${m(0)} 0H${m(c.w)}V${D}H${m(D)}V${c.ret}H${m(0)}Z`} />
}

function Label({ c, room, code, on }: { c: Cabinet; room: Room; code: string; on: boolean }) {
  const f = floorRects(c, room)[0], e = extents(c)
  const upper = c.kind === 'wall'
  const [w, h] = [f.x1 - f.x0, f.z1 - f.z0]
  const turn = h > w && w < 420
  const [cx, cy] = [f.x0 + w / 2, f.z0 + h / 2]
  const fs = Math.min(88, (turn ? h : w) / 5)
  return (
    <g transform={`translate(${cx} ${upper ? cy - 50 : cy + 10})${turn ? ' rotate(-90)' : ''}`} textAnchor="middle" fill={on ? BLUE : INK} stroke="#fff" strokeWidth={14} paintOrder="stroke" pointerEvents="none">
        <text fontSize={fs * 1.15} fontWeight={600} y={upper ? -4 : 0}>{code}</text>
        <text fontSize={fs * 0.84} y={fs}>{Math.round(e.w)} × {Math.round(e.d)}</text>
        <text fontSize={fs * 0.84} y={fs * 1.95}>alto {Math.round(e.h)}</text>
    </g>
  )
}

function DepthDim({ c, room }: { c: Cabinet; room: Room }) {
  const f = footprint(c, room)
  return c.wall === 'back'
    ? <Dim a={f.z0} b={f.z1} axis="y" at={f.x1 + 60} size={64} />
    : <Dim a={f.x0} b={f.x1} axis="x" at={f.z1 + 90} size={64} />
}

/** Islands: piece by piece, overall size, and clearance to whatever stands on each side. */
function FreeDims({ free, all, room }: { free: Cabinet[]; all: Cabinet[]; room: Room }) {
  const groups: { rect: Rect; items: Cabinet[] }[] = []
  for (const c of free) {
    if (c.kind === 'wall') continue
    const f = footprint(c, room)
    const touching = groups.filter(({ rect: r }) => f.x0 <= r.x1 + 3 && f.x1 >= r.x0 - 3 && f.z0 <= r.z1 + 3 && f.z1 >= r.z0 - 3)
    const merged = { rect: { ...f }, items: [c] }
    for (const g of touching) {
      merged.rect = { x0: Math.min(merged.rect.x0, g.rect.x0), z0: Math.min(merged.rect.z0, g.rect.z0), x1: Math.max(merged.rect.x1, g.rect.x1), z1: Math.max(merged.rect.z1, g.rect.z1) }
      merged.items.push(...g.items)
      groups.splice(groups.indexOf(g), 1)
    }
    groups.push(merged)
  }
  return groups.map(({ rect: r, items }) => {
    const ids = new Set(items.map((c) => c.id))
    const rects = all.filter((c) => !ids.has(c.id)).map((c) => footprint(c, room))
    const inX = rects.filter((q) => q.z0 < r.z1 && q.z1 > r.z0), inZ = rects.filter((q) => q.x0 < r.x1 && q.x1 > r.x0)
    const west = Math.max(0, ...inX.filter((q) => q.x1 <= r.x0).map((q) => q.x1))
    const east = Math.min(room.w, ...inX.filter((q) => q.x0 >= r.x1).map((q) => q.x0))
    const north = Math.max(0, ...inZ.filter((q) => q.z1 <= r.z0).map((q) => q.z1))
    const cuts = [...new Set(items.flatMap((c) => { const f = footprint(c, room); return [f.x0, f.x1] }).map(Math.round))].sort((a, b) => a - b)
    const mid = (r.z0 + r.z1) / 2
    return (
      <g key={items[0].id}>
        {cuts.length > 2 && cuts.slice(1).map((b, i) => <Dim key={b} a={cuts[i]} b={b} axis="x" at={r.z1 + 330} />)}
        <Dim a={r.x0} b={r.x1} axis="x" at={r.z1 + (cuts.length > 2 ? 500 : 330)} color={INK} size={86} />
        <Dim a={r.z0} b={r.z1} axis="y" at={r.x1 + 110} />
        <Dim a={west} b={r.x0} axis="x" at={mid} color={MUTED} />
        <Dim a={r.x1} b={east} axis="x" at={mid} color={MUTED} />
        <Dim a={north} b={r.z0} axis="y" at={(r.x0 + r.x1) / 2} color={MUTED} />
        <Dim a={r.z1} b={room.d} axis="y" at={r.x0 - 90} color={MUTED} />
      </g>
    )
  })
}
