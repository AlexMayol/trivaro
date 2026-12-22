// Comfort checks. Unlike clashes these are advice: the kitchen can be built as it is.
// Distances are the usual planning recommendations of the trade, rounded from inches.
import { equipmentRect, extents, floorRects, footprint, resolveZones, rotOf, toRoom, worktopRuns, type Cabinet, type Rect, type Room, type Run, type Worktop } from './model.ts'

export interface Tip { ids: string[]; text: string }
const AISLE = 1067, WALKWAY = 914, LEG: [number, number] = [1219, 2743], TRIANGLE = 7925, REACH = 1219

const gap = (a: Rect, b: Rect) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.z0 - b.z1, b.z0 - a.z1))
/** Middle of the front edge. */
function stand(c: Cabinet, room: Room) {
  const f = footprint(c, room), r = rotOf(c)
  return { x: r === 90 ? f.x1 : r === 270 ? f.x0 : (f.x0 + f.x1) / 2, z: r === 0 ? f.z1 : r === 180 ? f.z0 : (f.z0 + f.z1) / 2 }
}
const mm = (v: number) => `${Math.round(v)} mm`

export function findTips(cabs: Cabinet[], room: Room, top: Worktop, code: Map<string, string>): Tip[] {
  const tips: Tip[] = []
  const name = (c: Cabinet) => code.get(c.id) ?? c.name
  const floor = cabs.filter((c) => c.kind !== 'wall')

  // Aisles: what stands in front of each cabinet. One tip per pair of runs, with the narrowest point
  const narrow = new Map<string, { d: number; a: Cabinet; b: Cabinet | null }>()
  for (const a of floor) {
    if (a.ret) continue // the corner opens towards the middle of the room
    // Nobody stands in front of the blind part of a corner cabinet
    const r = rotOf(a), f = toRoom(a, room, { x: a.blindSide === 'left' ? a.blind : 0, z: 0, w: extents(a).w - a.blind, d: extents(a).d })
    const ahead = (q: Rect) => (r === 0 ? q.z0 - f.z1 : r === 180 ? f.z0 - q.z1 : r === 90 ? q.x0 - f.x1 : f.x0 - q.x1)
    const beside = (q: Rect) => (r % 180 ? Math.min(f.z1, q.z1) - Math.max(f.z0, q.z0) : Math.min(f.x1, q.x1) - Math.max(f.x0, q.x0)) > 100
    const note = (key: string, d: number, b: Cabinet | null) => { if (d < (narrow.get(key)?.d ?? Infinity)) narrow.set(key, { d, a, b }) }
    for (const b of floor) if (b !== a) for (const q of floorRects(b, room)) {
      const d = ahead(q)
      if (beside(q) && d > 150 && d < AISLE) note([a.wall, b.wall].sort().join(), d, b) // closer than that is a corner
    }
    const open = !room.front && r === 0
    const wall = r === 0 ? room.d - f.z1 : r === 180 ? f.z0 : r === 90 ? room.w - f.x1 : f.x0
    if (!open && wall < WALKWAY && wall > 0) note(`${a.wall}|`, wall, null)
  }
  for (const { d, a, b } of narrow.values())
    tips.push(b
      ? { ids: [a.id, b.id], text: `Pasillo de ${mm(d)} entre ${name(a)} y ${name(b)}. Para trabajar con comodidad conviene dejar ${AISLE} mm.` }
      : { ids: [a.id], text: `Quedan ${mm(d)} de paso delante de ${name(a)}. Conviene dejar al menos ${WALKWAY} mm.` })

  const sink = floor.find((c) => c.equipment === 'sink'), hob = floor.find((c) => c.equipment === 'hob')
  const fridge = floor.find((c) => c.zones.some((z) => z.type === 'fridge'))

  if (sink && hob && fridge) {
    const p = [['el fregadero', sink], ['la placa', hob], ['el frigorífico', fridge]] as const
    let sum = 0
    for (const [i, [an, a]] of p.entries()) {
      const [bn, b] = p[(i + 1) % 3], u = stand(a, room), v = stand(b, room), d = Math.hypot(u.x - v.x, u.z - v.z)
      sum += d
      if (d < LEG[0] - 50 || d > LEG[1] + 50) tips.push({ ids: [a.id, b.id], text: `Entre ${an} y ${bn} hay ${mm(d)}. Lo cómodo es entre ${LEG[0]} y ${LEG[1]} mm.` })
    }
    if (sum > TRIANGLE) tips.push({ ids: [sink.id, hob.id, fridge.id], text: `El recorrido entre fregadero, placa y frigorífico suma ${mm(sum)}. Conviene no pasar de ${TRIANGLE} mm.` })
  }

  // Room to put things down on both sides
  const runs = worktopRuns(cabs, room, top)
  const reach = (run: Run) => {
    const alongX = run.rot % 180 === 0
    let [a, b] = alongX ? [run.rect.x0, run.rect.x1] : [run.rect.z0, run.rect.z1]
    // Where it meets another run in a corner the worktop goes on
    for (const o of runs) if (o !== run && o.y === run.y && o.rot % 180 !== run.rot % 180 && gap(o.rect, run.rect) < 5) {
      const [p, q] = alongX ? [o.rect.x0, o.rect.x1] : [o.rect.z0, o.rect.z1]
      a = Math.min(a, p); b = Math.max(b, q)
    }
    return { a, b, alongX }
  }
  for (const [c, what, small, large] of [[sink, 'el fregadero', 457, 610], [hob, 'la placa', 229, 381]] as const) {
    const run = c && runs.find((r) => r.cabs.includes(c))
    if (!run) continue
    const q = toRoom(c, room, equipmentRect(c)), { a, b, alongX } = reach(run)
    const [lo, hi] = [alongX ? q.x0 - a : q.z0 - a, alongX ? b - q.x1 : b - q.z1].sort((x, y) => x - y)
    if (lo < small || hi < large) tips.push({ ids: [c.id], text: `Junto a ${what} hay ${mm(Math.max(0, lo))} y ${mm(Math.max(0, hi))} de encimera. Conviene al menos ${small} mm a un lado y ${large} mm al otro.` })
  }
  if (fridge && !runs.some((r) => gap(r.rect, footprint(fridge, room)) <= REACH && Math.max(r.rect.x1 - r.rect.x0, r.rect.z1 - r.rect.z0) >= 381))
    tips.push({ ids: [fridge.id], text: `No hay encimera a menos de ${REACH} mm del frigorífico para apoyar la compra.` })

  const dishwasher = floor.find((c) => c.zones.some((z) => z.type === 'dishwasher'))
  if (dishwasher && sink) {
    const d = gap(footprint(dishwasher, room), toRoom(sink, room, equipmentRect(sink)))
    if (d > WALKWAY) tips.push({ ids: [dishwasher.id, sink.id], text: `El lavavajillas está a ${mm(d)} del fregadero. Conviene que no pase de ${WALKWAY} mm.` })
  }

  if (hob) {
    const q = toRoom(hob, room, equipmentRect(hob)), surface = extents(hob).h + top.t
    for (const c of cabs.filter((o) => o.kind === 'wall')) {
      const f = footprint(c, room), hood = c.zones.some((z) => z.type === 'hood'), need = hood ? 610 : 762
      const over = f.x0 < q.x1 - 20 && f.x1 > q.x0 + 20 && f.z0 < q.z1 - 20 && f.z1 > q.z0 + 20
      if (over && c.elevation - surface < need) tips.push({ ids: [c.id, hob.id], text: `${name(c)} queda a ${mm(c.elevation - surface)} de la placa. ${hood ? 'Con campana' : 'Sin campana'} conviene dejar ${need} mm; confirma lo que pide el fabricante.` })
    }
    for (const o of room.openings) {
      if (o.type !== 'window' || o.wall !== hob.wall || o.sill > surface + 610) continue
      const [a, b] = o.wall === 'back' ? [q.x0, q.x1] : [q.z0, q.z1]
      if (o.x < b && o.x + o.w > a) tips.push({ ids: [o.id, hob.id], text: `La placa está debajo de la ventana ${code.get(o.id) ?? ''}. No conviene si la ventana se abre.` })
    }
  }

  for (const c of cabs) {
    const heights = resolveZones(c)
    let y = extents(c).y0 + extents(c).h
    c.zones.forEach((z, i) => {
      y -= heights[i]
      if (z.type === 'microwave' && (y < 610 || y > 1219)) tips.push({ ids: [c.id], text: `El microondas de ${name(c)} queda a ${mm(y)} del suelo. Es más cómodo entre 610 y 1219 mm.` })
    })
  }

  if (sink || hob) {
    const total = runs.reduce((a, r) => a + (r.rot % 180 ? r.rect.z1 - r.rect.z0 : r.rect.x1 - r.rect.x0), 0), need = (room.w * room.d) / 1e6 < 14 ? 3353 : 5029
    if (total < need) tips.push({ ids: [], text: `Hay ${mm(total)} de encimera en total. Para una estancia de este tamaño se recomiendan ${need} mm.` })
  }
  return tips
}
