import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { defaultKitchen, defaultRoom, defaultTop, makeOpening, uid } from './catalog.ts'
import { collide, extents, findOpeningSlot, findSlot, footprint, interferes, wallLength, type Cabinet, type Opening, type Room, type Service, type ServiceType, type Worktop } from './model.ts'
import { tidy, type Doc, type Project } from './project.ts'
import { suggestServices } from './services.ts'
import { defaultShop, type Shop } from './workshop.ts'

export type View = 'kitchen' | 'walk' | 'plan' | 'parts' | 'shop'

interface State extends Project {
  others: Project[] // the rest of the projects kept in this browser, last used first
  selected: string | null
  view: View
  past: Doc[]
  rename: (name: string) => void
  newProject: (name: string, sample: boolean) => void
  openProject: (id: string) => void
  /** Opens a project from a file. It takes the place of the one with the same id, if there is one. */
  putProject: (p: Project) => void
  /** Opens a copy of the current project, to try something else without losing it. */
  copyProject: () => void
  removeProject: (id: string) => void
  select: (id: string | null) => void
  setView: (v: View) => void
  patch: (id: string, p: Partial<Cabinet>) => void
  move: (id: string, x: number, z: number) => void
  add: (c: Cabinet) => void
  duplicate: (id: string) => void
  remove: (id: string) => void
  setRoom: (p: Partial<Room>) => void
  setTop: (p: Partial<Worktop>) => void
  setShop: (p: Partial<Shop>) => void
  addService: (type: ServiceType) => void
  patchService: (id: string, p: Partial<Service>) => void
  removeService: (id: string) => void
  /** Replaces every point with the usual ones for the cabinets as they are. */
  proposeServices: () => void
  addOpening: (type: Opening['type']) => void
  patchOpening: (id: string, p: Partial<Opening>) => void
  removeOpening: (id: string) => void
  applyFinish: (from: Cabinet, sameKindOnly: boolean) => void
  undo: () => void
  reset: () => void
}

let lastTag = ''
let lastTime = 0

const docOf = ({ cabinets, room, top, shop }: Doc): Doc => ({ cabinets, room, top, shop })

export const useStore = create<State>()(
  persist(
    (set, get) => {
      /** Every document change goes through here so it can be undone. Bursts with one tag collapse. */
      const edit = (tag: string, fn: (d: Doc) => Partial<Doc>) => {
        const { past } = get(), doc = docOf(get())
        const now = Date.now()
        const merge = tag === lastTag && now - lastTime < 800 && past.length > 0
        lastTag = tag
        lastTime = now
        set({ ...fn(doc), past: merge ? past : [...past.slice(-59), doc] })
      }
      const show = (p: Project) => {
        const { id, name, others } = get()
        lastTag = ''
        set({ ...p, others: [{ id, name, ...docOf(get()) }, ...others].filter((o) => o.id !== p.id), past: [], selected: null, view: 'kitchen' })
      }
      return {
        id: uid(), name: 'Mi cocina', others: [],
        rename: (name) => set({ name }),
        newProject: (name, sample) => show({ id: uid(), name, cabinets: sample ? defaultKitchen() : [], room: sample ? defaultRoom : { ...defaultRoom, openings: [] }, top: defaultTop, shop: get().shop }),
        openProject: (id) => { const p = get().others.find((o) => o.id === id); if (p) show(p) },
        putProject: show,
        copyProject: () => show({ ...docOf(get()), id: uid(), name: `${get().name} (variante)`.slice(0, 60) }),
        removeProject: (id) => set((s) => ({ others: s.others.filter((o) => o.id !== id) })),
        cabinets: defaultKitchen(), room: defaultRoom, top: defaultTop, shop: defaultShop,
        selected: null, view: 'kitchen', past: [],
        select: (selected) => set({ selected }),
        setView: (view) => set((s) => ({ view, selected: view === 'parts' ? ((s.cabinets.find((c) => c.id === s.selected) ?? s.cabinets[0])?.id ?? null) : s.selected })),
        patch: (id, p) => edit(`patch${id}${Object.keys(p)}`, ({ cabinets }) => {
          const old = cabinets.find((c) => c.id === id)
          if (!old) return {}
          const next = { ...old, ...p }
          const delta = extents(next).w - extents(old).w
          return { cabinets: delta && old.wall === next.wall ? pushNeighbours(cabinets, old, next, delta) : cabinets.map((c) => (c.id === id ? next : c)) }
        }),
        move: (id, x, z) => edit(`move${id}`, ({ cabinets }) => ({ cabinets: cabinets.map((c) => (c.id === id ? { ...c, x, z } : c)) })),
        add: (c) => { edit(`add${c.id}`, ({ cabinets }) => ({ cabinets: [...cabinets, c] })); set({ selected: c.id }) },
        duplicate: (id) => {
          const { cabinets, room, add } = get()
          const c = cabinets.find((q) => q.id === id)
          if (!c) return
          const copy: Cabinet = { ...structuredClone(c), id: uid() }
          add({ ...copy, ...(findSlot(cabinets, copy, room) ?? { x: c.x + extents(c).w }) })
        },
        remove: (id) => {
          edit(`rm${id}`, ({ cabinets }) => ({ cabinets: cabinets.filter((c) => c.id !== id) }))
          set((s) => ({ selected: s.view === 'parts' ? (s.cabinets[0]?.id ?? null) : null }))
        },
        setRoom: (p) => edit(`room${Object.keys(p)}`, ({ room }) => ({ room: { ...room, ...p } })),
        setTop: (p) => edit(`top${Object.keys(p)}`, ({ top }) => ({ top: { ...top, ...p } })),
        setShop: (p) => edit(`shop${Object.keys(p)}`, ({ shop }) => ({ shop: { ...shop, ...p } })),
        addService: (type) => {
          const { room } = get(), wall = 'back', h = type === 'socket' ? 1050 : type === 'switch' ? 1050 : type === 'vent' ? room.h - 250 : type === 'light' ? 2100 : 500
          let x = 300
          while (room.services.some((s) => s.wall === wall && Math.hypot(s.x - x, s.h - h) < 120) && x < room.w - 200) x += 150
          const s: Service = { id: uid(), type, wall, x, z: Math.round(room.d / 2), h, note: '' }
          edit(`add${s.id}`, () => ({ room: { ...room, services: [...room.services, s] } }))
          set((q) => ({ selected: s.id, view: q.view === 'parts' || q.view === 'shop' ? 'plan' : q.view }))
        },
        patchService: (id, p) => edit(`service${id}${Object.keys(p)}`, ({ room }) => ({ room: { ...room, services: room.services.map((s) => (s.id === id ? { ...s, ...p } : s)) } })),
        removeService: (id) => { edit(`rm${id}`, ({ room }) => ({ room: { ...room, services: room.services.filter((s) => s.id !== id) } })); set({ selected: null }) },
        proposeServices: () => { edit('propose', ({ cabinets, room, top }) => ({ room: { ...room, services: suggestServices(cabinets, room, top, uid) } })); set({ selected: null }) },
        addOpening: (type) => {
          const { cabinets, room } = get()
          const o = makeOpening(type)
          const slot = findOpeningSlot(cabinets, o, room, ['right', 'left', 'back', ...(room.front ? ['front' as const] : [])])
          edit(`add${o.id}`, () => ({ room: { ...room, openings: [...room.openings, { ...o, ...(slot ?? { wall: 'right', x: 0 }) }] } }))
          set((s) => ({ selected: o.id, view: s.view === 'parts' ? 'kitchen' : s.view }))
        },
        patchOpening: (id, p) => edit(`open${id}${Object.keys(p)}`, ({ room }) => ({
          // An opening on the entrance side needs that wall to exist
          room: { ...room, front: room.front || p.wall === 'front', openings: room.openings.map((o) => (o.id === id ? { ...o, ...p } : o)) },
        })),
        removeOpening: (id) => {
          edit(`rm${id}`, ({ room }) => ({ room: { ...room, openings: room.openings.filter((o) => o.id !== id) } }))
          set({ selected: null })
        },
        applyFinish: (f, sameKindOnly) => edit('finish', ({ cabinets }) => ({
          cabinets: cabinets.map((c) => (sameKindOnly && c.kind !== f.kind ? c : {
            ...c, frontColor: f.frontColor, frontFinish: f.frontFinish, frontStyle: f.frontStyle,
            // On open cabinets the interior is the visible finish, so it stays as chosen
            ...(c.zones.every((z) => z.type === 'open') ? {} : { bodyColor: f.bodyColor, bodyFinish: f.bodyFinish }),
            plinthColor: f.plinthColor, handle: { ...f.handle },
          })),
        })),
        undo: () => {
          const { past, selected } = get()
          const d = past.at(-1)
          if (!d) return
          lastTag = ''
          set({ ...d, past: past.slice(0, -1), selected: [...d.cabinets, ...d.room.openings, ...d.room.services].some((c) => c.id === selected) ? selected : null })
        },
        reset: () => { edit('reset', () => ({ cabinets: defaultKitchen(), room: defaultRoom, top: defaultTop })); set({ selected: null, view: 'kitchen' }) },
      }
    },
    { name: 'cocina-3d', version: 1, partialize: (s) => ({ id: s.id, name: s.name, ...docOf(s), others: s.others }),
      merge: (saved, now) => {
        if (!saved) return now
        const s = saved as { name?: string; others?: unknown[] }
        // Before projects existed there was one kitchen, without a name
        return { ...now, ...tidy({ ...s, name: s.name ?? now.name }), others: (s.others ?? []).map(tidy) }
      },
    },
  ),
)

if (typeof window !== 'undefined') {
  useStore.setState({}) // writes a first visit, or a kitchen from before projects, so that its new id is kept
  // Another tab saved: follow it, or the next change here would undo its work
  addEventListener('storage', async (e) => {
    if (e.key !== 'cocina-3d' || !e.newValue) return
    await useStore.persist.rehydrate()
    useStore.setState({ past: [], selected: null, view: 'kitchen' })
  })
}

/** When a cabinet changes width, the ones touching its far end follow it. */
function pushNeighbours(cabs: Cabinet[], old: Cabinet, next: Cabinet, delta: number): Cabinet[] {
  const all = cabs.map((c) => (c.id === old.id ? next : c))
  if (old.wall === 'free') {
    if (old.rot % 180) return all
    let edge = old.x + extents(old).w
    const ids = new Set<string>()
    for (const c of cabs.filter((q) => q.wall === 'free' && q.rot === old.rot && q.z === old.z && q.x > old.x).sort((a, b) => a.x - b.x))
      if (Math.abs(c.x - edge) <= 2) { ids.add(c.id); edge = c.x + extents(c).w }
    return all.map((c) => (ids.has(c.id) ? { ...c, x: c.x + delta } : c))
  }
  const layer = (c: Cabinet) => c.kind === 'wall'
  let edge = old.x + extents(old).w
  const ids = new Set<string>()
  for (const c of cabs.filter((q) => q.wall === old.wall && layer(q) === layer(old) && q.x > old.x).sort((a, b) => a.x - b.x))
    if (Math.abs(c.x - edge) <= 2) { ids.add(c.id); edge = c.x + extents(c).w }
  return all.map((c) => (ids.has(c.id) ? { ...c, x: c.x + delta } : c))
}

/** Position after a drag: grid, then snapping to walls and neighbours. If something is in the way it goes
 * to the nearest side of it. Blocking a door's swing is allowed: it shows as a warning. */
export function snapMove(cabs: Cabinet[], c: Cabinet, room: Room, x: number, z: number): { x: number; z: number } {
  const REACH = 45
  const others = cabs.filter((o) => o.id !== c.id)
  const f = footprint(c, room)
  const [fw, fd] = [f.x1 - f.x0, f.z1 - f.z0]
  const near = (v: number, max: number, targets: number[]) => {
    const want = Math.min(Math.max(v, 0), Math.max(0, max))
    const best = [0, max, ...targets].filter((t) => t >= 0 && t <= max).reduce((a, t) => (Math.abs(t - want) < Math.abs(a - want) ? t : a), Infinity)
    return Math.abs(best - want) <= REACH ? best : Math.round(want / 10) * 10
  }
  const allowed = (p: { x: number; z: number }) => {
    const moved = { ...c, ...p }
    return !others.some((o) => collide(moved, o, room) && !collide(c, o, room))
      && !room.openings.some((o) => interferes(moved, o, room) === 'covers' && interferes(c, o, room) !== 'covers')
  }
  const rects = others.map((o) => footprint(o, room))
  const [maxX, maxZ] = [room.w - fw, room.d - fd]
  let next: { x: number; z: number }
  let beside: { x: number; z: number }[]
  if (c.wall === 'free') {
    next = {
      x: near(x, maxX, rects.flatMap((r) => [r.x0, r.x1, r.x0 - fw, r.x1 - fw])),
      z: near(z, maxZ, rects.flatMap((r) => [r.z0, r.z1, r.z0 - fd, r.z1 - fd])),
    }
    beside = rects
      .flatMap((r) => [{ x: r.x0 - fw, z: next.z }, { x: r.x1, z: next.z }, { x: next.x, z: r.z0 - fd }, { x: next.x, z: r.z1 }])
      .filter((p) => p.x >= 0 && p.x <= maxX && p.z >= 0 && p.z <= maxZ)
  } else {
    const back = c.wall === 'back'
    const [max, own] = back ? [maxX, fw] : [maxZ, fd]
    const targets = [
      ...rects.flatMap((r) => (back ? [r.x1, r.x0 - own] : [r.z1, r.z0 - own])),
      ...room.openings.filter((o) => o.wall === c.wall).flatMap((o) => [o.x - own, o.x + o.w]),
    ]
    next = { x: near(x, max, targets), z: c.z }
    beside = targets.filter((t) => t >= 0 && t <= max).map((t) => ({ x: t, z: c.z }))
  }
  if (allowed(next)) return next
  const far = (p: { x: number; z: number }) => Math.hypot(p.x - x, c.wall === 'free' ? p.z - z : 0)
  return beside.filter(allowed).reduce((a, p) => (far(p) < far(a) ? p : a), { x: c.x, z: c.z })
}

export const snapOpening = (o: Opening, room: Room, x: number) =>
  Math.round(Math.min(Math.max(x, 0), Math.max(0, wallLength(o.wall, room) - o.w)) / 10) * 10

/** Short codes (B1, A2, C1) in list order. */
export function codes(cabs: Cabinet[]): Map<string, string> {
  const count = { base: 0, wall: 0, tall: 0 }
  const letter = { base: 'B', wall: 'A', tall: 'C' }
  return new Map(cabs.map((c) => [c.id, `${letter[c.kind]}${++count[c.kind]}`]))
}
