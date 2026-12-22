// Parametric cabinet model. Everything is in millimetres.
// buildParts() is the single source of truth: the 3D scene, the exploded view,
// the cut list, the hardware list and the assembly steps all derive from it.
//
// Cabinet-local axes: origin at the left-bottom-back corner of the occupied
// volume, x to the right (seen from the front), y up, z towards the room.

export type V3 = [number, number, number]
export type Kind = 'base' | 'wall' | 'tall'
export type Wall = 'back' | 'left' | 'right' | 'free'
export type Rot = 0 | 90 | 180 | 270
export type Finish = 'matte' | 'gloss' | 'wood'
export type Surface = Finish | 'metal' | 'glass' | `top-${string}` // worktop materials, by id
export type ZoneType =
  | 'door' | 'drawer' | 'open' | 'fixed'
  | 'oven' | 'microwave' | 'fridge' | 'dishwasher' | 'hood' | 'pullout' | 'bins'
export type HandleType = 'bar' | 'knob' | 'cup' | 'gola' | 'none'

export interface Zone {
  id: string
  type: ZoneType
  h: number | null // null = share the remaining height
  doors: 1 | 2
  hinge: 'left' | 'right' | 'up'
  shelves: number
  glass: boolean
}

export interface Cabinet {
  id: string
  name: string
  kind: Kind
  w: number
  h: number // carcass height, without plinth
  d: number // carcass depth, without front
  wall: Wall
  x: number // along the wall, or room x when free
  z: number // room z, only when free
  rot: Rot // only when free
  elevation: number // wall cabinets: floor to underside
  plinth: number
  board: number
  frontT: number
  backT: number
  backMode: 'groove' | 'nailed' | 'none'
  topMode: 'rails' | 'panel'
  joint: 'confirmat' | 'minifix'
  blind: number
  blindSide: 'left' | 'right' // also the side of the second leg of an L
  ret: number // L-shaped corner: length of the second leg, measured from the back. 0 for straight cabinets
  fillerL: number
  fillerR: number
  sideL: boolean
  sideR: boolean
  backPanel: boolean
  zones: Zone[] // top to bottom
  equipment: 'none' | 'hob' | 'sink'
  frontStyle: 'slab' | 'shaker'
  frontColor: string
  frontFinish: Finish
  bodyColor: string
  bodyFinish: Finish
  plinthColor: string
  handle: { type: HandleType; color: string; length: number }
  price?: number | null // euros, as entered; empty until someone sets it
}

export type RoomWall = 'back' | 'left' | 'right' | 'front'

export interface Opening {
  id: string
  type: 'door' | 'window'
  wall: RoomWall
  x: number // from the left (back, front) or from the back (left, right)
  w: number // structural opening, frame included
  h: number
  sill: number // floor to underside, 0 for doors
  leaves: 1 | 2
  hinge: 'left' | 'right' // seen from inside the room
  swing: 'in' | 'out'
  glass: boolean
  color: string
  finish: Finish
  price?: number | null // euros, as entered; empty until someone sets it
}

export type ServiceType = 'socket' | 'power' | 'switch' | 'light' | 'water' | 'drain' | 'gas' | 'vent'
export interface Service {
  id: string; type: ServiceType
  wall: RoomWall | 'floor'
  x: number // centre, measured like an opening; room x on the floor
  z: number // room z, only on the floor
  h: number // centre above the floor
  note: string
}

export interface Room {
  w: number; d: number; h: number
  wallTexture: string; wallColor: string; floorTexture: string; floorColor: string // ids of textures.ts
  front: boolean // whether the entrance side is closed by a wall
  openings: Opening[]
  services: Service[]
}
export interface Worktop { t: number; overhang: number; texture: string; color: string; splash: number; price?: number | null }

export type Motion =
  | { type: 'hinge'; axis: 'x' | 'y'; pivot: V3; angle: number }
  | { type: 'slide'; dist: number }

export type StepKey =
  | 'carcass' | 'back' | 'top' | 'support' | 'drawers' | 'shelves'
  | 'appliances' | 'fronts' | 'handles' | 'finish'

export type Shape = 'box' | 'cylX' | 'cylY' | 'cylZ'

export interface Part {
  id: string
  name: string
  step: StepKey
  shape: Shape
  size: V3
  pos: V3 // centre
  explode: V3
  color: string
  surface: Surface
  motion?: Motion
  parent?: string // purely visual detail that belongs to another part
  front?: boolean // hidden by "sin frentes"
  cut?: { material: string; edges: string; edgeMm: number; board?: [number, number] } // board: raw size when the piece is not a rectangle
  hw?: { name: string; n: number }
}

const money = new Intl.NumberFormat('es', { style: 'currency', currency: 'EUR', useGrouping: 'always' })
export const euros = (v: number) => money.format(v)

export const GAP = 3 // reveal between fronts
const GROOVE = 8 // groove depth for the back panel
const BACK_INSET = 18 // groove distance to the rear edge
const DRAWER_T = 16
const RUNNER = 13 // clearance per side for ball-bearing runners
const GOLA = 28
const EQUIPMENT_STEEL = '#b9bdbf'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export const round1 = (v: number) => Math.round(v * 10) / 10

// ───────────────────────────── geometry of the cabinet as a whole

/** An L has no fillers, end panels or blind part. */
const bare = (c: Cabinet): Cabinet => (c.ret > 0 ? { ...c, fillerL: 0, fillerR: 0, sideL: false, sideR: false, backPanel: false, blind: 0, equipment: 'none' } : c)

export function extents(cabinet: Cabinet) {
  const c = bare(cabinet)
  const w = c.w + c.fillerL + c.fillerR + (c.sideL ? c.frontT : 0) + (c.sideR ? c.frontT : 0)
  const d = Math.max(c.ret, c.d + c.frontT + (c.backPanel ? c.frontT : 0))
  const legs = c.kind === 'wall' ? 0 : c.plinth
  const y0 = c.kind === 'wall' ? c.elevation : 0
  return { w, d, h: legs + c.h, y0, legs }
}

export interface Rect { x0: number; z0: number; x1: number; z1: number }

export const rotOf = (c: Cabinet): Rot =>
  c.wall === 'back' ? 0 : c.wall === 'left' ? 90 : c.wall === 'right' ? 270 : c.rot

/** Footprint on the floor, in room coordinates (origin: back-left corner). */
export function footprint(c: Cabinet, room: Room): Rect {
  const e = extents(c)
  const [fw, fd] = rotOf(c) % 180 ? [e.d, e.w] : [e.w, e.d]
  const x0 = c.wall === 'left' ? 0 : c.wall === 'right' ? room.w - fw : c.x
  const z0 = c.wall === 'back' ? 0 : c.wall === 'free' ? c.z : c.x
  return { x0, z0, x1: x0 + fw, z1: z0 + fd }
}

/** Floor area really taken: two rectangles for an L, one for the rest. */
export function floorRects(c: Cabinet, room: Room): Rect[] {
  if (!c.ret) return [footprint(c, room)]
  const o = origin(c, room), D = c.d + c.frontT
  return [placeRect(o, { x: 0, z: 0, w: c.w, d: D }), placeRect(o, { x: c.blindSide === 'left' ? 0 : c.w - D, z: D, w: D, d: c.ret - D })]
}

export const WALL_T = 110
const FRAME = 45
export const wallLength = (wall: RoomWall, room: Room) => (wall === 'back' || wall === 'front' ? room.w : room.d)

interface Place { x: number; z: number; rot: Rot }

/** Room position of the wall-local origin of an opening; same axes as a cabinet on that wall. */
export function openingOrigin(o: Pick<Opening, 'wall' | 'x' | 'w'>, room: Room): Place {
  switch (o.wall) {
    case 'back': return { x: o.x, z: 0, rot: 0 }
    case 'left': return { x: 0, z: o.x + o.w, rot: 90 }
    case 'right': return { x: room.w, z: o.x, rot: 270 }
    case 'front': return { x: o.x + o.w, z: room.d, rot: 180 }
  }
}

/** Floor area each inward door leaf needs: a square and the hinge corner of its quarter circle. */
export function doorSwings(o: Opening, room: Room): { rect: Rect; hinge: [number, number]; r: number }[] {
  if (o.type !== 'door' || o.swing !== 'in') return []
  const at = openingOrigin(o, room)
  const r = (o.w - 2 * FRAME) / o.leaves
  return Array.from({ length: o.leaves }, (_, i) => {
    const left = o.leaves === 2 ? i === 0 : o.hinge === 'left'
    const x = FRAME + i * r
    const p = placeRect(at, { x: left ? x : x + r, z: 0, w: 0, d: 0 })
    return { rect: placeRect(at, { x, z: 0, w: r, d: r }), hinge: [p.x0, p.z0], r }
  })
}

/** How a cabinet interferes with an opening, if it does. */
export function interferes(c: Cabinet, o: Opening, room: Room): 'covers' | 'swing' | null {
  const e = extents(c)
  if (e.y0 >= o.sill + o.h - EPS || e.y0 + e.h <= o.sill + EPS) return null
  const rects = floorRects(c, room)
  if (rects.some((f) => rectsOverlap(f, placeRect(openingOrigin(o, room), { x: 0, z: 0, w: o.w, d: 40 })))) return 'covers'
  for (const { rect: q, hinge, r } of doorSwings(o, room)) for (const f of rects) {
    if (!rectsOverlap(f, q)) continue
    const dx = Math.max(f.x0 - hinge[0], 0, hinge[0] - f.x1), dz = Math.max(f.z0 - hinge[1], 0, hinge[1] - f.z1)
    if (Math.hypot(dx, dz) < r - EPS) return 'swing'
  }
  return null
}

export function openingCodes(openings: Opening[]): Map<string, string> {
  const n = { door: 0, window: 0 }
  return new Map(openings.map((o) => [o.id, `${o.type === 'door' ? 'P' : 'V'}${++n[o.type]}`]))
}

/** First stretch of wall where a new opening bothers nobody, or null. */
export function findOpeningSlot(cabs: Cabinet[], o: Opening, room: Room, walls: RoomWall[]): { wall: RoomWall; x: number } | null {
  for (const wall of walls) {
    const len = wallLength(wall, room)
    const taken = room.openings.filter((q) => q.wall === wall && q.id !== o.id)
    for (let x = 200; x + o.w <= len - 100; x += 50)
      if (!taken.some((q) => x < q.x + q.w + 100 && q.x < x + o.w + 100) && !cabs.some((c) => interferes(c, { ...o, wall, x }, room))) return { wall, x }
  }
  return null
}

/** Room position of the cabinet-local origin. */
export function origin(c: Cabinet, room: Room): { x: number; z: number; rot: Rot } {
  const f = footprint(c, room)
  const rot = rotOf(c)
  return {
    x: rot === 0 || rot === 90 ? f.x0 : f.x1,
    z: rot === 0 || rot === 270 ? f.z0 : f.z1,
    rot,
  }
}

const EPS = 1
const rectsOverlap = (a: Rect, b: Rect) =>
  a.x0 < b.x1 - EPS && b.x0 < a.x1 - EPS && a.z0 < b.z1 - EPS && b.z0 < a.z1 - EPS

export function collide(a: Cabinet, b: Cabinet, room: Room) {
  const ea = extents(a), eb = extents(b)
  return ea.y0 < eb.y0 + eb.h - EPS && eb.y0 < ea.y0 + ea.h - EPS
    && floorRects(a, room).some((p) => floorRects(b, room).some((q) => rectsOverlap(p, q)))
}

export function outOfRoom(c: Cabinet, room: Room) {
  const f = footprint(c, room), e = extents(c)
  return f.x0 < -EPS || f.z0 < -EPS || f.x1 > room.w + EPS || f.z1 > room.d + EPS || e.y0 + e.h > room.h + EPS
}

export function findWarnings(cabs: Cabinet[], room: Room): { ids: string[]; text: string }[] {
  const out: { ids: string[]; text: string }[] = []
  // ponytail: O(n²) pair test, fine for hundreds of cabinets; use a grid beyond that
  cabs.forEach((a, i) => {
    if (outOfRoom(a, room)) out.push({ ids: [a.id], text: `${a.name} se sale de la estancia` })
    for (const b of cabs.slice(i + 1))
      if (collide(a, b, room)) out.push({ ids: [a.id, b.id], text: `${a.name} choca con ${b.name}` })
  })
  const code = openingCodes(room.openings)
  room.openings.forEach((o, i) => {
    const name = `${o.type === 'door' ? 'Puerta' : 'Ventana'} ${code.get(o.id)}`
    if (o.x < -EPS || o.x + o.w > wallLength(o.wall, room) + EPS || o.sill + o.h > room.h + EPS)
      out.push({ ids: [o.id], text: `${name} no cabe en la pared` })
    for (const q of room.openings.slice(i + 1))
      if (q.wall === o.wall && o.x < q.x + q.w - EPS && q.x < o.x + o.w - EPS && o.sill < q.sill + q.h - EPS && q.sill < o.sill + o.h - EPS)
        out.push({ ids: [o.id, q.id], text: `${name} se solapa con ${code.get(q.id)}` })
    for (const c of cabs) {
      const how = interferes(c, o, room)
      if (how) out.push({ ids: [c.id, o.id], text: how === 'covers' ? `${c.name} tapa la ${name.toLowerCase().replace(/[pv]\d+$/, (m) => m.toUpperCase())}` : `${name} no abre del todo: choca con ${c.name}` })
    }
  })
  return out
}

/** First position on the chosen wall (or floor) where the cabinet fits, or null. */
export function findSlot(cabs: Cabinet[], c: Cabinet, room: Room): { x: number; z: number } | null {
  const others = cabs.filter((o) => o.id !== c.id)
  const fits = (x: number, z: number) => {
    const t = { ...c, x, z }
    return !outOfRoom(t, room) && !others.some((o) => collide(t, o, room)) && !room.openings.some((o) => interferes(t, o, room))
  }
  if (c.wall === 'free') {
    for (let z = 1700; z < room.d; z += 100)
      for (let x = 100; x < room.w; x += 100) if (fits(x, z)) return { x, z }
    return null
  }
  const ends = others.map((o) => {
    const f = footprint(o, room)
    return c.wall === 'back' ? f.x1 : f.z1
  })
  for (const o of room.openings)
    for (const r of [placeRect(openingOrigin(o, room), { x: 0, z: 0, w: o.w, d: 40 }), ...doorSwings(o, room).map((s) => s.rect)]) ends.push(c.wall === 'back' ? r.x1 : r.z1)
  for (const x of [0, ...ends].sort((a, b) => a - b)) if (fits(x, 0)) return { x, z: 0 }
  return null
}

/** Free corner of the back wall for an L, turned to suit it. */
export function findCorner(cabs: Cabinet[], c: Cabinet, room: Room): Pick<Cabinet, 'wall' | 'x' | 'z' | 'blindSide'> | null {
  for (const p of [{ wall: 'back', x: 0, z: 0, blindSide: 'left' }, { wall: 'back', x: room.w - extents(c).w, z: 0, blindSide: 'right' }] as const) {
    const t = { ...c, ...p }
    if (!outOfRoom(t, room) && !cabs.some((o) => o.id !== c.id && collide(t, o, room)) && !room.openings.some((o) => interferes(t, o, room))) return p
  }
  return null
}

/** Zone heights that always add up to the carcass height. */
export function resolveZones(c: Cabinet): number[] {
  const MIN = 60
  const autos = c.zones.filter((z) => z.h == null).length
  const fixed = c.zones.reduce((s, z) => s + (z.h ?? 0), 0)
  const rest = c.h - fixed
  if (autos && rest >= autos * MIN) return c.zones.map((z) => z.h ?? rest / autos)
  const k = (c.h - autos * MIN) / (fixed || 1)
  return c.zones.map((z) => (z.h == null ? (fixed ? MIN : c.h / autos) : z.h * k))
}

// ───────────────────────────── equipment cut-outs (cabinet-local)

export function equipmentRect(c: Cabinet) {
  const xl = c.fillerL + (c.sideL ? c.frontT : 0)
  const z0 = c.backPanel ? c.frontT : 0
  const w = c.equipment === 'sink' ? clamp(c.w - 140, 300, 740) : clamp(c.w - 80, 280, 800)
  const d = Math.min(c.equipment === 'sink' ? 400 : 510, c.d - 60)
  return { x: xl + (c.w - w) / 2, z: z0 + (c.d - d) / 2 + 15, w, d }
}

// ───────────────────────────── parts

const shade = (hex: string, k: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')

export function hingeCount(h: number) {
  return h <= 900 ? 2 : h <= 1600 ? 3 : h <= 2000 ? 4 : 5
}

export function buildParts(cabinet: Cabinet, worktopT = 0): Part[] {
  const c = bare(cabinet), corner = c.ret > 0
  const parts: Part[] = []
  const T = c.board, F = c.frontT
  const { w, h, d } = c
  const ext = extents(c)
  const y0 = ext.legs
  const xl = c.fillerL + (c.sideL ? F : 0)
  const z0 = c.backPanel ? F : 0
  const zf = z0 + d // rear face of the fronts
  const heights = resolveZones(c)
  const isDishwasher = c.zones.some((z) => z.type === 'dishwasher')

  const B = c.backMode === 'none' ? 0 : c.backT
  const nailed = c.backMode === 'nailed'
  const groove = c.backMode === 'groove'
  const sideZ = z0 + (nailed ? B : 0)
  const sideD = d - (nailed ? B : 0)
  const innerZ = groove ? z0 + BACK_INSET + B : sideZ
  const innerD = zf - innerZ
  const ix = xl + T
  const innerW = w - 2 * T

  // Explosion distances
  const EX = 0.35 * w + 160
  const EY = 240
  const EZ = 360

  type Extra = Partial<Omit<Part, 'id' | 'name' | 'step' | 'size' | 'pos' | 'explode'>>
  /** Adds a part given its minimum corner and size. */
  const add = (id: string, name: string, step: StepKey, min: V3, size: V3, explode: V3, extra: Extra) => {
    if (size.some((s) => s <= 0)) return
    parts.push({
      id, name, step, size, explode,
      pos: [min[0] + size[0] / 2, min[1] + size[1] / 2, min[2] + size[2] / 2],
      shape: 'box', color: c.bodyColor, surface: c.bodyFinish, ...extra,
    })
  }
  const body = (edges: string, edgeMm: number): Extra => ({ cut: { material: `Tablero cuerpo ${T} mm`, edges, edgeMm } })
  const frontMat = { color: c.frontColor, surface: c.frontFinish as Surface }
  const metal = { color: EQUIPMENT_STEEL, surface: 'metal' as Surface }

  const edgeBand = (p: Part) =>
    add(`${p.id}-edge`, 'Canto', p.step, [p.pos[0] - p.size[0] / 2, p.pos[1] - p.size[1] / 2, zf - 0.6], [p.size[0], p.size[1], 1], p.explode,
      { color: shade(c.frontColor, 0.5), surface: 'matte', parent: p.id })

  /** Fasteners that hold a horizontal panel between both sides. */
  const join = (id: string, step: StepKey, y: number, zFrom: number, depth: number, dy = 0) => {
    const zs = depth < 200 ? [depth / 2] : depth > 450 ? [60, depth / 2, depth - 60] : [60, depth - 60]
    for (const [s, dir] of [['l', -1], ['r', 1]] as const)
      zs.forEach((dz, i) => {
        const outer = dir < 0 ? xl : xl + w
        const at = (from: number, len: number) => (dir < 0 ? outer + from : outer - from - len)
        const z = zFrom + dz
        if (c.joint === 'confirmat') {
          add(`${id}-s${s}${i}`, 'Tornillo confirmat 7×50', step, [at(-0.6, 50), y - 4, z - 4], [50, 8, 8],
            [dir * (EX + 130), dy, 0], { shape: 'cylX', color: '#8b8f92', surface: 'metal', hw: { name: 'Tornillo confirmat 7×50', n: 1 } })
        } else {
          add(`${id}-m${s}${i}`, 'Perno y excéntrica minifix', step, [at(T - 10, 44), y - 4, z - 4], [44, 8, 8],
            [dir * EX * 0.55, dy, 0], { shape: 'cylX', color: '#8b8f92', surface: 'metal', hw: { name: 'Minifix 15 mm (perno y excéntrica)', n: 1 } })
          add(`${id}-t${s}${i}`, 'Taco de madera 8×30', step, [at(T - 12, 30), y - 4, z + 28], [30, 8, 8],
            [dir * EX * 0.55, dy, 0], { shape: 'cylX', color: '#d8b98a', surface: 'matte', hw: { name: 'Taco de madera 8×30', n: 1 } })
        }
      })
  }

  // ── carcass
  if (!isDishwasher && !corner) {
    add('sideL', 'Costado', 'carcass', [xl, y0, sideZ], [T, h, sideD], [-EX, 0, 0], body('1 frontal', h))
    add('sideR', 'Costado', 'carcass', [xl + w - T, y0, sideZ], [T, h, sideD], [EX, 0, 0], body('1 frontal', h))
    add('bottom', 'Base', 'carcass', [ix, y0, sideZ], [innerW, T, sideD], [0, -EY, 0], body('1 frontal', innerW))
    join('bottom', 'carcass', y0 + T / 2, sideZ, sideD, -EY)

    if (c.topMode === 'panel') {
      add('top', 'Tapa', 'top', [ix, y0 + h - T, sideZ], [innerW, T, sideD], [0, EY, 0], body('1 frontal', innerW))
      join('top', 'top', y0 + h - T / 2, sideZ, sideD, EY)
    } else {
      // Sinks get upright rails so the basin clears them
      const upright = c.equipment === 'sink'
      const s: V3 = upright ? [innerW, 100, T] : [innerW, T, 100]
      const y = y0 + h - s[1]
      add('railF', 'Travesaño superior', 'top', [ix, y, zf - s[2]], s, [0, EY, 60], body('1 frontal', innerW))
      add('railB', 'Travesaño superior', 'top', [ix, y, innerZ], s, [0, EY, -60], body('1 frontal', innerW))
      join('railF', 'top', y + s[1] / 2, zf - s[2], s[2], EY)
      join('railB', 'top', y + s[1] / 2, innerZ, s[2], EY)
    }

    // Visible front edges are banded to match the fronts, so the reveals read as shadow lines
    if (c.zones.some((z) => z.type !== 'open' && z.type !== 'hood'))
      for (const p of parts.filter((q) => ['sideL', 'sideR', 'bottom', 'top'].includes(q.id))) edgeBand(p)

    if (B) {
      const cut = { material: `Trasera ${B} mm`, edges: 'No lleva', edgeMm: 0 }
      if (groove) {
        const bh = c.topMode === 'panel' ? h - 2 * T + 2 * GROOVE : h - T + GROOVE
        add('back', 'Trasera', 'back', [ix - GROOVE, y0 + T - GROOVE, z0 + BACK_INSET], [innerW + 2 * GROOVE, bh, B], [0, 0, -EZ], { cut })
        // Groove marks on the inner faces
        const dark = { color: '#3b3733', surface: 'matte' as Surface }
        add('grL', 'Ranura', 'carcass', [ix - 0.3, y0 + T, z0 + BACK_INSET], [0.6, h - T, B], [-EX, 0, 0], { ...dark, parent: 'sideL' })
        add('grR', 'Ranura', 'carcass', [ix + innerW - 0.3, y0 + T, z0 + BACK_INSET], [0.6, h - T, B], [EX, 0, 0], { ...dark, parent: 'sideR' })
        add('grB', 'Ranura', 'carcass', [ix, y0 + T - 0.3, z0 + BACK_INSET], [innerW, 0.6, B], [0, -EY, 0], { ...dark, parent: 'bottom' })
      } else {
        add('back', 'Trasera', 'back', [xl + 1, y0 + 1, z0], [w - 2, h - 2, B], [0, 0, -EZ], { cut })
      }
    }
  }

  // ── legs or wall hangers
  if (corner) {
    // see cornerParts below
  } else if (c.kind === 'wall') {
    for (const [i, x] of [ix + 2, ix + innerW - 42].entries())
      add(`hang${i}`, 'Colgador regulable', 'support', [x, y0 + h - T - 62, innerZ], [40, 58, 22], [0, 60, 220],
        { ...metal, hw: { name: 'Colgador regulable para mueble alto', n: 1 } })
  } else if (y0 > 0) {
    const xs = w > 900 ? [60, w / 2, w - 60] : [60, w - 60]
    xs.forEach((x, i) =>
      [70, d - 90].forEach((z, j) =>
        add(`leg${i}${j}`, 'Pata regulable', 'support', [xl + x - 22, 0, z0 + z - 22], [44, y0, 44], [0, -EY - 130, 0],
          { shape: 'cylY', color: '#2b2d2f', surface: 'matte', hw: { name: `Pata regulable ${y0} mm`, n: 1 } })))
  }

  // ── fronts helpers
  const fx0 = xl + (c.blindSide === 'left' ? c.blind : 0)
  const fw = w - c.blind
  const floorY = ext.y0

  const frontPanel = (id: string, name: string, x: number, y: number, pw: number, ph: number, explode: V3, motion?: Motion, glass = false) => {
    const cut = { material: `Tablero frente ${F} mm`, edges: '4 lados', edgeMm: 2 * (pw + ph) }
    if (glass) {
      const m = Math.min(60, pw / 4, ph / 4)
      const o = { ...frontMat, motion, front: true, cut }
      add(`${id}-ml`, 'Montante puerta vitrina', 'fronts', [x, y, zf], [m, ph, F], explode, o)
      add(`${id}-mr`, 'Montante puerta vitrina', 'fronts', [x + pw - m, y, zf], [m, ph, F], explode, o)
      add(`${id}-tb`, 'Travesaño puerta vitrina', 'fronts', [x + m, y, zf], [pw - 2 * m, m, F], explode, o)
      add(`${id}-tt`, 'Travesaño puerta vitrina', 'fronts', [x + m, y + ph - m, zf], [pw - 2 * m, m, F], explode, o)
      add(`${id}-gl`, 'Vidrio 4 mm', 'fronts', [x + m - 6, y + m - 6, zf + F / 2 - 2], [pw - 2 * m + 12, ph - 2 * m + 12, 4], explode,
        { color: '#cfe0e2', surface: 'glass', motion, front: true, cut: { material: 'Vidrio 4 mm', edges: 'Pulido', edgeMm: 0 } })
      return
    }
    const shaker = c.frontStyle === 'shaker' && ph > 160 && pw > 160
    const r = shaker ? 6 : 0 // depth of the milled recess
    add(id, name, 'fronts', [x, y, zf], [pw, ph, F - r], explode, { ...frontMat, motion, front: true, cut })
    // The cut list must show the raw board, not the thickness left after milling
    if (shaker) {
      const m = 62
      const o = { ...frontMat, motion, front: true, parent: id }
      const z = zf + F - r
      add(`${id}-a`, name, 'fronts', [x, y, z], [m, ph, r], explode, o)
      add(`${id}-b`, name, 'fronts', [x + pw - m, y, z], [m, ph, r], explode, o)
      add(`${id}-c`, name, 'fronts', [x + m, y, z], [pw - 2 * m, m, r], explode, o)
      add(`${id}-d`, name, 'fronts', [x + m, y + ph - m, z], [pw - 2 * m, m, r], explode, o)
    }
  }

  const H = c.handle
  const handleOut = 110
  const handle = (id: string, x: number, y: number, pw: number, ph: number, mode: 'vertical' | 'horizontal', opens: 'left' | 'right' | null, explode: V3, motion?: Motion) => {
    if (H.type === 'none' || H.type === 'gola') return
    const ex: V3 = [explode[0], explode[1], explode[2] + handleOut]
    const mat = { color: H.color, surface: 'metal' as Surface, motion, front: true }
    const face = zf + F
    const low = floorY + y + ph / 2 > 1250 // handle sits at the lower edge
    const spans = floorY + y < 900 && floorY + y + ph > 1250
    if (H.type === 'bar') {
      const horizontal = mode === 'horizontal'
      const len = Math.min(H.length, (horizontal ? pw : ph) - 60)
      const cx = horizontal ? x + pw / 2 : opens === 'left' ? x + 42 : x + pw - 42
      const cy = horizontal
        ? (ph < 200 ? y + ph / 2 : low ? y + 45 : y + ph - 45)
        : spans ? 1050 - floorY : low ? y + 45 + len / 2 : y + ph - 45 - len / 2
      const size: V3 = horizontal ? [len, 12, 12] : [12, len, 12]
      add(id, 'Tirador de barra', 'handles', [cx - size[0] / 2, cy - size[1] / 2, face + 24], size, ex,
        { ...mat, shape: horizontal ? 'cylX' : 'cylY', hw: { name: `Tirador de barra ${H.length} mm`, n: 1 } })
      for (const s of [-1, 1]) {
        const o = s * (len / 2 - 18)
        add(`${id}-p${s}`, 'Tirador de barra', 'handles', [cx + (horizontal ? o : 0) - 4, cy + (horizontal ? 0 : o) - 4, face], [8, 8, 30], ex,
          { ...mat, shape: 'cylZ', parent: id })
      }
      return
    }
    const cx = mode === 'horizontal' ? x + pw / 2 : opens === 'left' ? x + 42 : x + pw - 42
    const cy = mode === 'horizontal' ? (ph < 200 ? y + ph / 2 : low ? y + 50 : y + ph - 50) : spans ? 1050 - floorY : low ? y + 60 : y + ph - 60
    if (H.type === 'knob') {
      add(id, 'Pomo', 'handles', [cx - 16, cy - 16, face + 14], [32, 32, 14], ex, { ...mat, shape: 'cylZ', hw: { name: 'Pomo Ø32 mm', n: 1 } })
      add(`${id}-p`, 'Pomo', 'handles', [cx - 6, cy - 6, face], [12, 12, 16], ex, { ...mat, shape: 'cylZ', parent: id })
    } else {
      const l = Math.min(96, pw - 40)
      add(id, 'Tirador de concha', 'handles', [cx - l / 2, cy + 8, face], [l, 5, 26], ex, { ...mat, hw: { name: 'Tirador de concha 96 mm', n: 1 } })
      add(`${id}-p`, 'Tirador de concha', 'handles', [cx - l / 2, cy - 16, face + 21], [l, 26, 5], ex, { ...mat, parent: id })
    }
  }

  // ── L-shaped corner: drawn with the second leg on the left and mirrored if it goes on the right
  if (corner) {
    const L = c.ret, D = d, inner = h - T, yb = y0 + T
    const ell = (id: string, name: string, step: StepKey, y: number, gap: number, explode: V3) => {
      const front = [w - T - D - gap, L - T - D - gap]
      const board: [number, number] = [w - 2 * T - 2 * gap, L - 2 * T - 2 * gap]
      add(id, name, step, [T + gap, y, T + gap], [board[0], T, D - T - gap], explode, { cut: { material: `Tablero cuerpo ${T} mm`, edges: '2 frontales', edgeMm: front[0] + front[1], board } })
      add(`${id}-r`, name, step, [T + gap, y, D], [D - T - gap, T, front[1]], explode, { parent: id })
    }
    const screws = (id: string, y: number, dy: number) => {
      for (const [i, z] of [60, D / 2, D - 60].entries())
        add(`${id}-x${i}`, 'Tornillo confirmat 7×50', 'carcass', [w - 50, y - 4, z], [50, 8, 8], [EX + 130, dy, 0], { shape: 'cylX', color: '#8b8f92', surface: 'metal', hw: { name: 'Tornillo confirmat 7×50', n: 1 } })
      for (const [i, x] of [60, D / 2, D - 60].entries())
        add(`${id}-z${i}`, 'Tornillo confirmat 7×50', 'carcass', [x, y - 4, L - 50], [8, 8, 50], [0, dy, EX + 130], { shape: 'cylZ', color: '#8b8f92', surface: 'metal', hw: { name: 'Tornillo confirmat 7×50', n: 1 } })
    }
    add('sideR', 'Costado', 'carcass', [w - T, y0, 0], [T, h, D], [EX, 0, 0], body('1 frontal', h))
    add('sideL', 'Costado', 'carcass', [0, y0, L - T], [D, h, T], [0, 0, EX], body('1 frontal', h))
    ell('bottom', 'Base en L', 'carcass', y0, 0, [0, -EY, 0])
    screws('bottom', y0 + T / 2, -EY)
    add('back', 'Panel trasero', 'back', [0, y0, 0], [w - T, h, T], [0, 0, -EZ], body('No lleva', 0))
    add('back2', 'Panel trasero', 'back', [0, y0, T], [T, h, L - 2 * T], [-EZ, 0, 0], body('No lleva', 0))
    if (c.topMode === 'panel') { ell('top', 'Tapa en L', 'top', y0 + h - T, 0, [0, EY, 0]); screws('top', y0 + h - T / 2, EY) } else {
      add('railF', 'Travesaño superior', 'top', [D, y0 + h - T, D - 100], [w - T - D, T, 100], [0, EY, 0], body('1 frontal', w - T - D))
      add('railB', 'Travesaño superior', 'top', [D - 100, y0 + h - T, D - 100], [100, T, L - T - D + 100], [0, EY, 0], body('1 frontal', L - T - D + 100))
    }
    if (c.kind === 'wall') {
      for (const [i, min] of ([[w - T - 60, 0, T], [T, 0, L - T - 60]] as V3[]).entries())
        add(`hang${i}`, 'Colgador regulable', 'support', [min[0], y0 + h - T - 62, min[2]], i ? [22, 58, 40] : [40, 58, 22], [0, 60, 0], { ...metal, hw: { name: 'Colgador regulable para mueble alto', n: 1 } })
    } else if (y0 > 0) {
      for (const [i, [x, z]] of [[60, 60], [w - 60, 60], [w - 60, D - 70], [60, L - 60], [D - 70, L - 60], [D - 70, D - 70]].entries())
        add(`leg${i}`, 'Pata regulable', 'support', [x - 22, 0, z - 22], [44, y0, 44], [0, -EY - 130, 0], { shape: 'cylY', color: '#2b2d2f', surface: 'matte', hw: { name: `Pata regulable ${y0} mm`, n: 1 } })
      const mat: Extra = { color: c.plinthColor, surface: 'matte' }
      add('plinth', 'Zócalo', 'finish', [D - 60, 0, D - 60], [w - D + 60, y0 - 4, 16], [0, -EY - 40, EZ * 0.8], { ...mat, cut: { material: 'Zócalo 16 mm', edges: '1 superior', edgeMm: w - D + 60 } })
      add('plinth2', 'Zócalo', 'finish', [D - 60, 0, D - 44], [16, y0 - 4, L - D + 44], [EZ * 0.8, -EY - 40, 0], { ...mat, cut: { material: 'Zócalo 16 mm', edges: '1 superior', edgeMm: L - D + 44 } })
    }
    const n = c.zones[0]?.shelves ?? 0
    for (let k = 0; k < n; k++) {
      const y = yb + ((k + 1) * (inner - T - n * T)) / (n + 1) + k * T, dy = (k - (n - 1) / 2) * 60
      ell(`z0-sh${k}`, 'Balda en L', 'shelves', y, 1, [0, dy, 0])
      for (const [i, [x, z]] of [[w - T - 10, 60], [w - T - 10, D - 60], [60, T - 6], [60, L - T - 10], [D - 60, L - T - 10]].entries())
        add(`z0-sh${k}-p${i}`, 'Soporte de balda', 'shelves', [x, y - 5, z], [5, 5, 16], [0, dy, 0], { ...metal, shape: 'cylZ', hw: { name: 'Soporte de balda Ø5 mm', n: 1 } })
    }
    // Two leaves meet at the inner corner; the first one covers the joint
    const glass = c.zones[0]?.glass ?? false, gola = H.type === 'gola' ? GOLA : 0, golaLow = floorY + y0 + h / 2 > 1250
    const fy = y0 + GAP / 2 + (golaLow ? gola : 0), fh = h - GAP - gola
    const ax = D + 1, aw = w - GAP / 2 - ax, bz = D + F + GAP, bl = L - GAP / 2 - bz
    const outA: V3 = [60, 0, EZ + 160], outB: V3 = [EZ + 160, 0, 60]
    const turnA: Motion = { type: 'hinge', axis: 'y', pivot: [ax + aw, 0, D], angle: 100 }, turnB: Motion = { type: 'hinge', axis: 'y', pivot: [D, 0, bz + bl], angle: -100 }
    frontPanel('z0-d0', 'Puerta', ax, fy, aw, fh, outA, turnA, glass)
    handle('z0-d0-h', ax, fy, aw, fh, 'vertical', 'left', outA, turnA)
    // The second leaf is the same panel turned a quarter: built flat, then swapped onto the other leg
    const from = parts.length
    frontPanel('ret-d', 'Puerta', bz, fy, bl, fh, [outB[2], 0, outB[0]], undefined, glass)
    for (const p of parts.slice(from)) {
      p.pos = [p.pos[2], p.pos[1], p.pos[0]]
      p.size = [p.size[2], p.size[1], p.size[0]]
      p.explode = [p.explode[2], p.explode[1], p.explode[0]]
      p.motion = turnB
    }
    if (gola) {
      const y = golaLow ? y0 : y0 + h - GOLA, o: Extra = { color: H.color, surface: 'metal' }
      add('z0-gola', 'Perfil gola', 'handles', [ax, y, D - 1], [aw, GOLA, 5], [0, 0, EZ * 0.6], { ...o, hw: { name: `Perfil gola ${round1(aw)} mm`, n: 1 } })
      add('ret-gola', 'Perfil gola', 'handles', [D - 1, y, bz], [5, GOLA, bl], [EZ * 0.6, 0, 0], { ...o, hw: { name: `Perfil gola ${round1(bl)} mm`, n: 1 } })
    }
    const count = hingeCount(fh), m = Math.min(100, fh / 4)
    for (let k = 0; k < count; k++) {
      const y = fy + m + (k * (fh - 2 * m)) / (count - 1), hw = { name: 'Bisagra de cazoleta 35 mm', n: 1 }
      add(`z0-d0-b${k}`, hw.name, 'fronts', [ax + aw - 39.5, y - 17.5, D - 3], [35, 35, 12], outA, { ...metal, shape: 'cylZ', motion: turnA, front: true, hw })
      add(`ret-d-b${k}`, hw.name, 'fronts', [D - 3, y - 17.5, bz + bl - 39.5], [12, 35, 35], outB, { ...metal, shape: 'cylX', motion: turnB, front: true, hw })
    }
    if (c.blindSide === 'left') return parts
    return parts.map((p) => ({
      ...p, pos: [w - p.pos[0], p.pos[1], p.pos[2]], explode: [-p.explode[0], p.explode[1], p.explode[2]],
      ...(p.motion?.type === 'hinge' && { motion: { ...p.motion, angle: -p.motion.angle, pivot: [w - p.motion.pivot[0], p.motion.pivot[1], p.motion.pivot[2]] } }),
    }))
  }

  // ── zones, top to bottom
  const drawersTotal = c.zones.filter((z) => z.type === 'drawer').length
  let drawerNo = 0
  let yTop = y0 + h
  const divided = (i: number) => i > 0 && i < c.zones.length && !(c.zones[i - 1].type === 'drawer' && c.zones[i].type === 'drawer') && !isDishwasher

  c.zones.forEach((zone, i) => {
    const zt = yTop
    const zb = zt - heights[i]
    yTop = zb
    const it = i === 0 ? y0 + h - T : divided(i) ? zt - T / 2 : zt // inner top
    const ib = i === c.zones.length - 1 ? y0 + T : divided(i + 1) ? zb + T / 2 : zb // inner bottom
    const ih = it - ib
    // Spread the zones vertically when exploded
    const sy = ((zt + zb) / 2 - (y0 + h / 2)) * 0.45
    const id = `z${i}`

    if (divided(i)) {
      const y = zt - T / 2
      const dy = (zt - (y0 + h / 2)) * 0.45
      add(`div${i}`, 'Balda fija', 'top', [ix, y, innerZ], [innerW, T, innerD], [0, dy, 0], body('1 frontal', innerW))
      if (zone.type !== 'open' && c.zones[i - 1].type !== 'open') edgeBand(parts.at(-1)!)
      join(`div${i}`, 'top', y + T / 2, innerZ, innerD, 0)
    }

    // Front area of this zone. A gola profile takes a strip off the opening edge.
    const hasFront = zone.type === 'door' || zone.type === 'drawer' || zone.type === 'fridge' || zone.type === 'pullout' || zone.type === 'bins'
    const gola = H.type === 'gola' && hasFront
    const golaLow = floorY + (zt + zb) / 2 > 1250
    const fy = zb + GAP / 2 + (gola && golaLow ? GOLA : 0)
    const fh = heights[i] - GAP - (gola ? GOLA : 0)
    if (gola)
      add(`${id}-gola`, 'Perfil gola', 'handles', [fx0, golaLow ? zb : zt - GOLA, zf - 1], [fw, GOLA, 5], [0, sy, EZ * 0.6],
        { color: H.color, surface: 'metal', hw: { name: `Perfil gola ${round1(fw)} mm`, n: 1 } })

    const doors = (step: (j: number) => string) => {
      const n = zone.hinge === 'up' ? 1 : zone.doors
      const pw = fw / n - GAP
      for (let j = 0; j < n; j++) {
        const x = fx0 + GAP / 2 + j * (fw / n)
        const side = zone.hinge === 'up' ? 'up' : n === 2 ? (j === 0 ? 'left' : 'right') : zone.hinge
        const motion: Motion = side === 'up'
          ? { type: 'hinge', axis: 'x', pivot: [0, fy + fh, zf], angle: -95 }
          : { type: 'hinge', axis: 'y', pivot: [side === 'left' ? x : x + pw, 0, zf], angle: side === 'left' ? -100 : 100 }
        const spread = n === 2 ? (j ? 1 : -1) * 50 : 0
        const explode: V3 = [spread, sy, EZ + 160]
        const did = step(j)
        frontPanel(did, 'Puerta', x, fy, pw, fh, explode, motion, zone.glass)
        handle(`${did}-h`, x, fy, pw, fh, side === 'up' ? 'horizontal' : 'vertical', side === 'left' ? 'right' : 'left', explode, motion)

        const count = side === 'up' ? 2 : hingeCount(fh)
        for (let k = 0; k < count; k++) {
          const hingeHw = side === 'up' ? 'Compás elevador' : 'Bisagra de cazoleta 35 mm'
          if (side === 'up') {
            add(`${did}-b${k}`, hingeHw, 'fronts', [k ? ix + innerW - 14 : ix, fy + fh - 130, zf - 190], [14, 90, 180], [0, sy, 150],
              { ...metal, hw: { name: hingeHw, n: 1 } })
            continue
          }
          const m = Math.min(100, fh / 4)
          const y = fy + m + (k * (fh - 2 * m)) / (count - 1)
          const cx = side === 'left' ? x + 22 : x + pw - 22
          add(`${did}-b${k}`, hingeHw, 'fronts', [cx - 17.5, y - 17.5, zf - 3], [35, 35, 12], explode,
            { ...metal, shape: 'cylZ', motion, front: true, hw: { name: hingeHw, n: 1 } })
          const ax = side === 'left' ? Math.max(ix, x) : Math.min(ix + innerW, x + pw) - 14
          add(`${did}-a${k}`, hingeHw, 'fronts', [ax, y - 9, zf - 66], [14, 18, 60], [0, sy, 170], { ...metal, parent: `${did}-b${k}` })
        }
      }
    }

    const shelves = (n: number) => {
      for (let k = 0; k < n; k++) {
        const y = ib + ((k + 1) * (ih - n * T)) / (n + 1) + k * T
        const dy = sy + (k - (n - 1) / 2) * 30
        const sid = `${id}-sh${k}`
        add(sid, 'Balda regulable', 'shelves', [ix + 1, y, innerZ + 5], [innerW - 2, T, innerD - 25], [0, dy, 90], body('1 frontal', innerW - 2))
        for (const [s, dir] of [['l', -1], ['r', 1]] as const) {
          for (const [q, z] of [innerZ + 45, zf - 60].entries()) {
            add(`${sid}-p${s}${q}`, 'Soporte de balda', 'shelves', [dir < 0 ? ix - 6 : ix + innerW - 10, y - 5, z], [16, 5, 5], [dir * EX * 0.55, dy, 0],
              { ...metal, shape: 'cylX', hw: { name: 'Soporte de balda Ø5 mm', n: 1 } })
            // System 32 drilling around each shelf
            for (let m = -3; m <= 3; m++) {
              const hy = y - 5 + m * 32
              if (hy > ib + 20 && hy < it - 20)
                add(`${sid}-o${s}${q}${m}`, 'Taladro Ø5', 'carcass', [dir < 0 ? ix - 0.5 : ix + innerW - 0.5, hy, z], [1, 5, 5], [dir * EX, 0, 0],
                  { shape: 'cylX', color: '#2d2a27', surface: 'matte', parent: dir < 0 ? 'sideL' : 'sideR' })
            }
          }
        }
      }
    }

    switch (zone.type) {
      case 'door':
        shelves(zone.shelves)
        doors((j) => `${id}-d${j}`)
        break
      case 'open':
        shelves(zone.shelves)
        break
      case 'fixed':
        frontPanel(`${id}-f`, 'Frente fijo', fx0 + GAP / 2, fy, fw - GAP, fh, [0, sy, EZ + 160])
        break

      case 'drawer': {
        // Behind a blind corner the runner needs its own upright
        let rx = ix, rw = innerW
        if (c.blind > 0) {
          rw = fw - T - T
          rx = c.blindSide === 'left' ? fx0 + T : ix
          add(`${id}-pil`, 'Pilastra interior', 'top', [c.blindSide === 'left' ? fx0 : fx0 + fw - T, ib, innerZ], [T, ih, innerD], [0, sy, 0], body('1 frontal', ih))
        }
        const nl = clamp(Math.floor((innerD - 10) / 50) * 50, 100, 600)
        const bw = rw - 2 * RUNNER
        const bh = clamp(Math.min(fh - 70, ih - 45), 50, 240)
        const by = Math.max(ib, zb) + 22
        const bx = rx + RUNNER
        const bz = zf - nl
        // Lower drawers open further so every one stays visible
        const motion: Motion = { type: 'slide', dist: nl * (drawersTotal > 1 ? 0.3 + (0.5 * drawerNo) / (drawersTotal - 1) : 0.7) }
        const out = nl + 120
        const cut = (e: string, mm: number) => ({ material: `Tablero cajón ${DRAWER_T} mm`, edges: e, edgeMm: mm })
        const o = { motion }
        const gaveta = heights[i] >= 240
        const n = gaveta ? 'gaveta' : 'cajón'
        add(`${id}-bl`, `Lateral de ${n}`, 'drawers', [bx, by, bz], [DRAWER_T, bh, nl], [-90, sy, out], { ...o, cut: cut('1 superior', nl) })
        add(`${id}-br`, `Lateral de ${n}`, 'drawers', [bx + bw - DRAWER_T, by, bz], [DRAWER_T, bh, nl], [90, sy, out], { ...o, cut: cut('1 superior', nl) })
        const cw = bw - 2 * DRAWER_T
        add(`${id}-bf`, `Contrafrente de ${n}`, 'drawers', [bx + DRAWER_T, by, zf - DRAWER_T], [cw, bh, DRAWER_T], [0, sy, out + 100], { ...o, cut: cut('1 superior', cw) })
        add(`${id}-bb`, `Trasera de ${n}`, 'drawers', [bx + DRAWER_T, by, bz], [cw, bh, DRAWER_T], [0, sy, out - 100], { ...o, cut: cut('1 superior', cw) })
        add(`${id}-bo`, `Fondo de ${n}`, 'drawers', [bx + DRAWER_T - GROOVE, by + 10, bz + DRAWER_T - GROOVE], [cw + 2 * GROOVE, 8, nl - 2 * DRAWER_T + 2 * GROOVE], [0, sy - 70, out],
          { ...o, cut: { material: 'Fondo cajón 8 mm', edges: 'No lleva', edgeMm: 0 } })
        for (const [s, x] of [['l', rx], ['r', rx + rw - 12]] as const)
          add(`${id}-g${s}`, 'Guía de extracción', 'drawers', [x, by + bh / 2 - 22, bz], [12, 45, nl], [s === 'l' ? -EX * 0.4 : EX * 0.4, sy, 60],
            { ...metal, hw: { name: `Guía de extracción total ${nl} mm (par)`, n: 0.5 } })
        const explode: V3 = [0, sy, out + 300]
        frontPanel(`${id}-f`, `Frente de ${n}`, fx0 + GAP / 2, fy, fw - GAP, fh, explode, motion)
        handle(`${id}-h`, fx0 + GAP / 2, fy, fw - GAP, fh, 'horizontal', null, explode, motion)
        drawerNo++
        break
      }

      case 'pullout':
      case 'bins': {
        const bins = zone.type === 'bins'
        const nl = clamp(Math.floor((innerD - 10) / 50) * 50, 100, 600), bz = zf - nl
        const motion: Motion = { type: 'slide', dist: nl * 0.75 }
        const ex: V3 = [0, sy, nl + 160], out: V3 = [0, sy, nl + 420]
        const x = ix + 14, bw = innerW - 28, base = ib + 24
        const name = bins ? 'Carro de cubos de reciclaje' : 'Carro extraíble con cestas'
        const wire = { ...metal, motion, parent: id }
        add(id, name, 'drawers', [x, base, bz], [bw, 12, nl], ex, { ...metal, motion, hw: { name: `${name} para hueco de ${Math.round(innerW)} mm`, n: 1 } })
        if (bins) {
          const n = clamp(Math.floor(nl / 230), 1, 3), l = (nl - 20) / n
          for (let k = 0; k < n; k++)
            add(`${id}-c${k}`, '', 'drawers', [x + 12, base + 12, bz + 8 + k * l], [bw - 24, Math.min(ih - 90, 420), l - 8], ex, { color: ['#5f6668', '#7c8a5a', '#54708a'][k], surface: 'matte', motion, parent: id })
        } else {
          for (const [k, z] of [bz + 2, zf - 14].entries()) add(`${id}-u${k}`, '', 'drawers', [x + bw / 2 - 6, base + 12, z], [12, ih - 60, 12], ex, wire)
          const n = clamp(Math.round(ih / 340), 2, 6), gap = (ih - 80) / n
          for (let k = 0; k < n; k++) {
            const y = base + (k ? k * gap : 14)
            if (k) add(`${id}-t${k}`, '', 'drawers', [x, y, bz], [bw, 8, nl], ex, wire)
            for (const [q, px] of [x, x + bw - 5].entries()) add(`${id}-s${k}${q}`, '', 'drawers', [px, y + 50, bz], [5, 5, nl], ex, wire)
          }
        }
        frontPanel(`${id}-f`, bins ? 'Frente de cubos' : 'Frente extraíble', fx0 + GAP / 2, fy, fw - GAP, fh, out, motion)
        handle(`${id}-h`, fx0 + GAP / 2, fy, fw - GAP, fh, 'horizontal', null, out, motion)
        break
      }

      case 'oven':
      case 'microwave': {
        const oven = zone.type === 'oven'
        const name = oven ? 'Horno' : 'Microondas'
        const ex: V3 = [0, sy, innerD + 260]
        const bw = Math.min(innerW - 6, 560)
        const black = { color: '#141517', surface: 'gloss' as Surface, parent: id }
        add(id, name, 'appliances', [ix + (innerW - bw) / 2, ib + 2, zf - Math.min(innerD - 30, oven ? 545 : 380)], [bw, ih - 10, Math.min(innerD - 30, oven ? 545 : 380)], ex,
          { color: '#4a4d50', surface: 'metal' })
        const x = fx0 + GAP / 2, pw = fw - GAP
        const strip = oven ? 88 : 0
        add(`${id}-fr`, name, 'appliances', [x, fy, zf], [oven ? pw : pw - 110, fh - strip, F], ex, black)
        if (oven) {
          add(`${id}-st`, name, 'appliances', [x, fy + fh - strip + 2, zf], [pw, strip - 2, F], ex, { ...metal, parent: id })
          add(`${id}-di`, name, 'appliances', [x + pw / 2 - 60, fy + fh - 64, zf + F], [120, 40, 1], ex, black)
          for (const s of [-1, 1])
            add(`${id}-k${s}`, name, 'appliances', [x + pw / 2 + s * 170 - 19, fy + fh - 63, zf + F], [38, 38, 20], ex, { ...metal, shape: 'cylZ', parent: id })
          add(`${id}-wi`, name, 'appliances', [x + 60, fy + 60, zf + F], [pw - 120, fh - strip - 170, 1], ex, { ...black, color: '#2a2422' })
        } else {
          add(`${id}-st`, name, 'appliances', [x + pw - 108, fy, zf], [108, fh, F], ex, { ...metal, parent: id })
          add(`${id}-di`, name, 'appliances', [x + pw - 90, fy + fh - 70, zf + F], [72, 34, 1], ex, black)
        }
        add(`${id}-ha`, name, 'appliances', oven ? [x + 50, fy + fh - strip - 48, zf + F + 28] : [x + pw - 140, fy + 40, zf + F + 22],
          oven ? [pw - 100, 14, 14] : [14, fh - 80, 14], ex, { ...metal, shape: oven ? 'cylX' : 'cylY', parent: id })
        break
      }

      case 'fridge': {
        const s = 28, g = 6
        const ex: V3 = [0, sy, innerD + 180]
        const x = ix + g, bw = innerW - 2 * g, by = ib + 4, bh = ih - 10, bd = innerD - 30, bz = zf - bd - 4
        const white = { color: '#eef1f2', surface: 'gloss' as Surface }
        add(id, 'Frigorífico integrable', 'appliances', [x, by, bz], [bw, bh, s], ex, white)
        add(`${id}-l`, '', 'appliances', [x, by, bz + s], [s, bh, bd - s], ex, { ...white, parent: id })
        add(`${id}-r`, '', 'appliances', [x + bw - s, by, bz + s], [s, bh, bd - s], ex, { ...white, parent: id })
        add(`${id}-b`, '', 'appliances', [x + s, by, bz + s], [bw - 2 * s, s, bd - s], ex, { ...white, parent: id })
        add(`${id}-t`, '', 'appliances', [x + s, by + bh - s, bz + s], [bw - 2 * s, s, bd - s], ex, { ...white, parent: id })
        const n = Math.max(2, Math.round(bh / 280))
        for (let k = 1; k < n; k++)
          add(`${id}-g${k}`, '', 'appliances', [x + s, by + (k * bh) / n, bz + s], [bw - 2 * s, 6, bd - 90], ex, { color: '#bcd4da', surface: 'glass', parent: id })
        doors((j) => `${id}-d${j}`)
        break
      }

      case 'dishwasher': {
        const ex: V3 = [0, 0, 300]
        add(id, 'Lavavajillas integrable', 'appliances', [xl + 3, y0, z0 + 20], [w - 6, h - 6, d - 24], ex, { color: '#aeb3b6', surface: 'metal' })
        add(`${id}-in`, '', 'appliances', [xl + 25, y0 + 40, zf - 5], [w - 50, h - 90, 2], ex, { color: '#3a3e41', surface: 'metal', parent: id })
        const motion: Motion = { type: 'hinge', axis: 'x', pivot: [0, y0, zf], angle: 80 }
        const out: V3 = [0, 0, EZ + 400]
        frontPanel(`${id}-f`, 'Panel de lavavajillas', fx0 + GAP / 2, fy, fw - GAP, fh, out, motion)
        handle(`${id}-h`, fx0 + GAP / 2, fy, fw - GAP, fh, 'horizontal', null, out, motion)
        break
      }

      case 'hood': {
        const ex: V3 = [0, sy - 60, 320]
        add(id, 'Campana extractora', 'appliances', [ix + 3, zb + 4, innerZ + 10], [innerW - 6, Math.max(20, it - zb - 14), innerD - 14], ex, metal)
        add(`${id}-f`, '', 'appliances', [xl + GAP / 2, fy, zf], [w - GAP, fh, F], ex, { ...metal, parent: id })
        add(`${id}-l`, '', 'appliances', [xl + w / 2 - 120, zb - 1, zf - 70], [240, 5, 24], ex, { color: '#fff6df', surface: 'gloss', parent: id })
        break
      }
    }
  })

  // ── blind corner, fillers, end panels, plinth
  const front4 = (a: number, b: number): Extra => ({ ...frontMat, cut: { material: `Tablero frente ${F} mm`, edges: '4 lados', edgeMm: 2 * (a + b) } })
  if (c.blind > 0)
    add('blind', 'Panel ciego', 'fronts', [c.blindSide === 'left' ? xl : xl + w - c.blind, y0, zf], [c.blind - GAP / 2, h, F], [c.blindSide === 'left' ? -60 : 60, 0, EZ], { ...front4(c.blind, h), front: true })
  if (c.fillerL > 0)
    add('fillL', 'Regleta', 'finish', [0, y0, zf], [c.fillerL - GAP / 2, h, F], [-EX - 260, 0, EZ * 0.6], front4(c.fillerL, h))
  if (c.fillerR > 0)
    add('fillR', 'Regleta', 'finish', [ext.w - c.fillerR + GAP / 2, y0, zf], [c.fillerR - GAP / 2, h, F], [EX + 260, 0, EZ * 0.6], front4(c.fillerR, h))
  if (c.sideL) add('endL', 'Costado visto', 'finish', [c.fillerL, 0, 0], [F, ext.h, ext.d], [-EX - 280, 0, 0], front4(ext.h, ext.d))
  if (c.sideR) add('endR', 'Costado visto', 'finish', [xl + w, 0, 0], [F, ext.h, ext.d], [EX + 280, 0, 0], front4(ext.h, ext.d))
  if (c.backPanel) add('backP', 'Trasera vista', 'finish', [xl, 0, 0], [w, ext.h, F], [0, 0, -EZ - 220], front4(w, ext.h))
  if (y0 > 0) {
    const px0 = c.sideL ? xl : 0
    const px1 = c.sideR ? xl + w : ext.w
    add('plinth', 'Zócalo', 'finish', [px0, 0, zf - 60], [px1 - px0, y0 - 4, 16], [0, -EY - 40, EZ * 0.8],
      { color: c.plinthColor, surface: 'matte', cut: { material: 'Zócalo 16 mm', edges: '1 superior', edgeMm: px1 - px0 } })
  }

  // ── equipment on the worktop
  if (c.equipment !== 'none') {
    const r = equipmentRect(c)
    const yc = y0 + h
    const yw = yc + worktopT
    const ex: V3 = [0, EY + 230, 0]
    if (c.equipment === 'hob') {
      add('hob', 'Placa de cocción', 'appliances', [r.x, yw, r.z], [r.w, 6, r.d], ex, { color: '#121314', surface: 'gloss' })
      const rings: [number, number, number][] = [[0.22, 0.3, 180], [0.22, 0.72, 145], [0.78, 0.3, 145], [0.78, 0.72, 210]]
      rings.forEach(([u, v, dia], i) => {
        const at = (s: number, y: number, color: string) =>
          add(`hob-${i}-${s}`, '', 'appliances', [r.x + r.w * u - s / 2, yw + y, r.z + r.d * v - s / 2], [s, 0.6, s], ex, { shape: 'cylY', color, surface: 'gloss', parent: 'hob' })
        at(dia, 5.8, '#6d7174')
        at(dia - 5, 6.1, '#121314')
      })
    } else {
      const s = 4, bh = 190
      const o = { ...metal, parent: 'sink' }
      add('sink', 'Fregadero', 'appliances', [r.x, yc - bh, r.z], [r.w, s, r.d], ex, metal)
      add('sink-l', '', 'appliances', [r.x - s, yc - bh, r.z], [s, bh, r.d], ex, o)
      add('sink-r', '', 'appliances', [r.x + r.w, yc - bh, r.z], [s, bh, r.d], ex, o)
      add('sink-b', '', 'appliances', [r.x, yc - bh, r.z - s], [r.w, bh, s], ex, o)
      add('sink-f', '', 'appliances', [r.x, yc - bh, r.z + r.d], [r.w, bh, s], ex, o)
      add('sink-d', '', 'appliances', [r.x + r.w / 2 - 45, yc - bh + s, r.z + r.d / 2 - 45], [90, 2, 90], ex, { ...o, shape: 'cylY', color: '#6f7376' })
      const tx = r.x + r.w / 2, tz = r.z - 45
      const tap = { color: H.type === 'none' ? EQUIPMENT_STEEL : H.color, surface: 'metal' as Surface, parent: 'sink' }
      add('tap-0', '', 'appliances', [tx - 24, yw, tz - 24], [48, 8, 48], ex, { ...tap, shape: 'cylY' })
      add('tap-1', '', 'appliances', [tx - 12, yw, tz - 12], [24, 330, 24], ex, { ...tap, shape: 'cylY' })
      add('tap-2', '', 'appliances', [tx - 11, yw + 308, tz], [22, 22, 210], ex, { ...tap, shape: 'cylZ' })
      add('tap-3', '', 'appliances', [tx - 11, yw + 255, tz + 188], [22, 75, 22], ex, { ...tap, shape: 'cylY' })
      add('tap-4', '', 'appliances', [tx + 8, yw + 60, tz - 5], [70, 10, 10], ex, { ...tap, shape: 'cylX' })
    }
  }
  return parts
}

// ───────────────────────────── cut list, hardware and assembly

export interface CutRow { no: number; name: string; qty: number; L: number; W: number; T: number; material: string; edges: string; edgeMm: number; ids: string[] }

export function cutList(parts: Part[], frontT = 0): CutRow[] {
  const rows = new Map<string, CutRow>()
  for (const p of parts) {
    if (!p.cut) continue
    const s = (p.cut.board ? [...p.cut.board, Math.min(...p.size)] : [...p.size]).sort((a, b) => b - a).map(round1)
    // Milled fronts are cut from the full board
    const t = p.cut.material.startsWith('Tablero frente') && frontT ? frontT : s[2]
    const key = [p.name, p.cut.material, s[0], s[1], t].join('|')
    const row = rows.get(key)
    if (row) { row.qty++; row.ids.push(p.id); row.edgeMm += p.cut.edgeMm }
    else rows.set(key, { no: rows.size + 1, name: p.name, qty: 1, L: s[0], W: s[1], T: t, material: p.cut.material, edges: p.cut.edges, edgeMm: p.cut.edgeMm, ids: [p.id] })
  }
  return [...rows.values()]
}

export function hardwareList(parts: Part[]): { name: string; qty: number; ids: string[] }[] {
  const m = new Map<string, { name: string; qty: number; ids: string[] }>()
  for (const p of parts) {
    if (!p.hw) continue
    const r = m.get(p.hw.name) ?? { name: p.hw.name, qty: 0, ids: [] }
    r.qty += p.hw.n
    r.ids.push(p.id)
    m.set(p.hw.name, r)
  }
  return [...m.values()]
}

const STEP_TEXT: Record<StepKey, (c: Cabinet) => [string, string]> = {
  carcass: (c) => ['Une la base a los costados', `Apoya los costados con el canto visto hacia ti y fija la base entre ambos con ${c.joint === 'confirmat' ? 'confirmat 7×50, taladrando antes a Ø5' : 'tacos y excéntricas minifix'}.`],
  back: (c) => ['Coloca la trasera', c.backMode === 'groove'
    ? `Desliza la trasera por la ranura de ${GROOVE} mm. Mide las diagonales: si son iguales, el mueble está a escuadra.`
    : 'Presenta la trasera por detrás, iguala las diagonales y clávala cada 150 mm.'],
  top: (c) => [c.topMode === 'panel' ? 'Cierra con la tapa y las baldas fijas' : 'Fija los travesaños superiores', 'Fija las piezas horizontales entre los costados, enrasadas con el canto delantero.'],
  support: (c) => c.kind === 'wall'
    ? ['Monta los colgadores', 'Atornilla un colgador en cada esquina superior trasera. Cuelga el mueble en el carril y nivélalo.']
    : ['Atornilla las patas', 'Vuelca el mueble, atornilla las patas a la base, ponlo de pie y nivélalo.'],
  drawers: () => ['Monta los cajones y sus guías', 'Atornilla las guías a los costados, a escuadra con el canto delantero. Encola los laterales con el contrafrente y la trasera, con el fondo dentro de la ranura.'],
  shelves: () => ['Coloca las baldas', 'Inserta cuatro soportes por balda en los taladros a la misma altura y apoya la balda encima.'],
  appliances: () => ['Instala los electrodomésticos', 'Encastra cada aparato en su hueco y sigue la ventilación y las conexiones que indique su fabricante.'],
  fronts: () => ['Cuelga puertas y frentes', `Encaja las bisagras en sus cazoletas y atornilla los frentes de cajón desde dentro. Regula hasta dejar ${GAP} mm de luz entre frentes.`],
  handles: () => ['Pon los tiradores', 'Marca con una plantilla, taladra desde la cara vista y atornilla desde dentro.'],
  finish: () => ['Remata el mueble', 'Fija costados vistos y regletas desde el interior y encaja el zócalo en las patas.'],
}

export function assemblySteps(c: Cabinet, parts: Part[]) {
  // A grooved back slides in before the top closes the carcass; a nailed one goes on last
  const order: StepKey[] = c.backMode === 'groove'
    ? ['carcass', 'back', 'top', 'support', 'drawers', 'shelves', 'appliances', 'fronts', 'handles', 'finish']
    : ['carcass', 'top', 'back', 'support', 'drawers', 'shelves', 'appliances', 'fronts', 'handles', 'finish']
  return order
    .filter((k) => parts.some((p) => p.step === k))
    .map((key) => {
      const [title, text] = STEP_TEXT[key](c)
      return { key, title, text, parts: parts.filter((p) => p.step === key && !p.parent) }
    })
}

export function toCsv(entries: { code: string; cabinet: Cabinet }[]): string {
  // Leading = + - @ would run as a formula when the file opens in a spreadsheet
  const cell = (v: string | number) => {
    const s = typeof v === 'number' ? String(v).replace('.', ',') : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
    return `"${s.replaceAll('"', '""')}"`
  }
  const lines: (string | number)[][] = [['Código', 'Mueble', 'Pieza', 'Cantidad', 'Largo (mm)', 'Ancho (mm)', 'Grueso (mm)', 'Material', 'Cantos']]
  for (const { code, cabinet: c } of entries) {
    const parts = buildParts(c)
    for (const r of cutList(parts, c.frontT)) lines.push([code, c.name, r.name, r.qty, r.L, r.W, r.T, r.material, r.edges])
    for (const r of hardwareList(parts)) lines.push([code, c.name, r.name, r.qty, '', '', '', 'Herraje', ''])
  }
  return '\uFEFF' + lines.map((l) => l.map(cell).join(';')).join('\r\n')
}

// ───────────────────────────── worktops

export interface Run { rect: Rect; rot: Rot; wall: Wall; y: number; cabs: Cabinet[] }

/** Merges touching base cabinets into continuous worktops. */
export function worktopRuns(cabs: Cabinet[], room: Room, top: Worktop): Run[] {
  const runs: Run[] = []
  const bases = cabs.filter((c) => c.kind === 'base').flatMap((c) => {
    const y = extents(c).h, rot = rotOf(c), [f, leg] = floorRects(c, room)
    if (!leg) return [{ c, f, rot, y, wall: c.wall }]
    // The second leg of an L goes with the cabinets of the wall it runs along
    const turned = ((rot + (c.blindSide === 'left' ? 90 : 270)) % 360) as Rot
    const wall: Wall = turned === 90 && leg.x0 < 5 ? 'left' : turned === 270 && leg.x1 > room.w - 5 ? 'right' : turned === 0 && leg.z0 < 5 ? 'back' : 'free'
    return [{ c, f, rot, y, wall: c.wall }, { c, f: leg, rot: turned, y, wall }]
  })
  const groups = Map.groupBy(bases, ({ wall, f, rot, y }) => [wall, y, rot, rot === 0 ? f.z0 : rot === 90 ? f.x0 : rot === 180 ? f.z1 : f.x1].join())
  for (const list of groups.values()) {
    const [a, b] = list[0].rot % 180 ? (['z0', 'z1'] as const) : (['x0', 'x1'] as const)
    list.sort((p, q) => p.f[a] - q.f[a])
    let run: Run | null = null
    for (const { c, f, rot, y, wall } of list) {
      if (run && f[a] - run.rect[b] <= 3) {
        const r: Rect = run.rect
        run.rect = { x0: Math.min(r.x0, f.x0), z0: Math.min(r.z0, f.z0), x1: Math.max(r.x1, f.x1), z1: Math.max(r.z1, f.z1) }
        run.cabs.push(c)
      } else runs.push((run = { rect: { ...f }, rot, wall, y, cabs: [c] }))
    }
  }
  for (const { rect: r, rot } of runs) {
    if (rot === 0) r.z1 += top.overhang
    else if (rot === 90) r.x1 += top.overhang
    else if (rot === 180) r.z0 -= top.overhang
    else r.x0 -= top.overhang
  }
  // Corners: side runs butt against the back run
  for (const s of runs.filter((r) => r.wall === 'left' || r.wall === 'right'))
    for (const k of runs.filter((r) => r.wall === 'back' && r.y === s.y))
      if (k.rect.x0 < s.rect.x1 && s.rect.x0 < k.rect.x1 && Math.abs(s.rect.z0 - k.rect.z1) < 120) s.rect.z0 = k.rect.z1
      // An L on the side wall reaches the back one: there the back run gives way
      else if (s.rect.z0 < k.rect.z1 && k.rect.z0 < s.rect.z1) {
        if (s.wall === 'left' && Math.abs(k.rect.x0 - s.rect.x1) < 120) k.rect.x0 = s.rect.x1
        if (s.wall === 'right' && Math.abs(k.rect.x1 - s.rect.x0) < 120) k.rect.x1 = s.rect.x0
      }
  return runs
}

export function subtract(r: Rect, hole: Rect): Rect[] {
  if (!rectsOverlap(r, hole)) return [r]
  const h: Rect = { x0: Math.max(r.x0, hole.x0), z0: Math.max(r.z0, hole.z0), x1: Math.min(r.x1, hole.x1), z1: Math.min(r.z1, hole.z1) }
  return [
    { ...r, x1: h.x0 }, { ...r, x0: h.x1 },
    { x0: h.x0, x1: h.x1, z0: r.z0, z1: h.z0 }, { x0: h.x0, x1: h.x1, z0: h.z1, z1: r.z1 },
  ].filter((q) => q.x1 - q.x0 > 0.5 && q.z1 - q.z0 > 0.5)
}

/** Cabinet-local rectangle to room coordinates. */
export const toRoom = (c: Cabinet, room: Room, l: LocalRect) => placeRect(origin(c, room), l)

interface LocalRect { x: number; z: number; w: number; d: number }
export function placeRect(o: Place, l: LocalRect): Rect {
  const a = (o.rot * Math.PI) / 180, cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a))
  const pt = (x: number, z: number) => [o.x + x * cos + z * sin, o.z - x * sin + z * cos]
  const [p, q] = [pt(l.x, l.z), pt(l.x + l.w, l.z + l.d)]
  return { x0: Math.min(p[0], q[0]), z0: Math.min(p[1], q[1]), x1: Math.max(p[0], q[0]), z1: Math.max(p[1], q[1]) }
}

export function buildWorktops(cabs: Cabinet[], room: Room, top: Worktop): Part[] {
  const out: Part[] = []
  const push = (id: string, name: string, r: Rect, y: number, h: number) =>
    out.push({
      id, name, step: 'finish', shape: 'box', color: top.color, surface: `top-${top.texture}`, explode: [0, 0, 0],
      size: [r.x1 - r.x0, h, r.z1 - r.z0], pos: [(r.x0 + r.x1) / 2, y + h / 2, (r.z0 + r.z1) / 2],
    })
  worktopRuns(cabs, room, top).forEach((run, i) => {
    let rects = [run.rect]
    for (const c of run.cabs)
      if (c.equipment === 'sink') {
        const hole = toRoom(c, room, equipmentRect(c))
        rects = rects.flatMap((r) => subtract(r, hole))
      }
    rects.forEach((r, j) => push(`top${i}-${j}`, 'Encimera', r, run.y, top.t))
    if (top.splash > 0 && run.wall !== 'free') {
      const r = { ...run.rect }
      if (run.wall === 'back') r.z1 = r.z0 + 8
      else if (run.wall === 'left') r.x1 = r.x0 + 8
      else r.x0 = r.x1 - 8
      // Leave doors and windows clear. Here z stands for height.
      const side = run.wall !== 'back'
      const [a, b] = side ? [r.z0, r.z1] : [r.x0, r.x1]
      let pieces: Rect[] = [{ x0: a, x1: b, z0: run.y + top.t, z1: run.y + top.t + top.splash }]
      for (const o of room.openings)
        if (o.wall === run.wall) pieces = pieces.flatMap((q) => subtract(q, { x0: o.x, x1: o.x + o.w, z0: o.sill, z1: o.sill + o.h }))
      pieces.forEach((q, j) => push(`splash${i}-${j}`, 'Aplacado', side ? { ...r, z0: q.x0, z1: q.x1 } : { ...r, x0: q.x0, x1: q.x1 }, q.z0, q.z1 - q.z0))
    }
  })
  return out
}

// ───────────────────────────── doors and windows of the room

/** Solid pieces of a wall, as x/height rectangles measured like Opening.x. */
export function wallPieces(wall: RoomWall, room: Room): Rect[] {
  let out: Rect[] = [{ x0: 0, x1: wallLength(wall, room), z0: 0, z1: room.h }]
  for (const o of room.openings)
    if (o.wall === wall) out = out.flatMap((q) => subtract(q, { x0: o.x, x1: o.x + o.w, z0: o.sill, z1: o.sill + o.h }))
  return out
}

/** Frame, leaves and handles. Local axes as in a cabinet: z = 0 is the inner face of the wall. */
export function buildOpening(o: Opening): Part[] {
  const out: Part[] = []
  const paint = { color: o.color, surface: o.finish as Surface }
  const steel = { color: '#b9bdbf', surface: 'metal' as Surface }
  const add = (id: string, min: V3, size: V3, extra: Partial<Part> = {}) => {
    if (size.some((s) => s <= 0)) return
    out.push({ id, name: o.type === 'door' ? 'Puerta' : 'Ventana', step: 'finish', shape: 'box', explode: [0, 0, 0], size, pos: [min[0] + size[0] / 2, min[1] + size[1] / 2, min[2] + size[2] / 2], ...paint, ...extra })
  }
  const { w, h } = o
  const door = o.type === 'door'
  const F = FRAME, D = WALL_T + 6
  add('jl', [0, 0, -WALL_T], [F, h, D])
  add('jr', [w - F, 0, -WALL_T], [F, h, D])
  add('jt', [F, h - F, -WALL_T], [w - 2 * F, F, D])
  if (door) {
    add('al', [-60, 0, 0], [66, h + 60, 12])
    add('ar', [w - 6, 0, 0], [66, h + 60, 12])
    add('at', [6, h - 6, 0], [w - 12, 66, 12])
  } else {
    add('jb', [F, 0, -WALL_T], [w - 2 * F, F, D])
    add('ledge', [-30, -22, 0], [w + 60, 22, 40])
  }

  const T = 40
  const y0 = door ? 6 : F
  const lh = h - F - y0
  const lw = (w - 2 * F) / o.leaves
  const inwards = !door || o.swing === 'in'
  const z = inwards ? -T : -WALL_T
  const m = door ? 95 : 48
  for (let i = 0; i < o.leaves; i++) {
    const id = `l${i}`
    const left = o.leaves === 2 ? i === 0 : o.hinge === 'left'
    const x = F + i * lw + 2, pw = lw - 4
    const motion: Motion = { type: 'hinge', axis: 'y', pivot: [left ? x : x + pw, 0, inwards ? 0 : -WALL_T], angle: (left ? -85 : 85) * (inwards ? 1 : -1) }
    if (door && !o.glass) add(id, [x, y0, z], [pw, lh, T], { motion })
    else {
      add(id, [x, y0, z], [m, lh, T], { motion })
      add(`${id}r`, [x + pw - m, y0, z], [m, lh, T], { motion })
      add(`${id}b`, [x + m, y0, z], [pw - 2 * m, m, T], { motion })
      add(`${id}t`, [x + m, y0 + lh - m, z], [pw - 2 * m, m, T], { motion })
      add(`${id}g`, [x + m, y0 + m, z + T / 2 - 4], [pw - 2 * m, lh - 2 * m, 8], { motion, color: '#d5e6ea', surface: 'glass' })
    }
    // With two leaves only the second one carries the handle
    if (o.leaves === 2 && i === 0) continue
    const hx = left ? x + pw - m / 2 : x + m / 2
    const inner = z + T
    if (door) {
      const dir = left ? -1 : 1
      add(`${id}h`, [hx - 24, 1026, inner], [48, 48, 8], { ...steel, shape: 'cylZ', motion })
      add(`${id}n`, [hx - 8, 1042, inner], [16, 16, 48], { ...steel, shape: 'cylZ', motion })
      add(`${id}m`, [dir < 0 ? hx - 122 : hx - 8, 1042, inner + 38], [130, 16, 16], { ...steel, shape: 'cylX', motion })
    } else {
      const hy = y0 + lh / 2
      add(`${id}h`, [hx - 13, hy - 32, inner], [26, 64, 10], { ...steel, motion })
      add(`${id}m`, [hx - 7, hy - 110, inner + 22], [14, 118, 12], { ...steel, motion })
      add(`${id}n`, [hx - 7, hy - 7, inner], [14, 14, 30], { ...steel, shape: 'cylZ', motion })
    }
  }
  return out
}

// ───────────────────────────── walking through the room

export const EYE = 1600 // eye height of the visitor
const BODY = 200 // half the width a person needs
const PORCH = 2000 // how far one can step back through an open entrance

/** Cabinets that a person standing at p would touch. */
function blockers(cabs: Cabinet[], room: Room, p: { x: number; z: number }) {
  return cabs.filter((c) => {
    if (c.kind === 'wall' && c.elevation > EYE + 100) return false
    return floorRects(c, room).some((f) => p.x > f.x0 - BODY && p.x < f.x1 + BODY && p.z > f.z0 - BODY && p.z < f.z1 + BODY)
  })
}

/** Position after a step. Walls and cabinets stop it on each axis separately, so one slides along them. */
export function walk(cabs: Cabinet[], room: Room, from: { x: number; z: number }, dx: number, dz: number) {
  // Someone caught inside a cabinet that was just placed there can still get out
  const inside = new Set(blockers(cabs, room, from).map((c) => c.id))
  const free = (p: { x: number; z: number }) => blockers(cabs, room, p).every((c) => inside.has(c.id))
  const within = (v: number, max: number) => Math.min(Math.max(v, BODY), Math.max(BODY, max - BODY))
  let p = from
  const x = { x: within(from.x + dx, room.w), z: from.z }
  if (free(x)) p = x
  const z = { x: p.x, z: within(from.z + dz, room.d + (room.front ? 0 : PORCH)) }
  return free(z) ? z : p
}

/** Free spot closest to the middle of the entrance side. */
export function entrance(cabs: Cabinet[], room: Room) {
  const door = { x: room.w / 2, z: room.d - 500 }
  const spots = [door]
  for (let x = BODY; x <= room.w - BODY; x += 100) for (let z = BODY; z <= room.d - BODY; z += 100) spots.push({ x, z })
  const far = (p: { x: number; z: number }) => Math.hypot(p.x - door.x, p.z - door.z)
  return spots.sort((a, b) => far(a) - far(b)).find((p) => !blockers(cabs, room, p).length) ?? door
}
