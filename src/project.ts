// A project is one kitchen with a name and an id. This file turns it into JSON and back.
// A file may come from anywhere, so every value is checked and kept within sane limits.
import { defaultRoom, defaultTop, makeCabinet, makeOpening, uid, ZONE_LABEL, zone } from './catalog.ts'
import type { Cabinet, Opening, Room, Worktop, Zone, ZoneType } from './model.ts'
import { find, FLOORS, WALLS, WORKTOPS } from './textures.ts'

export interface Doc { cabinets: Cabinet[]; room: Room; top: Worktop }
export interface Project extends Doc { id: string; name: string }

const FORMAT = 'taller-de-cocinas'
export const UNNAMED = 'Sin nombre'

export const toJson = ({ id, name, cabinets, room, top }: Project) =>
  JSON.stringify({ format: FORMAT, version: 1, id, name, room, top, cabinets }, null, 2)

/** Reads a project file. Throws an Error with a message for the user when it cannot be one. */
export function fromJson(text: string): Project {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new Error('El archivo no es un JSON válido.') }
  const r = obj(raw)
  if (r.format !== FORMAT || !Array.isArray(r.cabinets)) throw new Error('Este JSON no es un proyecto de Taller de cocinas.')
  if (r.version !== 1) throw new Error('Este proyecto se guardó con una versión más nueva de la aplicación.')
  if (r.cabinets.length > 1000) throw new Error('El proyecto tiene demasiados muebles.')
  const p = tidy(r)
  if (p.cabinets.length < r.cabinets.length) throw new Error('El proyecto tiene muebles dañados y no se puede abrir.')
  return p
}

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Raw) : {})
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
const one = <T>(v: unknown, d: T, ...options: T[]) => (options.includes(v as T) ? (v as T) : d)
const flag = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const text = (v: unknown, d: string) => (typeof v === 'string' ? v.slice(0, 60) : d)
const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d)
const price = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? { price: Math.min(1e6, Math.max(0, v)) } : {})
/** Keeps ids short, plain and unique within one project. */
const ids = () => {
  const seen = new Set<string>()
  return (v: unknown) => {
    const id = typeof v === 'string' && /^[\w-]{1,64}$/.test(v) && !seen.has(v) ? v : uid()
    seen.add(id)
    return id
  }
}
type Id = ReturnType<typeof ids>

function tidyZone(v: unknown, id: Id): Zone {
  const r = obj(v), d = zone('door')
  return {
    id: id(r.id), type: one(r.type, d.type, ...(Object.keys(ZONE_LABEL) as ZoneType[])), h: r.h == null ? null : num(r.h, 200, 60, 2700),
    doors: one(r.doors, 1, 1, 2), hinge: one(r.hinge, 'left', 'left', 'right', 'up'), shelves: Math.round(num(r.shelves, 0, 0, 12)), glass: flag(r.glass, false),
  }
}

function tidyCabinet(v: unknown, id: Id): Cabinet | null {
  const r = obj(v)
  const kind = one<Cabinet['kind'] | null>(r.kind, null, 'base', 'wall', 'tall')
  if (!kind || !Array.isArray(r.zones) || !r.zones.length) return null
  const d = makeCabinet(kind === 'base' ? 'door' : kind === 'wall' ? 'wallDoor' : 'pantry')
  const w = num(r.w, d.w, 150, 2400), handle = obj(r.handle), zoneId = ids()
  return {
    id: id(r.id), name: text(r.name, d.name), kind, w, h: num(r.h, d.h, 200, 2700), d: num(r.d, d.d, 200, 900),
    wall: one(r.wall, 'free', 'back', 'left', 'right', 'free'), x: num(r.x, 0, -20000, 20000), z: num(r.z, 0, -20000, 20000), rot: one(r.rot, 0, 0, 90, 180, 270),
    elevation: num(r.elevation, d.elevation, 0, 2600), plinth: num(r.plinth, d.plinth, 0, 300),
    board: num(r.board, d.board, 10, 30), frontT: num(r.frontT, d.frontT, 10, 30), backT: num(r.backT, d.backT, 3, 20),
    backMode: one(r.backMode, d.backMode, 'groove', 'nailed', 'none'), topMode: one(r.topMode, d.topMode, 'rails', 'panel'), joint: one(r.joint, d.joint, 'confirmat', 'minifix'),
    blind: num(r.blind, 0, 0, w - 150), blindSide: one(r.blindSide, 'left', 'left', 'right'),
    fillerL: num(r.fillerL, 0, 0, 200), fillerR: num(r.fillerR, 0, 0, 200),
    sideL: flag(r.sideL, false), sideR: flag(r.sideR, false), backPanel: flag(r.backPanel, false),
    zones: r.zones.slice(0, 8).map((z) => tidyZone(z, zoneId)), equipment: one(r.equipment, 'none', 'none', 'hob', 'sink'),
    frontStyle: one(r.frontStyle, 'slab', 'slab', 'shaker'), frontColor: hex(r.frontColor, d.frontColor), frontFinish: one(r.frontFinish, 'matte', 'matte', 'gloss', 'wood'),
    bodyColor: hex(r.bodyColor, d.bodyColor), bodyFinish: one(r.bodyFinish, 'matte', 'matte', 'gloss', 'wood'), plinthColor: hex(r.plinthColor, d.plinthColor),
    handle: { type: one(handle.type, 'bar', 'bar', 'knob', 'cup', 'gola', 'none'), color: hex(handle.color, d.handle.color), length: num(handle.length, 200, 60, 1200) },
    ...price(r.price),
  }
}

function tidyOpening(v: unknown, id: Id): Opening {
  const r = obj(v), type = one(r.type, 'window', 'door', 'window'), d = makeOpening(type)
  return {
    id: id(r.id), type, wall: one(r.wall, 'back', 'back', 'left', 'right', 'front'), x: num(r.x, 0, 0, 20000), w: num(r.w, d.w, 300, 4000), h: num(r.h, d.h, 200, 2700),
    sill: type === 'door' ? 0 : num(r.sill, d.sill, 0, 2300), leaves: one(r.leaves, 1, 1, 2), hinge: one(r.hinge, 'left', 'left', 'right'), swing: one(r.swing, 'in', 'in', 'out'),
    glass: flag(r.glass, d.glass), color: hex(r.color, d.color), finish: one(r.finish, 'matte', 'matte', 'gloss', 'wood'), ...price(r.price),
  }
}

/** Completes whatever is missing, such as fields that did not exist when it was saved, and drops broken cabinets. */
export function tidy(v: unknown): Project {
  const r = obj(v), room = obj(r.room), top = obj(r.top), id = ids()
  // Worktops had a finish before they had a material
  const texture = top.texture ?? (top.finish === 'wood' ? 'roble' : top.finish === 'matte' ? 'liso' : defaultTop.texture)
  return {
    id: ids()(r.id), name: text(r.name, UNNAMED),
    cabinets: (Array.isArray(r.cabinets) ? r.cabinets : []).map((c) => tidyCabinet(c, id)).filter((c) => c !== null),
    room: {
      w: num(room.w, defaultRoom.w, 1000, 15000), d: num(room.d, defaultRoom.d, 1000, 15000), h: num(room.h, defaultRoom.h, 2000, 5000),
      wallTexture: find(WALLS, String(room.wallTexture)).id, wallColor: hex(room.wallColor, defaultRoom.wallColor),
      floorTexture: find(FLOORS, String(room.floorTexture)).id, floorColor: hex(room.floorColor, defaultRoom.floorColor),
      front: flag(room.front, false), openings: Array.isArray(room.openings) ? room.openings.slice(0, 100).map((o) => tidyOpening(o, id)) : defaultRoom.openings,
    },
    top: {
      t: num(top.t, defaultTop.t, 8, 100), overhang: num(top.overhang, defaultTop.overhang, 0, 400), texture: find(WORKTOPS, String(texture)).id,
      color: hex(top.color, defaultTop.color), splash: num(top.splash, defaultTop.splash, 0, 1500), ...price(top.price),
    },
  }
}

// ───────────────────────────── files

/** Name without characters that file systems reject. */
export const fileName = (name: string) => name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '') || UNNAMED

export function download(name: string, content: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

interface Handle { createWritable: () => Promise<{ write: (s: string) => Promise<void>; close: () => Promise<void> }> }
const handles = new Map<string, Handle>()
/** Asks where to save the first time and writes to the same file after that. Browsers without that ability download a copy.
 * Returns false when the user backs out. */
export async function saveFile(p: Project): Promise<boolean> {
  const name = `${fileName(p.name)}.json`
  const pick = (window as { showSaveFilePicker?: (o: object) => Promise<Handle> }).showSaveFilePicker
  if (!pick) { download(name, toJson(p), 'application/json'); return true }
  try {
    const handle = handles.get(p.id) ?? await pick({ suggestedName: name, types: [{ description: 'Proyecto de cocina', accept: { 'application/json': ['.json'] } }] })
    const out = await handle.createWritable()
    await out.write(toJson(p))
    await out.close()
    handles.set(p.id, handle)
    return true
  } catch (e) {
    handles.delete(p.id) // moved or deleted: ask again next time
    if ((e as Error).name === 'AbortError') return false
    download(name, toJson(p), 'application/json')
    return true
  }
}
