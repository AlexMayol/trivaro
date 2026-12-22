// Workshop sums: how the pieces fit on commercial boards and what each cabinet costs.
import { buildParts, cutList, hardwareList, worktopRuns, type Cabinet, type Finish, type Part, type Room, type Worktop } from './model.ts'

export interface Shop {
  sheetL: number; sheetW: number // commercial board, grain along the length
  kerf: number // width of the saw cut
  trim: number // strip removed from every edge of the board
  auto: boolean // cabinets and worktop without a price take the calculated one
  body: number; front: number; frontGloss: number; frontWood: number; drawer: number; thin: number; glass: number; plinth: number // €/m²
  edge: number // €/m
  top: number // €/m² of worktop and splashback
  waste: number // % of board bought and not used
  hours: number; hoursFront: number; hourly: number // per cabinet, per door or drawer, €/h
  margin: number; vat: number // %
  hardware: Record<string, number> // € per unit, by the ids below
}

/** Hardware families that share a price. The first match wins. */
export const HARDWARE: [id: string, label: string, name: RegExp, price: number][] = [
  ['screw', 'Tornillo confirmat', /^Tornillo/, 0.06], ['minifix', 'Minifix', /^Minifix/, 0.4], ['dowel', 'Taco', /^Taco/, 0.03], ['pin', 'Soporte de balda', /^Soporte/, 0.08],
  ['leg', 'Pata regulable', /^Pata/, 0.9], ['hanger', 'Colgador', /^Colgador/, 2], ['hinge', 'Bisagra', /^Bisagra/, 2.8], ['lift', 'Compás elevador', /^Compás/, 18],
  ['runner', 'Guías (par)', /^Guía/, 24], ['handle', 'Tirador o pomo', /^(Tirador|Pomo)/, 5], ['gola', 'Perfil gola', /^Perfil/, 14],
  ['bins', 'Carro de cubos', /^Carro de cubos/, 85], ['cart', 'Carro extraíble', /^Carro/, 110],
]

export const defaultShop: Shop = {
  sheetL: 2800, sheetW: 2070, kerf: 4, trim: 10, auto: false,
  body: 14, front: 32, frontGloss: 48, frontWood: 45, drawer: 14, thin: 7, glass: 60, plinth: 18, edge: 0.9, top: 180, waste: 15,
  hours: 1.5, hoursFront: 0.3, hourly: 28, margin: 25, vat: 0, hardware: Object.fromEntries(HARDWARE.map(([id, , , price]) => [id, price])),
}

// ───────────────────────────── cutting

export interface Piece { label: string; name: string; along: number; across: number }
export interface Placed extends Piece { x: number; y: number; l: number; w: number; turned: boolean }
export interface Stock { material: string; color: string; finish: Finish | null; grain: boolean; sheets: Placed[][]; tooBig: Piece[]; area: number; used: number }

/** Size with the grain first, as the 3D view draws it: upright on fronts and sides, lengthwise on shelves. */
function grainSize(p: Part): [number, number] {
  if (p.cut?.board) return [Math.max(...p.cut.board), Math.min(...p.cut.board)]
  const [x, y, z] = p.size
  return y <= Math.min(x, z) ? [Math.max(x, z), Math.min(x, z)] : [y, x <= z ? z : x]
}

type Free = { x: number; y: number; l: number; w: number }
type Order = (a: Piece, b: Piece) => number
const ORDERS: Order[] = [
  (a, b) => Math.max(b.along, b.across) - Math.max(a.along, a.across) || b.along * b.across - a.along * a.across,
  (a, b) => b.along * b.across - a.along * a.across,
  (a, b) => b.across - a.across || b.along - a.along,
  (a, b) => b.along - a.along || b.across - a.across,
]

/** Guillotine packing: every cut goes right across what is left, as a panel saw needs. */
function pack(pieces: Piece[], shop: Shop, grain: boolean, order: Order, lengthFirst: boolean): Placed[][] {
  const [L, W, k] = [shop.sheetL - 2 * shop.trim + shop.kerf, shop.sheetW - 2 * shop.trim + shop.kerf, shop.kerf]
  const sheets: { placed: Placed[]; free: Free[] }[] = []
  for (const p of [...pieces].sort(order)) {
    const ways = [[p.along + k, p.across + k, 0], ...(grain ? [] : [[p.across + k, p.along + k, 1]])]
    let best: { s: number; f: Free; l: number; w: number; turned: boolean; score: number } | null = null
    const look = (s: number) => {
      for (const f of sheets[s].free) for (const [l, w, t] of ways) {
        if (l > f.l + 1e-6 || w > f.w + 1e-6) continue
        const score = Math.min(f.l - l, f.w - w)
        if (!best || score < best.score) best = { s, f, l, w, turned: t === 1, score }
      }
    }
    for (let s = 0; s < sheets.length && !best; s++) look(s)
    if (!best) { sheets.push({ placed: [], free: [{ x: 0, y: 0, l: L, w: W }] }); look(sheets.length - 1) }
    const { s, f, l, w, turned } = best!
    const sheet = sheets[s]
    sheet.placed.push({ ...p, x: f.x + shop.trim, y: f.y + shop.trim, l: l - k, w: w - k, turned })
    sheet.free.splice(sheet.free.indexOf(f), 1)
    const rest: Free[] = lengthFirst
      ? [{ x: f.x + l, y: f.y, l: f.l - l, w }, { x: f.x, y: f.y + w, l: f.l, w: f.w - w }]
      : [{ x: f.x + l, y: f.y, l: f.l - l, w: f.w }, { x: f.x, y: f.y + w, l, w: f.w - w }]
    sheet.free.push(...rest.filter((r) => r.l > k && r.w > k))
  }
  return sheets.map((s) => s.placed)
}

/** Every board piece of the kitchen laid out on commercial boards, one stock per material and colour. */
export function nest(entries: { code: string; cabinet: Cabinet }[], shop: Shop): Stock[] {
  const stocks = new Map<string, { material: string; color: string; finish: Finish | null; pieces: Piece[] }>()
  for (const { code, cabinet } of entries) {
    const parts = buildParts(cabinet), byId = new Map(parts.map((p) => [p.id, p]))
    for (const row of cutList(parts, cabinet.frontT)) {
      if (row.material.startsWith('Vidrio')) continue // ordered cut to size
      for (const id of row.ids) {
        const p = byId.get(id)!, key = row.material + p.color + p.surface
        const s = stocks.get(key) ?? { material: row.material, color: p.color, finish: p.surface as Finish, pieces: [] }
        const [along, across] = grainSize(p)
        s.pieces.push({ label: `${code}.${row.no}`, name: row.name, along, across })
        stocks.set(key, s)
      }
    }
  }
  const [L, W] = [shop.sheetL - 2 * shop.trim, shop.sheetW - 2 * shop.trim]
  return [...stocks.values()].map(({ pieces, ...s }) => {
    const grain = s.finish === 'wood'
    const fits = (p: Piece) => (p.along <= L && p.across <= W) || (!grain && p.across <= L && p.along <= W)
    const good = pieces.filter(fits)
    let sheets: Placed[][] = []
    let score = Infinity
    for (const order of ORDERS) for (const lengthFirst of [true, false]) {
      const t = pack(good, shop, grain, order, lengthFirst)
      // Fewer boards; between equals, the one that leaves the last board emptiest
      const now = t.length + (t.at(-1)?.reduce((a, p) => a + p.l * p.w, 0) ?? 0) / (L * W + 1)
      if (now < score) { score = now; sheets = t }
    }
    const used = good.reduce((a, p) => a + p.along * p.across, 0) / 1e6
    return { ...s, grain, sheets, tooBig: pieces.filter((p) => !fits(p)), used, area: (sheets.length * shop.sheetL * shop.sheetW) / 1e6 }
  }).sort((a, b) => b.used - a.used)
}

// ───────────────────────────── costs

const rateOf = (material: string, c: Cabinet, s: Shop) =>
  material.startsWith('Tablero cuerpo') ? s.body
    : material.startsWith('Tablero frente') ? (c.frontFinish === 'gloss' ? s.frontGloss : c.frontFinish === 'wood' ? s.frontWood : s.front)
      : material.startsWith('Tablero cajón') ? s.drawer : material.startsWith('Vidrio') ? s.glass : material.startsWith('Zócalo') ? s.plinth : s.thin

export interface Cost { boards: number; edges: number; hardware: number; labour: number; price: number }
const cents = (v: number) => Math.round(v * 100) / 100
const cache = new WeakMap<Cabinet, { shop: Shop; cost: Cost }>()

/** Cost of making one cabinet and its selling price. Appliances, sink and hob are not included. */
export function costOf(c: Cabinet, s: Shop): Cost {
  const hit = cache.get(c)
  if (hit?.shop === s) return hit.cost
  const parts = buildParts(c), rows = cutList(parts, c.frontT)
  const boards = rows.reduce((a, r) => a + ((r.qty * r.L * r.W) / 1e6) * rateOf(r.material, c, s), 0) * (1 + s.waste / 100)
  const edges = (rows.reduce((a, r) => a + (r.material.startsWith('Vidrio') ? 0 : r.edgeMm), 0) / 1000) * s.edge
  const hardware = hardwareList(parts).reduce((a, h) => a + Math.ceil(h.qty) * (s.hardware[HARDWARE.find(([, , re]) => re.test(h.name))?.[0] ?? ''] ?? 0), 0)
  const fronts = rows.filter((r) => /^(Puerta|Frente|Panel de lavavajillas)/.test(r.name)).reduce((a, r) => a + r.qty, 0)
  const labour = (s.hours + s.hoursFront * fronts) * s.hourly
  const cost = { boards: cents(boards), edges: cents(edges), hardware: cents(hardware), labour: cents(labour), price: 0 }
  cost.price = cents((cost.boards + cost.edges + cost.hardware + cost.labour) * (1 + s.margin / 100))
  cache.set(c, { shop: s, cost })
  return cost
}

/** Worktop and splashback, in m². */
export const topArea = (cabs: Cabinet[], room: Room, top: Worktop) =>
  worktopRuns(cabs, room, top).reduce((a, { rect: r, rot, wall }) => {
    const [x, z] = [r.x1 - r.x0, r.z1 - r.z0]
    return a + x * z + (wall === 'free' ? 0 : (rot % 180 ? z : x) * top.splash)
  }, 0) / 1e6
const topCost = (cabs: Cabinet[], room: Room, top: Worktop, s: Shop) => cents(topArea(cabs, room, top) * s.top * (1 + s.margin / 100))

export const priceOf = (c: Cabinet, s: Shop) => c.price ?? (s.auto ? costOf(c, s).price : null)
export const topPrice = (cabs: Cabinet[], room: Room, top: Worktop, s: Shop) => top.price ?? (s.auto && cabs.some((c) => c.kind === 'base') ? topCost(cabs, room, top, s) : null)

/** Project total, and how many cabinets have no price yet. */
export function budget(cabs: Cabinet[], room: Room, top: Worktop, s: Shop) {
  const all = [...cabs.map((c) => priceOf(c, s)), ...room.openings.map((o) => o.price ?? null), topPrice(cabs, room, top, s)]
  const net = all.reduce<number>((a, v) => a + Math.round((v ?? 0) * 100), 0), vat = Math.round((net * s.vat) / 100)
  return { net: net / 100, vat: vat / 100, total: (net + vat) / 100, missing: cabs.filter((c) => priceOf(c, s) == null).length }
}
