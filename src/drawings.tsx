// Orthographic drawings to scale, projected from the same parts as the 3D view.
import { useMemo } from 'react'
import { buildParts, extents, footprint, openingCodes, origin, resolveZones, rotOf, worktopRuns, type Cabinet, type Opening, type Part, type Rect, type Room, type Rot, type RoomWall, type Worktop } from './model.ts'
import { Chain, Dim, scaleFor, touches, type Span } from './Plan.tsx'
import { serviceCodes, SERVICES } from './services.ts'
import { codes } from './store.ts'

const INK = '#1c2829'

/** Projects parts on two axes. The vertical one points up unless `down`. */
function Boxes({ parts, u, v, down, line }: { parts: Part[]; u: 0 | 1 | 2; v: 0 | 1 | 2; down?: boolean; line: number }) {
  const across = (['cylX', 'cylY', 'cylZ'] as const)[3 - u - v]
  return parts.map((p) => {
    const [w, h] = [p.size[u], p.size[v]]
    return (
      <rect key={p.id} x={p.pos[u] - w / 2} y={(down ? p.pos[v] : -p.pos[v]) - h / 2} width={w} height={h} rx={p.shape === across ? w / 2 : 0}
        fill={p.color} fillOpacity={p.surface === 'glass' ? 0.35 : 1} stroke={INK} strokeWidth={line} />
    )
  })
}

const nearestLast = (parts: Part[]) => [...parts].sort((a, b) => a.pos[2] + a.size[2] / 2 - b.pos[2] - b.size[2] / 2)
/** Boards and appliances sawn by the plane at `at` on one axis, big ones first. Those lying on the plane are left out. */
const cutBy = (parts: Part[], axis: 0 | 1, at: number) =>
  parts.filter((p) => p.shape === 'box' && p.size[axis] >= 30 && Math.abs(p.pos[axis] - at) <= p.size[axis] / 2)
    .sort((a, b) => b.size[2] * b.size[1 - axis] - a.size[2] * a.size[1 - axis])

/** Dashed triangle on each door, with its tip on the hinge side. */
function HingeMarks({ parts, line }: { parts: Part[]; line: number }) {
  return parts.map((p) => {
    if (p.motion?.type !== 'hinge' || !/^z\d+-(d\d|f)$/.test(p.id)) return null
    const [x0, x1] = [p.pos[0] - p.size[0] / 2, p.pos[0] + p.size[0] / 2]
    const [y0, y1] = [-p.pos[1] - p.size[1] / 2, -p.pos[1] + p.size[1] / 2]
    const [px, py] = p.motion.pivot
    const left = Math.abs(px - x0) < Math.abs(px - x1), top = Math.abs(-py - y0) < Math.abs(-py - y1)
    const d = p.motion.axis === 'x'
      ? `M${x0} ${top ? y1 : y0}L${(x0 + x1) / 2} ${top ? y0 : y1}L${x1} ${top ? y1 : y0}`
      : `M${left ? x1 : x0} ${y0}L${left ? x0 : x1} ${(y0 + y1) / 2}L${left ? x1 : x0} ${y1}`
    return <g key={p.id} fill="none"><path d={d} stroke="#fff" strokeWidth={line * 3} strokeOpacity={0.6} /><path d={d} stroke={INK} strokeWidth={line} strokeDasharray={`${line * 9} ${line * 5}`} /></g>
  })
}

/** Dimension chain whose text keeps the same size on paper at any scale. */
function Dims({ cuts, axis, at, n, color }: { cuts: number[]; axis: 'x' | 'y'; at: number; n: number; color?: string }) {
  const k = n / 30 // Dim is drawn for 1:30
  const c = [...new Set(cuts.map((v) => Math.round(v * 10) / 10))].sort((a, b) => a - b)
  return (
    <g transform={`scale(${k})`}>
      {c.slice(1).map((b, i) => <Dim key={b} a={c[i] / k} b={b / k} axis={axis} at={at / k} text={String(Math.round((b - c[i]) * 10) / 10)} color={color} />)}
    </g>
  )
}

/** Front, interior, side section and plan section of one cabinet. */
export function CabinetSheet({ c }: { c: Cabinet }) {
  const parts = useMemo(() => buildParts(c), [c])
  const e = extents(c)
  // Millimetres of paper around and between views
  const [left, mid, right, top, row, bottom] = [20, 15, 9, 7, 17, 13]
  const over = Math.max(e.h, ...parts.map((p) => p.pos[1] + p.size[1] / 2)) - e.h // a tap stands above the cabinet
  const n = scaleFor(2 * e.w + e.d, e.h + over + e.d, 186 - left - 2 * mid - right, (e.h > 1200 ? 235 : 110) - top - row - bottom)
  const xs = [left * n, (left + mid) * n + e.w, (left + 2 * mid) * n + 2 * e.w]
  const floor = top * n + over + e.h, plan = floor + row * n
  const [W, H] = [xs[2] + e.d + right * n, plan + e.d + bottom * n]
  const line = 0.13 * n
  const legs = c.kind === 'wall' ? 0 : c.plinth
  const heights = resolveZones(c)
  const zones = heights.reduce((out, h) => [...out, out.at(-1)! - h], [legs + c.h])
  const x0 = c.fillerL + (c.sideL ? c.frontT : 0)
  const shell = [x0, x0 + c.w]
  const inside = parts.filter((p) => !p.front)
  const sx = x0 + c.w * (c.blind && c.blindSide === 'left' ? 0.75 : 0.25)
  const tallest = heights.indexOf(Math.max(...heights))
  const sy = (zones[tallest] + zones[tallest + 1]) / 2
  const title = (x: number, y: number, t: string) => <text x={x} y={y} fontSize={3 * n} fontWeight={600} fill={INK}>{t}</text>
  const cutLine = { stroke: '#b3341f', strokeWidth: line * 1.5, strokeDasharray: `${2.4 * n} ${0.8 * n} ${0.4 * n} ${0.8 * n}` }
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: `${W / n}mm` }} role="img" aria-label={`Planos acotados de ${c.name}`}>
        <g transform={`translate(${xs[0]} ${floor})`}>
          {title(0, -e.h - over - 3 * n, 'Alzado')}
          <Boxes parts={nearestLast(parts)} u={0} v={1} line={line} />
          <HingeMarks parts={parts} line={line} />
          <Dims cuts={[0, legs, ...zones, e.h].map((v) => -v)} axis="y" at={-5 * n} n={n} />
          <Dims cuts={[-e.h, 0]} axis="y" at={-12 * n} n={n} color={INK} />
          <Dims cuts={[0, e.w]} axis="x" at={6 * n} n={n} color={INK} />
        </g>
        <g transform={`translate(${xs[1]} ${floor})`}>
          {title(0, -e.h - over - 3 * n, 'Interior')}
          <Boxes parts={nearestLast(inside)} u={0} v={1} line={line} />
          <path d={`M${sx} ${-e.h - 2 * n}V${2 * n}`} {...cutLine} />
          <path d={`M${-2 * n} ${-sy}H${e.w + 2 * n}`} {...cutLine} />
          <Dims cuts={[shell[0], shell[0] + c.board, shell[1] - c.board, shell[1]]} axis="x" at={6 * n} n={n} />
        </g>
        <g transform={`translate(${xs[2]} ${floor})`}>
          {title(0, -e.h - over - 3 * n, 'Sección')}
          <Boxes parts={cutBy(parts, 0, sx)} u={2} v={1} line={line} />
          <Dims cuts={[0, c.backPanel ? c.frontT : 0, e.d - c.frontT, e.d]} axis="x" at={6 * n} n={n} />
          <Dims cuts={[0, e.d]} axis="x" at={12 * n} n={n} color={INK} />
        </g>
        <g transform={`translate(${xs[0]} ${plan})`}>
          {title(0, -2 * n, 'Planta')}
          <Boxes parts={cutBy(parts, 1, sy)} u={0} v={2} down line={line} />
          <Dims cuts={[0, e.d]} axis="y" at={-5 * n} n={n} />
          <Dims cuts={[0, c.fillerL, ...shell, e.w - c.fillerR, e.w]} axis="x" at={e.d + 6 * n} n={n} />
        </g>
      </svg>
      <figcaption>Escala 1:{n}. Medidas en mm. La planta y la sección cortan por las líneas rojas.</figcaption>
    </figure>
  )
}

const WALL_ROT: Record<RoomWall, Rot> = { back: 0, left: 90, front: 180, right: 270 }
export const ELEVATIONS: { key: RoomWall | 'free'; rot: Rot; title: string }[] = [
  { key: 'back', rot: 0, title: 'Pared del fondo' }, { key: 'left', rot: 90, title: 'Pared izquierda' },
  { key: 'right', rot: 270, title: 'Pared derecha' }, { key: 'front', rot: 180, title: 'Pared de entrada' },
  { key: 'free', rot: 0, title: 'Isla, frente hacia la entrada' }, { key: 'free', rot: 180, title: 'Isla, frente hacia el fondo' },
  { key: 'free', rot: 90, title: 'Isla, frente hacia la derecha' }, { key: 'free', rot: 270, title: 'Isla, frente hacia la izquierda' },
]
type Elevation = (typeof ELEVATIONS)[number]
const shown = (v: Elevation, cabinets: Cabinet[]) => cabinets.filter((c) => c.wall === v.key && rotOf(c) === v.rot)
/** An L seen from the wall its second leg runs along: its parts turned to face the viewer, measured along that wall. */
function sideways(c: Cabinet, room: Room, rot: Rot): Part[] {
  const o = origin(c, room), a = (o.rot * Math.PI) / 180, cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a)), turned = (o.rot - rot) % 180 !== 0
  return buildParts(c).map((p) => {
    const x = o.x + p.pos[0] * cos + p.pos[2] * sin, z = o.z - p.pos[0] * sin + p.pos[2] * cos
    const [u, near] = rot === 0 ? [x, z] : rot === 90 ? [room.d - z, x] : rot === 180 ? [room.w - x, room.d - z] : [z, room.w - x]
    return {
      ...p, motion: undefined, pos: [u, p.pos[1], near], size: turned ? [p.size[2], p.size[1], p.size[0]] : p.size,
      shape: turned && p.shape === 'cylX' ? 'cylZ' : turned && p.shape === 'cylZ' ? 'cylX' : p.shape,
    }
  })
}
const legsOf = (v: Elevation, cabinets: Cabinet[], room: Room) => cabinets.filter((c) => c.ret > 0 && c.wall !== v.key && v.key !== 'front' && touches(footprint(c, room), v.key, room))
const servicesOf = (v: Elevation, room: Room) => (v.key === 'free' || (v.key === 'front' && !room.front) ? [] : room.services.filter((s) => s.wall === v.key))
const openingsOf = (v: Elevation, room: Room): Opening[] => (v.key === 'front' && !room.front ? [] : room.openings.filter((o) => o.wall === v.key))
export const hasContent = (v: Elevation, cabinets: Cabinet[], room: Room) => shown(v, cabinets).length + openingsOf(v, room).length + legsOf(v, cabinets, room).length > 0
export const hasServices = (v: Elevation, room: Room) => servicesOf(v, room).length > 0

/** One wall (or island side) seen straight on, with every height. */
export function WallElevation({ view, cabinets, room, top, services = false }: { view: Elevation; cabinets: Cabinet[]; room: Room; top: Worktop; services?: boolean }) {
  const { rot } = view
  const len = rot % 180 ? room.d : room.w
  // Left end of a floor rectangle for someone facing the cabinets
  const along = (r: Rect) => (rot === 0 ? r.x0 : rot === 90 ? room.d - r.z1 : rot === 180 ? room.w - r.x1 : r.z0)
  const list = shown(view, cabinets).map((c) => ({ c, u: along(footprint(c, room)), e: extents(c), parts: buildParts(c) })).sort((a, b) => a.e.d - b.e.d)
  const runs = worktopRuns(cabinets, room, top).filter((r) => r.wall === view.key && r.rot === rot)
  const code = new Map([...codes(cabinets), ...openingCodes(room.openings)])
  const holes = openingsOf(view, room).map((o) => ({ o, u: WALL_ROT[o.wall] === 90 || WALL_ROT[o.wall] === 180 ? len - o.x - o.w : o.x }))
  const legs = legsOf(view, cabinets, room).map((c) => ({ c, u: along(footprint(c, room)), e: { ...extents(c), w: rot % 180 ? footprint(c, room).z1 - footprint(c, room).z0 : footprint(c, room).x1 - footprint(c, room).x0 }, parts: sideways(c, room, rot) }))
  const points = services ? servicesOf(view, room).map((s) => ({ s, u: WALL_ROT[s.wall as RoomWall] === 90 || WALL_ROT[s.wall as RoomWall] === 180 ? len - s.x : s.x })) : []
  const pointCode = serviceCodes(room.services)
  const spans = (upper: boolean) => [...list, ...legs].filter(({ c }) => (c.kind === 'wall') === upper).map(({ c, u, e }): Span => [u, u + e.w, code.get(c.id)!])
  const pins = [...new Set([0, ...points.map((p) => Math.round(p.u)), len])].sort((a, b) => a - b)
  const extra = points.length ? 170 : 0
  const below = [spans(false), holes.map(({ o, u }): Span => [u, u + o.w, code.get(o.id)!])].filter((s) => s.length)
  const levels = [0, room.h, ...list.flatMap(({ c, e }) => [e.y0, e.y0 + e.h, c.kind === 'wall' ? 0 : c.plinth]), ...runs.map((r) => r.y + top.t)]
  const box = { x: -520, y: -room.h - 240, w: len + 520 + 420, h: room.h + 240 + 210 + below.length * 170 + extra }
  const n = scaleFor(box.w, box.h, 186, 115)
  const sills = [0, room.h, ...holes.flatMap(({ o }) => [o.sill, o.sill + o.h])]
  return (
    <figure>
      <h3>{`Alzado, ${view.title.toLowerCase()}`}</h3>
      <svg viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`} style={{ width: `${box.w / n}mm` }} role="img" aria-label={`Alzado: ${view.title}`}>
        <rect y={-room.h} width={len} height={room.h} fill={view.key === 'free' ? '#fff' : room.wallColor} stroke={INK} strokeWidth={8} />
        {holes.map(({ o, u }) => (
          <g key={o.id} transform={`translate(${u} ${-o.sill - o.h})`} stroke={INK} strokeWidth={6}>
            <rect width={o.w} height={o.h} fill={o.color} />
            {Array.from({ length: o.leaves }, (_, i) => <rect key={i} x={60 + (i * (o.w - 60)) / o.leaves} y={60} width={(o.w - 60) / o.leaves - 60} height={o.h - (o.type === 'door' ? 60 : 120)} fill={o.glass ? '#dcebf4' : 'none'} />)}
          </g>
        ))}
        {runs.map((r, i) => <rect key={i} x={along(r.rect)} y={-r.y - top.t} width={rot % 180 ? r.rect.z1 - r.rect.z0 : r.rect.x1 - r.rect.x0} height={top.t} fill={top.color} stroke={INK} strokeWidth={5} />)}
        {legs.map(({ c, e, parts }) => <g key={c.id} transform={`translate(0 ${-e.y0})`}><Boxes parts={nearestLast(parts)} u={0} v={1} line={3} /></g>)}
        {list.map(({ c, u, e, parts }) => (
          <g key={c.id} transform={`translate(${u} ${-e.y0})`}>
            <Boxes parts={nearestLast(parts)} u={0} v={1} line={3} />
            <HingeMarks parts={parts} line={3} />
          </g>
        ))}
        {[...[...list, ...legs].map(({ c, u, e }) => ({ id: c.id, x: u + e.w / 2, y: e.y0 + e.h / 2 })), ...holes.map(({ o, u }) => ({ id: o.id, x: u + o.w / 2, y: o.sill + o.h / 2 }))].map(({ id, x, y }) => (
          <text key={id} x={x} y={-y + 35} fontSize={100} fontWeight={600} textAnchor="middle" fill={INK} stroke="#fff" strokeWidth={22} paintOrder="stroke">{code.get(id)}</text>
        ))}
        {spans(true).length > 0 && <Chain spans={spans(true)} len={len} axis="x" at={-room.h - 110} />}
        {below.map((s, i) => <Chain key={i} spans={s} len={len} axis="x" at={150 + i * 170} />)}
        {points.map(({ s, u }) => (
          <g key={s.id} stroke={SERVICES[s.type].color}>
            <circle cx={u} cy={-s.h} r={48} fill="#fff" strokeWidth={11} />
            <text x={u} y={-s.h + 15} fontSize={42} fontWeight={600} textAnchor="middle" fill={SERVICES[s.type].color} stroke="none">{pointCode.get(s.id)}</text>
            <text x={u} y={-s.h + 115} fontSize={58} fontWeight={500} textAnchor="middle" fill={SERVICES[s.type].color} stroke="#fff" strokeWidth={14} paintOrder="stroke">{Math.round(s.h)}</text>
          </g>
        ))}
        {points.length > 0 && pins.slice(1).map((b, i) => <Dim key={b} a={pins[i]} b={b} axis="x" at={150 + below.length * 170} color="#c2571a" />)}
        <Dim a={0} b={len} axis="x" at={150 + below.length * 170 + extra} color={INK} size={86} />
        <Levels cuts={levels} at={-150} />
        <Dim a={-room.h} b={0} axis="y" at={-370} color={INK} size={86} />
        {holes.length > 0 && <Levels cuts={sills} at={len + 210} />}
      </svg>
      <figcaption>Escala 1:{n}. Medidas en mm.{points.length > 0 && ' Bajo cada punto, su altura al suelo.'}</figcaption>
    </figure>
  )
}

function Levels({ cuts, at }: { cuts: number[]; at: number }) {
  const c = [...new Set(cuts.map((v) => -Math.round(v)))].sort((a, b) => a - b)
  return c.slice(1).map((b, i) => <Dim key={b} a={c[i]} b={b} axis="y" at={at} />)
}
