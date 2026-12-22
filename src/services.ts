// Water, power and extraction points, and a first proposal of where they go.
import { doorSwings, equipmentRect, extents, footprint, resolveZones, rotOf, toRoom, wallLength, worktopRuns, type Cabinet, type Room, type RoomWall, type Service, type ServiceType, type Worktop } from './model.ts'

export const SERVICES: Record<ServiceType, { name: string; code: string; color: string }> = {
  socket: { name: 'Enchufe', code: 'EN', color: '#c2571a' }, power: { name: 'Toma de fuerza', code: 'FZ', color: '#a3231f' }, switch: { name: 'Interruptor', code: 'IN', color: '#7a5a00' },
  light: { name: 'Punto de luz', code: 'LU', color: '#8a6d00' }, water: { name: 'Toma de agua', code: 'AG', color: '#1d5fb4' }, drain: { name: 'Desagüe', code: 'DE', color: '#4b6b2f' },
  gas: { name: 'Gas', code: 'GS', color: '#6b3fa0' }, vent: { name: 'Salida de humos', code: 'SH', color: '#4d5a60' },
}

export function serviceCodes(list: Service[]): Map<string, string> {
  const n = new Map<string, number>()
  return new Map(list.map((s) => { n.set(s.type, (n.get(s.type) ?? 0) + 1); return [s.id, SERVICES[s.type].code + n.get(s.type)] }))
}

/** Room position of a point. */
export function servicePlace(s: Service, room: Room): { x: number; z: number; rot: 0 | 90 | 180 | 270 } {
  switch (s.wall) {
    case 'floor': return { x: s.x, z: s.z, rot: 0 }
    case 'back': return { x: s.x, z: 0, rot: 0 }
    case 'left': return { x: 0, z: s.x, rot: 90 }
    case 'right': return { x: room.w, z: s.x, rot: 270 }
    case 'front': return { x: s.x, z: room.d, rot: 180 }
  }
}

/** Usual points for the cabinets as they are. A starting point for the installer, not a regulated project. */
export function suggestServices(cabs: Cabinet[], room: Room, top: Worktop, uid: () => string): Service[] {
  const out: Service[] = []
  const put = (type: ServiceType, c: Cabinet, h: number, note: string, shift = 0) => {
    const f = footprint(c, room), [cx, cz] = [(f.x0 + f.x1) / 2, (f.z0 + f.z1) / 2]
    const wall: Service['wall'] = c.wall === 'free' ? 'floor' : c.wall
    if (wall === 'floor') out.push({ id: uid(), type, wall, x: Math.max(0, Math.round(cx + (rotOf(c) % 180 ? 0 : shift))), z: Math.max(0, Math.round(cz + (rotOf(c) % 180 ? shift : 0))), h: 0, note })
    else out.push({ id: uid(), type, wall, x: Math.round((wall === 'back' ? cx : cz) + shift), z: 0, h: Math.round(Math.min(h, room.h - 100)), note })
  }
  const isSink = (c: Cabinet) => c.kind === 'base' && c.equipment === 'sink'
  for (const c of cabs) {
    const e = extents(c)
    if (isSink(c)) { put('water', c, 550, 'Fregadero, fría y caliente', -100); put('drain', c, 450, 'Fregadero', 100) }
    if (c.kind === 'base' && c.equipment === 'hob') put('power', c, 550, 'Placa de cocción')
    const heights = resolveZones(c)
    let y = e.y0 + e.h
    c.zones.forEach((z, i) => {
      y -= heights[i]
      if (z.type === 'oven') put(c.kind === 'base' ? 'power' : 'socket', c, y + 60, 'Horno', c.w / 4)
      else if (z.type === 'microwave') put('socket', c, y + 60, 'Microondas', c.w / 4)
      else if (z.type === 'fridge' && c.zones[i - 1]?.type !== 'fridge') put('socket', c, y + heights[i] - 100, 'Frigorífico')
      else if (z.type === 'dishwasher') {
        const near = cabs.filter((o) => isSink(o) && o.wall === c.wall).sort((a, b) => Math.abs(a.x - c.x) - Math.abs(b.x - c.x))[0]
        // The machine fills its own space, so its socket goes behind the sink cabinet beside it
        put('socket', c, 550, 'Lavavajillas', near && near.x > c.x ? c.w / 2 + 90 : near ? -c.w / 2 - 90 : 0)
      } else if (z.type === 'hood') { put('socket', c, e.y0 + e.h + 80, 'Campana', -c.w / 4); put('vent', c, e.y0 + e.h + 120, 'Campana, conducto Ø150') }
    })
  }
  // Sockets over the worktop every metre and a bit, clear of sink, hob and openings
  for (const run of worktopRuns(cabs, room, top)) {
    if (run.wall === 'free') continue
    const back = run.wall === 'back', wall: RoomWall = run.wall
    const [a, b] = back ? [run.rect.x0, run.rect.x1] : [run.rect.z0, run.rect.z1], h = run.y + top.t + 200
    const taken = [
      ...run.cabs.filter((c) => c.equipment !== 'none').map((c) => { const r = toRoom(c, room, equipmentRect(c)); return back ? [r.x0 - 150, r.x1 + 150] : [r.z0 - 150, r.z1 + 150] }),
      ...room.openings.filter((o) => o.wall === wall && o.sill < h + 80 && o.sill + o.h > h - 80).map((o) => [o.x - 60, o.x + o.w + 60]),
    ]
    let last = -Infinity
    for (let x = a + 250; x <= b - 100; x += 50)
      if (x - last >= 1100 && !taken.some(([p, q]) => x > p && x < q)) { out.push({ id: uid(), type: 'socket', wall, x: Math.round(x), z: 0, h, note: 'Encimera' }); last = x }
  }
  for (const o of room.openings) {
    if (o.type !== 'door' || (o.wall === 'front' && !room.front)) continue
    // On the handle side, so the open door does not hide it
    const swing = doorSwings({ ...o, swing: 'in' }, room)[0], alongX = o.wall === 'back' || o.wall === 'front'
    const hinge = alongX ? swing.hinge[0] : swing.hinge[1], far = o.leaves === 1 && Math.abs(hinge - o.x) < o.w / 2
    const x = far ? o.x + o.w + 120 : o.x - 120, len = wallLength(o.wall, room)
    out.push({ id: uid(), type: 'switch', wall: o.wall, x: Math.round(x < 40 || x > len - 40 ? (far ? o.x - 120 : o.x + o.w + 120) : x), z: 0, h: 1050, note: 'Luz general' })
  }
  return out
}
