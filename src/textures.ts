// Catalogue of patterned materials. Each one is a small painter: for a point (u, v) of a
// tile that repeats every `size` metres it writes how much accent colour, how much light and
// how much joint there is. Colours are mixed later, so changing a colour never repaints.

export type Out = [accent: number, shade: number, joint: number]
export interface Material {
  id: string; name: string
  color: string // base colour, which the user may change
  accent?: string; joint?: string
  size: [w: number, h: number] // metres covered by one repetition
  rough: number
  paint: (u: number, v: number, o: Out) => void
}

/** Smooth noise that repeats every 1 in both directions. */
export function noise(px: number, py: number, seed: number) {
  const g = Float32Array.from({ length: px * py }, (_, i) => {
    const s = Math.sin((i + 1) * 127.1 + seed * 311.7) * 43758.5453
    return s - Math.floor(s)
  })
  return (u: number, v: number) => {
    const x = (u - Math.floor(u)) * px, y = (v - Math.floor(v)) * py
    const xi = Math.floor(x), yi = Math.floor(y), tx = x - xi, ty = y - yi
    const fx = tx * tx * (3 - 2 * tx), fy = ty * ty * (3 - 2 * ty)
    const x0 = xi % px, x1 = (xi + 1) % px, y0 = (yi % py) * px, y1 = ((yi + 1) % py) * px
    return (g[y0 + x0] * (1 - fx) + g[y0 + x1] * fx) * (1 - fy) + (g[y1 + x0] * (1 - fx) + g[y1 + x1] * fx) * fy
  }
}
/** Painters are set up on first use: most materials are never shown. */
const lazy = (make: () => Material['paint']): Material['paint'] => {
  let p: Material['paint'] | undefined
  return (u, v, o) => (p ??= make())(u, v, o)
}
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7 + 11.3) * 43758.5453; return s - Math.floor(s) }
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const mod = (a: number, n: number) => ((a % n) + n) % n

// ───────────────────────────── stone

/** Veins along whole-number directions (so they repeat), bent by noise. `sharp` narrows them. */
const veins = (fu: number, fv: number, bend: number, sharp: number, seed: number) => {
  const a = noise(4, 4, seed), b = noise(11, 11, seed + 1), c = noise(37, 37, seed + 2), mask = noise(3, 3, seed + 3)
  return (u: number, v: number) => {
    const ridge = 1 - Math.abs(Math.sin((fu * u + fv * v + bend * (a(u, v) + 0.35 * b(u, v) + 0.12 * c(u, v))) * Math.PI))
    // A crisp line inside a soft halo
    return (0.88 * Math.pow(ridge, sharp) + 0.12 * Math.pow(ridge, sharp / 5)) * step(0.15, 0.7, mask(u, v))
  }
}
/** Marble: main veins, finer ones across, and a cloudy ground. */
const marble = (seed: number, main: [number, number, number, number], fine: [number, number, number, number], k: { main?: number; fine?: number; cloud?: number } = {}) => lazy(() => {
  const m = veins(...main, seed), f = veins(...fine, seed + 10), cloud = noise(5, 5, seed + 20), cloud2 = noise(17, 17, seed + 21)
  const { main: km = 0.8, fine: kf = 0.35, cloud: kc = 0.18 } = k
  return (u, v, o) => {
    const b = cloud2(u, v), c = cloud(u + 0.09 * b, v - 0.07 * b) * 0.72 + b * 0.28
    o[0] = Math.min(1, km * m(u, v) + kf * f(u, v) + kc * step(0.45, 1, c))
    o[1] = 1 - 0.04 * c
  }
})
const granite = (seed: number, fine: number, density: number, blotch = 0.2) => lazy(() => {
  const a = noise(fine, fine, seed), b = noise(fine * 2, fine * 2, seed + 1), c = noise(Math.round(fine / 3), Math.round(fine / 3), seed + 2)
  return (u, v, o) => {
    const n = a(u, v) * 0.55 + b(u, v) * 0.45
    o[0] = step(1 - density, 1 - density + 0.12, n)
    o[1] = 1.06 - blotch + blotch * c(u, v) - 0.1 * step(0.6, 0.8, b(v, u))
  }
})
/** Chips of two sizes in cement. */
const terrazzo = (seed: number, cells: number) => lazy(() => {
  const wobble = noise(cells * 3, cells * 3, seed), grain = noise(200, 200, seed + 1)
  const chips = (n: number, s: number) => {
    // One chip per cell: centre, turn, flattening, radius and tone
    const g = Float32Array.from({ length: n * n * 7 }, (_, i) => {
      const cell = Math.floor(i / 7), a = cell % n, b = Math.floor(cell / n), h = hash(a + s, b)
      return [0.2 + 0.6 * h, 0.2 + 0.6 * hash(b + s, a + 7), Math.cos(h * 6.28), Math.sin(h * 6.28), 0.55 + 0.4 * hash(a, b + s), 0.16 + 0.26 * hash(a + 3, b + s), hash(a + s, b + 31) + 0.001][i % 7]
    })
    return (x: number, y: number) => {
      const cx = Math.floor(x), cy = Math.floor(y)
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const k = (mod(cy + j, n) * n + mod(cx + i, n)) * 7
        const dx = x - cx - i - g[k], dy = y - cy - j - g[k + 1], p = dx * g[k + 2] + dy * g[k + 3], q = (dy * g[k + 2] - dx * g[k + 3]) / g[k + 4]
        if (p * p + q * q < g[k + 5] * g[k + 5]) return g[k + 6]
      }
      return 0
    }
  }
  const big = chips(cells, seed), small = chips(cells * 3, seed + 50)
  return (u, v, o) => {
    const w = (wobble(u, v) - 0.5) * 0.35
    const c = big(u * cells + w, v * cells - w) || small(u * cells * 3 + w, v * cells * 3 - w)
    o[0] = c > 0.55 ? 0.35 + 0.65 * hash(Math.floor(c * 997), 3) : 0
    o[1] = c > 0 && c <= 0.55 ? 0.62 + 0.55 * c : 0.96 + 0.04 * grain(u, v)
  }
})
const travertine = lazy(() => {
  const wave = noise(3, 4, 41), band = noise(2, 26, 42), thin = noise(4, 90, 43), pit = noise(70, 160, 44), where = noise(5, 9, 45)
  return (u, v, o) => {
    const y = v + (wave(u, v) - 0.5) * 0.07
    o[0] = 0.75 * step(0.35, 0.9, band(u, y)) + 0.25 * thin(u, y)
    o[1] = 1 - 0.35 * step(0.74, 0.84, pit(u, y)) * step(0.4, 0.7, where(u, v))
  }
})
const cement = (seed: number, strength = 1) => lazy(() => {
  const a = noise(4, 4, seed), b = noise(14, 14, seed + 1), c = noise(120, 120, seed + 2)
  return (u, v, o) => { o[1] = 1 - strength * (0.14 - 0.07 * a(u, v) - 0.04 * b(u, v) - 0.03 * c(u, v)) }
})
const plain: Material['paint'] = () => {}

// ───────────────────────────── wood and tiles

/** Grain for a point given in metres: x across, y along. */
const grain = lazy2(() => {
  const warp = noise(5, 3, 61), fine = noise(260, 7, 62), mid = noise(50, 4, 63), broad = noise(6, 3, 64)
  return (x: number, y: number, id: number) => {
    const u = x / 0.9 + id * 0.377, v = y / 2.4 + id * 0.613
    const ring = Math.sin((u * 11 + warp(u, v) * 3) * Math.PI * 2) * 0.5 + 0.5
    return 0.8 + 0.08 * broad(u, v) + 0.08 * ring + 0.07 * mid(u, v) - 0.13 * Math.pow(fine(u, v), 3)
  }
})
function lazy2<A extends unknown[]>(make: () => (...a: A) => number) {
  let f: ((...a: A) => number) | undefined
  return (...a: A) => (f ??= make())(...a)
}

type Cell = { edge: number; x: number; y: number; id: number } // metres to the nearest edge and from the corner
/** Courses of cols × rows pieces; each row is shifted by `shift` of a piece. */
const courses = (cols: number, rows: number, w: number, h: number, shift: number | ((row: number) => number)) => (u: number, v: number, c: Cell) => {
  const row = Math.floor(v * rows), r = mod(row, rows)
  const x = u * cols + (typeof shift === 'number' ? (r % 2) * shift : shift(r)), col = Math.floor(x)
  c.x = (x - col) * (w / cols); c.y = (v * rows - row) * (h / rows)
  c.edge = Math.min(c.x, w / cols - c.x, c.y, h / rows - c.y)
  c.id = hash(mod(col, cols), r)
}
type Layout = ReturnType<typeof courses>
const tiled = (layout: Layout, joint: number, body: (c: Cell, o: Out, u: number, v: number) => void): Material['paint'] => {
  const c: Cell = { edge: 0, x: 0, y: 0, id: 0 }
  return (u, v, o) => {
    layout(u, v, c)
    body(c, o, u, v)
    o[2] = 1 - step(joint * 0.35, joint * 0.65, c.edge)
    o[1] *= 1 - 0.12 * (1 - step(joint * 0.5, joint * 0.5 + 0.005, c.edge)) // rounded arris
  }
}
const planks = (tone = 0.22) => (c: Cell, o: Out) => { o[1] = grain(c.x, c.y, Math.floor(c.id * 90)) * (1 - tone / 2 + tone * c.id) }
/** Strips from floor to ceiling, with no joints across. */
// The grain repeats every 2.4 m, so `h` must be a multiple of that
const strips = (n: number, w: number, h: number): Layout => (u, v, c) => {
  const col = Math.floor(u * n)
  c.x = (u * n - col) * (w / n); c.y = v * h
  c.edge = Math.min(c.x, w / n - c.x)
  c.id = hash(mod(col, n), 0)
}
/** Boards run along v. */
const boards = (cols: number, rows: number, w: number, h: number): Layout => (u, v, c) => {
  const col = Math.floor(u * cols), k = mod(col, cols)
  const y = v * rows + hash(k, 5), row = Math.floor(y)
  c.x = (u * cols - col) * (w / cols); c.y = (y - row) * (h / rows)
  c.edge = Math.min(c.x, w / cols - c.x, c.y, h / rows - c.y)
  c.id = hash(k, mod(row, rows))
}
/** Herringbone at 45° to the walls with boards n times as long as wide. Covers 2·n·√2 widths. */
const herringbone = (n: number, w: number): Layout => (u, v, c) => {
  const x = (u + v) * 2 * n, y = (u - v) * 2 * n, i = Math.floor(x), j = Math.floor(y), k = mod(i - j, 2 * n)
  const lying = k < n
  const [ci, cj] = lying ? [i - k, j] : [i, j - (2 * n - 1 - k)]
  const [along, across] = lying ? [x - ci, y - cj] : [y - cj, x - ci]
  c.x = across * w; c.y = along * w
  c.edge = Math.min(across, 1 - across, along, n - along) * w
  c.id = hash(mod(ci, 2 * n) + (lying ? 0 : 40), mod(cj, 2 * n))
}
/** Hexagons of side s: cols × 2·rows of them in √3·s·cols by 3·s·rows. */
const hexagons = (cols: number, rows: number, s: number): Layout => (u, v, c) => {
  const x = u * cols, y = v * rows
  let best = Infinity
  for (const half of [0, 0.5]) {
    const i = Math.round(x - half), j = Math.round(y - half)
    const dx = Math.abs(x - half - i) * Math.sqrt(3), dy = Math.abs(y - half - j) * 3
    const d = Math.max(dx, dx / 2 + (dy * Math.sqrt(3)) / 2)
    if (d < best) { best = d; c.id = hash(mod(i, cols) + half * 60, mod(j, rows)); c.x = dx * s; c.y = dy * s }
  }
  c.edge = (Math.sqrt(3) / 2 - best) * s
}
const glaze = (spread: number) => lazy(() => { const a = noise(9, 9, 71); return (u, v, o) => { o[1] = 1 - spread * 0.4 * a(u, v) } })
const tile = (spread: number, seed = 0) => {
  const g = glaze(spread)
  return (c: Cell, o: Out, u: number, v: number) => { g(u, v, o); o[1] *= 1 - spread * hash(Math.floor(c.id * 999), seed) }
}
const clay = lazy(() => { const a = noise(30, 30, 81), b = noise(130, 130, 82); return (u, v, o) => { o[1] = 0.8 + 0.12 * a(u, v) + 0.1 * b(u, v) } })
const brick = (c: Cell, o: Out, u: number, v: number) => { clay(u, v, o); o[1] *= 0.76 + 0.34 * c.id }
/** A slab cut from a big stone: every tile shows a different spot of it. */
const slabs = (paint: Material['paint'], tone = 0.05) => (c: Cell, o: Out, u: number, v: number) => { paint(u + c.id * 3.7, v + c.id * 1.9, o); o[1] *= 1 - tone * c.id }

/** Encaustic tile: quarter rings on the corners round a star. */
const encaustic = (c: Cell, o: Out) => {
  const x = Math.abs(c.x / 0.2 - 0.5), y = Math.abs(c.y / 0.2 - 0.5) // 0 centre, 0.5 edge
  const corner = Math.hypot(0.5 - x, 0.5 - y)
  const petal = Math.hypot(x - y, 0) < 0.07 * Math.sin(Math.min(1, (x + y) / 0.52) * Math.PI)
  const line = (d: number, w: number) => 1 - step(w, w + 0.012, Math.abs(d))
  o[0] = Math.max(line(corner - 0.4, 0.045), line(corner - 0.27, 0.012), corner < 0.15 ? 0.55 : 0, petal ? 1 : 0, x + y < 0.09 ? 1 : 0)
  o[1] = 1 - 0.05 * c.id
}

const CARRARA = marble(101, [2, 1, 1.1, 9], [3, -2, 1.4, 16], { main: 0.5, fine: 0.35, cloud: 0.35 })
const CALACATTA = marble(131, [2, 1, 0.75, 22], [3, -1, 0.9, 50], { main: 1, fine: 0.45, cloud: 0.14 })
const oakFloor = tiled(boards(8, 1, 1.44, 1.8), 0.002, planks())

export const WORKTOPS: Material[] = [
  { id: 'marmol-claro', name: 'Mármol claro', color: '#eeece7', accent: '#a8a49c', size: [1.6, 1.6], rough: 0.28, paint: marble(7, [2, 1, 0.55, 26], [1, 2, 0.6, 40], { main: 0.6, fine: 0.2, cloud: 0.1 }) },
  { id: 'carrara', name: 'Carrara', color: '#eef0f0', accent: '#8b959b', size: [2, 2], rough: 0.24, paint: CARRARA },
  { id: 'calacatta', name: 'Calacatta oro', color: '#f5f3ee', accent: '#a98a5c', size: [2.2, 2.2], rough: 0.2, paint: CALACATTA },
  { id: 'estatuario', name: 'Estatuario', color: '#f6f6f4', accent: '#5f696f', size: [2.4, 2.4], rough: 0.2, paint: marble(163, [2, -1, 0.7, 26], [1, 3, 0.8, 60], { main: 1, fine: 0.4, cloud: 0.1 }) },
  { id: 'crema', name: 'Crema marfil', color: '#e8dcc5', accent: '#c19f6e', size: [1.8, 1.8], rough: 0.28, paint: marble(191, [2, 1, 1.6, 22], [3, 2, 1.8, 30], { main: 0.6, fine: 0.4, cloud: 0.3 }) },
  { id: 'rosa', name: 'Rosa Portugal', color: '#e6c9bb', accent: '#a5685a', size: [2, 2], rough: 0.26, paint: marble(211, [1, 2, 0.9, 18], [2, -1, 1.1, 40], { main: 0.6, fine: 0.4, cloud: 0.35 }) },
  { id: 'emperador', name: 'Emperador', color: '#5b4436', accent: '#cdb491', size: [1.6, 1.6], rough: 0.24, paint: marble(233, [2, 3, 1.3, 34], [4, -3, 1.5, 40], { main: 0.9, fine: 0.6, cloud: 0.2 }) },
  { id: 'verde', name: 'Verde Guatemala', color: '#24443a', accent: '#9dbfae', size: [1.8, 1.8], rough: 0.22, paint: marble(257, [2, 1, 1.4, 20], [3, -2, 1.5, 30], { main: 0.6, fine: 0.4, cloud: 0.25 }) },
  { id: 'marquina', name: 'Negro Marquina', color: '#1c1d1f', accent: '#ecebe6', size: [2, 2], rough: 0.18, paint: marble(281, [1, 2, 0.8, 60], [3, -1, 1, 110], { main: 1.1, fine: 0.7, cloud: 0.03 }) },
  { id: 'travertino', name: 'Travertino', color: '#e0d2ba', accent: '#bb9f7a', size: [1.6, 1.6], rough: 0.45, paint: travertine },
  { id: 'granito-gris', name: 'Granito gris', color: '#a6a8a7', accent: '#2f3133', size: [0.7, 0.7], rough: 0.3, paint: granite(301, 130, 0.42) },
  { id: 'granito-negro', name: 'Granito negro', color: '#2b2d2f', accent: '#9aa1a6', size: [0.7, 0.7], rough: 0.24, paint: granite(307, 150, 0.34) },
  { id: 'terrazo', name: 'Terrazo', color: '#ece8e0', accent: '#b4694c', size: [0.8, 0.8], rough: 0.3, paint: terrazzo(5, 14) },
  { id: 'cuarzo', name: 'Cuarzo blanco', color: '#f2f1ed', accent: '#b9b7b0', size: [0.5, 0.5], rough: 0.26, paint: granite(311, 110, 0.3, 0.06) },
  { id: 'cemento', name: 'Cemento', color: '#aaa8a2', size: [2.2, 2.2], rough: 0.6, paint: cement(21, 1.4) },
  { id: 'roble', name: 'Roble', color: '#cda274', size: [0.72, 2.4], rough: 0.55, paint: tiled(boards(6, 2, 0.72, 2.4), 0.0008, planks(0.14)) },
  { id: 'nogal', name: 'Nogal', color: '#80573c', size: [0.72, 2.4], rough: 0.5, paint: tiled(boards(6, 2, 0.72, 2.4), 0.0008, planks(0.18)) },
  { id: 'liso', name: 'Laminado liso', color: '#f3f2ee', size: [1, 1], rough: 0.5, paint: plain },
]

const stucco = lazy(() => { const a = noise(7, 7, 401), b = noise(40, 26, 402), c = noise(190, 190, 403); return (u, v, o) => { o[1] = 0.88 + 0.07 * a(u, v) + 0.06 * b(u, v) + 0.05 * c(u, v) } })
const rubble: Layout = (() => {
  const rows = 9, tops = Array.from({ length: rows + 1 }, (_, i) => (i === 0 || i === rows ? i : i + 0.5 * (hash(i, 77) - 0.5)) / rows)
  return (u, v, c) => {
    const fv = v - Math.floor(v), r = tops.findIndex((t) => t > fv) - 1
    const n = 4 + Math.floor(hash(r, 9) * 3), at = (i: number) => (i + 0.55 * (hash(mod(i, n), r + 20) - 0.5)) / n
    const x = u + hash(r, 3)
    let i = Math.floor(x * n)
    if (x < at(i)) i--; else if (x >= at(i + 1)) i++
    c.x = (x - at(i)) * 1.8; c.y = (fv - tops[r]) * 1.35
    c.edge = Math.min(c.x, (at(i + 1) - x) * 1.8, c.y, (tops[r + 1] - fv) * 1.35)
    c.id = hash(mod(i, n), r)
  }
})()

export const WALLS: Material[] = [
  { id: 'pintura', name: 'Pintura lisa', color: '#e9e8e3', size: [1, 1], rough: 0.95, paint: plain },
  { id: 'estuco', name: 'Estuco', color: '#e0d6c6', size: [1.6, 1.6], rough: 0.9, paint: stucco },
  { id: 'microcemento', name: 'Microcemento', color: '#bdbab3', size: [2.6, 2.6], rough: 0.75, paint: cement(411, 1.5) },
  { id: 'ladrillo', name: 'Ladrillo visto', color: '#b5694b', joint: '#cbc3b6', size: [1, 0.96], rough: 0.92, paint: tiled(courses(4, 16, 1, 0.96, 0.5), 0.011, brick) },
  { id: 'ladrillo-blanco', name: 'Ladrillo blanco', color: '#f1eee8', joint: '#d9d5cc', size: [1, 0.96], rough: 0.85, paint: tiled(courses(4, 16, 1, 0.96, 0.5), 0.011, (c, o, u, v) => { clay(u, v, o); o[1] = 0.55 + 0.4 * o[1] + 0.06 * c.id }) },
  { id: 'metro', name: 'Azulejo metro', color: '#f4f4f1', joint: '#b3b5b2', size: [0.9, 0.9], rough: 0.14, paint: tiled(courses(6, 12, 0.9, 0.9, 0.5), 0.003, tile(0.05)) },
  { id: 'vertical', name: 'Azulejo vertical', color: '#c9d6cf', joint: '#eceeea', size: [0.6, 0.8], rough: 0.16, paint: tiled(courses(10, 4, 0.6, 0.8, 0), 0.003, tile(0.14, 3)) },
  { id: 'zellige', name: 'Zellige', color: '#dfe6df', joint: '#cfd2ca', size: [1, 1], rough: 0.12, paint: tiled(courses(10, 10, 1, 1, 0), 0.002, tile(0.24, 5)) },
  { id: 'espiga', name: 'Azulejo en espiga', color: '#eef0ec', joint: '#a9ada9', size: [Math.SQRT2 * 0.4, Math.SQRT2 * 0.4], rough: 0.16, paint: tiled(herringbone(4, 0.05), 0.003, tile(0.07, 7)) },
  { id: 'hexagono', name: 'Hexágonos', color: '#f0efeb', joint: '#8d9391', size: [Math.sqrt(3) * 0.06 * 8, 3 * 0.06 * 5], rough: 0.2, paint: tiled(hexagons(8, 5, 0.06), 0.003, tile(0.06, 9)) },
  { id: 'lamas', name: 'Lamas de madera', color: '#cda274', joint: '#2a211a', size: [0.64, 2.4], rough: 0.6, paint: tiled(strips(16, 0.64, 2.4), 0.014, (c, o) => { o[1] = grain(c.x, c.y, Math.floor(c.id * 90)) * (0.94 + 0.1 * c.id) }) },
  { id: 'panel', name: 'Panel de madera', color: '#c99d6e', joint: '#6a4a2f', size: [1.2, 2.4], rough: 0.55, paint: tiled(strips(2, 1.2, 2.4), 0.004, planks(0.08)) },
  { id: 'piedra', name: 'Piedra natural', color: '#bdb3a2', joint: '#8d8577', size: [1.8, 1.35], rough: 0.95, paint: tiled(rubble, 0.016, (c, o, u, v) => { clay(u, v, o); o[1] *= 0.72 + 0.4 * c.id }) },
  { id: 'marmol', name: 'Mármol Calacatta', color: '#f5f3ee', accent: '#a98a5c', joint: '#d5d1c8', size: [2.4, 2.4], rough: 0.2, paint: tiled(courses(2, 2, 2.4, 2.4, 0), 0.002, (_c, o, u, v) => CALACATTA(u, v, o)) },
  { id: 'rayas', name: 'Papel de rayas', color: '#efebe1', accent: '#b9c6bd', size: [0.48, 0.48], rough: 0.95, paint: (u, _v, o) => { const x = mod(u * 4, 1); o[0] = x < 0.5 || Math.abs(x - 0.75) < 0.02 ? 1 : 0 } },
]

export const FLOORS: Material[] = [
  { id: 'microcemento', name: 'Microcemento', color: '#b9b4aa', size: [2.2, 2.2], rough: 0.7, paint: cement(21) },
  { id: 'roble', name: 'Tarima de roble', color: '#cfa87d', joint: '#6b4d33', size: [1.44, 1.8], rough: 0.55, paint: oakFloor },
  { id: 'roble-gris', name: 'Roble gris', color: '#b0a698', joint: '#5d564d', size: [1.44, 1.8], rough: 0.6, paint: oakFloor },
  { id: 'nogal', name: 'Tarima de nogal', color: '#875d42', joint: '#38251a', size: [1.44, 1.8], rough: 0.5, paint: oakFloor },
  { id: 'espiga', name: 'Roble en espiga', color: '#cba276', joint: '#6b4d33', size: [Math.SQRT2 * 0.9, Math.SQRT2 * 0.9], rough: 0.5, paint: tiled(herringbone(5, 0.09), 0.002, planks(0.26)) },
  { id: 'barro', name: 'Barro cocido', color: '#c27b58', joint: '#d3c2ad', size: [1.2, 1.2], rough: 0.85, paint: tiled(courses(4, 4, 1.2, 1.2, 0), 0.008, brick) },
  { id: 'porcelanico', name: 'Porcelánico gris', color: '#b4b6b4', joint: '#8b8e8c', size: [2.4, 2.4], rough: 0.45, paint: tiled(courses(4, 4, 2.4, 2.4, 0), 0.003, slabs(cement(431, 1.3))) },
  { id: 'pizarra', name: 'Pizarra', color: '#565c5e', joint: '#363a3c', size: [2.4, 1.2], rough: 0.7, paint: tiled(courses(4, 4, 2.4, 1.2, 0.5), 0.004, slabs(cement(441, 2.4), 0.2)) },
  { id: 'marmol', name: 'Mármol pulido', color: '#eff0ef', accent: '#8b959b', joint: '#c4c6c5', size: [3.2, 3.2], rough: 0.14, paint: tiled(courses(4, 4, 3.2, 3.2, 0), 0.002, slabs(CARRARA)) },
  { id: 'travertino', name: 'Travertino', color: '#ddceb5', accent: '#bb9f7a', joint: '#b9a88c', size: [2.4, 1.6], rough: 0.5, paint: tiled(courses(4, 4, 2.4, 1.6, 0.5), 0.003, slabs(travertine, 0.08)) },
  { id: 'terrazo', name: 'Terrazo', color: '#e6e1d8', accent: '#b4694c', size: [1.2, 1.2], rough: 0.28, paint: terrazzo(9, 18) },
  { id: 'damero', name: 'Damero', color: '#f0eee8', accent: '#2a2c2e', joint: '#9b9a95', size: [1.6, 1.6], rough: 0.25, paint: tiled(courses(4, 4, 1.6, 1.6, 0), 0.002, (c, o, u, v) => { o[0] = (Math.floor(u * 4) + Math.floor(v * 4)) % 2; o[1] = 1 - 0.05 * c.id }) },
  { id: 'hidraulica', name: 'Baldosa hidráulica', color: '#ebe6da', accent: '#3d5b6d', joint: '#c9c3b5', size: [0.8, 0.8], rough: 0.6, paint: tiled(courses(4, 4, 0.8, 0.8, 0), 0.0015, encaustic) },
  { id: 'hexagono', name: 'Hexágonos', color: '#dcd8cd', joint: '#a39f94', size: [Math.sqrt(3) * 0.12 * 6, 3 * 0.12 * 4], rough: 0.5, paint: tiled(hexagons(6, 4, 0.12), 0.003, tile(0.12, 13)) },
]

/** Unknown ids, such as one removed from the catalogue, fall back to the first. */
export const find = (list: Material[], id: string) => list.find((m) => m.id === id) ?? list[0]

/** One repetition as bytes: accent, shade, joint, unused. */
export function paint(m: Material, w: number, h: number, span = 1): Uint8Array {
  const data = new Uint8Array(w * h * 4)
  const o: Out = [0, 1, 0]
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      o[0] = 0; o[1] = 1; o[2] = 0
      m.paint(((x + 0.5) / w) * span, ((y + 0.5) / h) * span, o)
      for (let k = 0; k < 3; k++) data[i + k] = Math.round(Math.min(1, Math.max(0, o[k])) * 255)
      data[i + 3] = 255
    }
  return data
}
