import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultKitchen, defaultRoom as room, defaultTop as top, makeCabinet, makeOpening, PRESETS, uid, zone } from './catalog.ts'
import { fromJson, tidy, toJson } from './project.ts'
import { snapMove, useStore } from './store.ts'
import { findTips } from './ergonomics.ts'
import { suggestServices } from './services.ts'
import { find, FLOORS, paint, WALLS, WORKTOPS } from './textures.ts'
import { budget, costOf, defaultShop, nest } from './workshop.ts'
import { assemblySteps, buildOpening, buildParts, buildWorktops, cutList, entrance, extents, findCorner, findSlot, findWarnings, hardwareList, resolveZones, toCsv, walk, wallPieces, worktopRuns } from './model.ts'

test('the ready-made kitchen has no clashes and forms three worktops', () => {
  const k = defaultKitchen()
  assert.deepEqual(findWarnings(k, room), [])
  const runs = worktopRuns(k, room, top)
  assert.equal(runs.length, 3)
  assert.deepEqual(runs.find((r) => r.wall === 'left')!.rect.z0, 600) // butts the back run
})

test('every preset stays inside its declared volume, in any construction', () => {
  for (const key of Object.keys(PRESETS))
    for (const backMode of ['groove', 'nailed', 'none'] as const)
      for (const type of ['bar', 'gola', 'cup'] as const) {
        const c = makeCabinet(key, { backMode, joint: 'minifix', frontStyle: 'shaker', sideL: true, fillerR: 40, backPanel: true, equipment: 'none', handle: { type, color: '#000', length: 200 } })
        const e = extents(c)
        const ids = new Set<string>()
        for (const p of buildParts(c)) {
          assert.ok(!ids.has(p.id), `duplicate ${key} ${p.id}`)
          ids.add(p.id)
          assert.ok(p.size.every((s) => s > 0 && Number.isFinite(s)), `${key} ${p.id} size`)
          const lo = p.pos.map((v, i) => v - p.size[i] / 2), hi = p.pos.map((v, i) => v + p.size[i] / 2)
          const protrudes = p.step === 'handles' || p.step === 'appliances' ? 60 : 1
          assert.ok(lo[0] >= -1 && hi[0] <= e.w + 1 && lo[1] >= -2 && hi[1] <= e.h + 1 && lo[2] >= -1 && hi[2] <= e.d + protrudes, `${key} ${p.id} ${lo} ${hi}`)
        }
      }
})

test('cut sizes of a 600 base', () => {
  const rows = cutList(buildParts(makeCabinet('door')), 19)
  const row = (n: string) => { const r = rows.find((q) => q.name === n)!; return [r.qty, r.L, r.W, r.T] }
  assert.deepEqual(row('Costado'), [2, 720, 560, 19])
  assert.deepEqual(row('Base'), [1, 562, 560, 19])
  assert.deepEqual(row('Travesaño superior'), [2, 562, 100, 19])
  assert.deepEqual(row('Trasera'), [1, 709, 578, 8])
  assert.deepEqual(row('Puerta'), [1, 717, 597, 19])
})

test('milled fronts are listed at full thickness', () => {
  const c = makeCabinet('door', { frontStyle: 'shaker' })
  assert.equal(cutList(buildParts(c), c.frontT).find((r) => r.name === 'Puerta')!.T, 19)
})

test('zones always fill the carcass', () => {
  const sum = (c: ReturnType<typeof makeCabinet>) => Math.round(resolveZones(c).reduce((a, b) => a + b))
  assert.equal(sum(makeCabinet('drawers', { zones: [zone('drawer', 500), zone('drawer', 500)] })), 720)
  assert.equal(sum(makeCabinet('drawers', { zones: [zone('drawer', 900), zone('drawer')] })), 720)
  assert.equal(sum(makeCabinet('drawers', { zones: [zone('drawer', 100), zone('door')] })), 720)
})

test('hardware: one runner pair per drawer, two hinges on a low door', () => {
  const qty = (k: string, re: RegExp) => hardwareList(buildParts(makeCabinet(k))).find((h) => re.test(h.name))?.qty
  assert.equal(qty('drawers', /Guía/), 3)
  assert.equal(qty('door', /Bisagra/), 2)
  assert.equal(qty('door', /Soporte/), 4)
})

test('a grooved back goes in before the top; every part has a step', () => {
  const c = makeCabinet('door')
  const parts = buildParts(c)
  const steps = assemblySteps(c, parts)
  const at = (k: string) => steps.findIndex((s) => s.key === k)
  assert.ok(at('back') < at('top'))
  assert.equal(steps.reduce((n, s) => n + s.parts.length, 0), parts.filter((p) => !p.parent).length)
})

test('new cabinets land in a free slot, or report none', () => {
  const k = defaultKitchen()
  const slot = findSlot(k, makeCabinet('door', { wall: 'right' }), room)!
  assert.ok(slot.x >= 579)
  assert.equal(findSlot(k, makeCabinet('door', { wall: 'back' }), room), null)
})

test('CSV neutralises spreadsheet formulas in names', () => {
  assert.match(toCsv([{ code: 'B1', cabinet: makeCabinet('door', { name: '=1+1' }) }]), /"'=1\+1"/)
})

const withOpenings = (...openings: ReturnType<typeof makeOpening>[]) => ({ ...room, openings })

test('a wall loses exactly the area of its openings, even when they overhang', () => {
  const area = (r: typeof room) => wallPieces('back', r).reduce((s, q) => s + (q.x1 - q.x0) * (q.z1 - q.z0), 0)
  const full = room.w * room.h
  assert.equal(area(withOpenings(makeOpening('window', { x: 1000 }), makeOpening('door', { x: 3000 }))), full - 1000 * 1200 - 820 * 2080)
  assert.equal(area(withOpenings(makeOpening('window', { x: room.w - 400 }))), full - 400 * 1200)
})

test('warns about covered windows and blocked doors, but not a window over a low cabinet', () => {
  const low = makeCabinet('door', { x: 1000 }), high = makeCabinet('wallDoor', { x: 1000 })
  const text = (c: typeof low, o: ReturnType<typeof makeOpening>) => findWarnings([c], withOpenings(o)).map((w) => w.text).join()
  assert.equal(text(low, makeOpening('window', { x: 900 })), '')
  assert.match(text(high, makeOpening('window', { x: 900 })), /tapa la ventana V1/)
  // Door on the left wall, hinged by the corner: its leaf sweeps towards a cabinet on the back wall
  const near = makeCabinet('door', { x: 100 })
  const door = { wall: 'left', x: 600 } as const
  assert.equal(text(near, makeOpening('door', door)), '')
  assert.match(text(near, makeOpening('door', { ...door, x: 300 })), /tapa|no abre/)
  const island = makeCabinet('door', { wall: 'free', x: 500, z: 800 })
  assert.match(text(island, makeOpening('door', door)), /no abre del todo/)
  assert.equal(text(island, makeOpening('door', { ...door, swing: 'out' })), '')
  // The far corner of the square lies outside the quarter circle
  const corner = (hinge: 'left' | 'right') => text(makeCabinet('door', { wall: 'free', x: 680, z: hinge === 'left' ? 0 : 1300 }), makeOpening('door', { ...door, hinge }))
  assert.equal(corner('left') + corner('right'), '')
})

test('new cabinets avoid door swings', () => {
  const r = withOpenings(makeOpening('door', { wall: 'back', x: 0 }))
  assert.equal(findSlot([], makeCabinet('door'), r)!.x, 820)
})

test('the splashback leaves the window clear', () => {
  const r = withOpenings(makeOpening('window', { x: 200, w: 300 }))
  const splash = buildWorktops([makeCabinet('door', { x: 0 })], r, top).filter((p) => p.name === 'Aplacado')
  const area = splash.reduce((s, p) => s + p.size[0] * p.size[1], 0)
  assert.equal(area, 600 * 630 - 300 * (850 + 630 - 950))
})

test('door and window parts are valid, with leaves inside the opening', () => {
  for (const type of ['door', 'window'] as const)
    for (const leaves of [1, 2] as const)
      for (const swing of ['in', 'out'] as const) {
        const o = makeOpening(type, { leaves, swing })
        const parts = buildOpening(o)
        assert.equal(new Set(parts.map((p) => p.id)).size, parts.length)
        for (const p of parts.filter((q) => q.motion)) assert.ok(p.pos[0] - p.size[0] / 2 >= 0 && p.pos[0] + p.size[0] / 2 <= o.w)
      }
})

test('dragging snaps to neighbours and goes round what is in the way', () => {
  const bare = { ...room, openings: [] }
  const a = makeCabinet('door', { wall: 'free', x: 1000, z: 2000 }) // 600 wide
  const b = makeCabinet('door', { wall: 'free', x: 2500, z: 2000 })
  const to = (x: number, z = 2000) => snapMove([a, b], b, bare, x, z)
  assert.deepEqual(to(1630, 2020), { x: 1600, z: 2000 }) // close: joins the row
  assert.deepEqual(to(2103), { x: 2100, z: 2000 }) // far: 10 mm grid
  assert.deepEqual(to(1350), { x: 1600, z: 2000 }) // on top, right half
  assert.deepEqual(to(700), { x: 400, z: 2000 }) // past the middle: other side
  assert.deepEqual(to(99999, -500), { x: bare.w - 600, z: 0 }) // stays in the room
  const w = makeCabinet('door', { x: 0 }), v = makeCabinet('door', { x: 2000 })
  assert.deepEqual(snapMove([w, v], v, bare, 100, 999), { x: 600, z: 0 }) // wall units keep to their wall
})

test('the budget adds cabinets, openings and worktop to the cent', () => {
  const cabs = [makeCabinet('door', { price: 0.1 }), makeCabinet('door', { price: 0.2 }), makeCabinet('door'), makeCabinet('door', { price: 0 })]
  const r = { ...room, openings: [makeOpening('door', { price: 320.55 })] }
  assert.deepEqual(budget(cabs, r, { ...top, price: 1000 }, defaultShop), { net: 1320.85, vat: 0, total: 1320.85, missing: 1 })
  assert.deepEqual(budget([], { ...room, openings: [] }, top, defaultShop), { net: 0, vat: 0, total: 0, missing: 0 })
  assert.equal(budget(cabs, r, { ...top, price: 1000 }, { ...defaultShop, vat: 21 }).total, 1598.23)
})

test('visitors start on free floor and never walk through cabinets or walls', () => {
  const k = defaultKitchen()
  const closed = { ...room, front: true }
  let p = entrance(k, closed)
  const go = (dx: number, dz: number, steps = 200) => { for (let i = 0; i < steps; i++) p = walk(k, closed, p, dx, dz) }
  go(0, 50); assert.equal(p.z, room.d - 200) // entrance wall
  go(0, -50); assert.ok(p.z >= 2648 + 200 && p.z < 2900) // island in front
  const z = p.z
  go(-50, -50); assert.ok(p.x < 1600 && p.z < z, 'slides along the island and round it')
  go(0, -50); assert.ok(p.z >= 579 + 200) // back run
  // A cabinet dropped on the visitor does not trap them
  const trap = [makeCabinet('door', { wall: 'free', x: 1000, z: 1000 })]
  assert.deepEqual(walk(trap, closed, { x: 1300, z: 1300 }, 50, 0), { x: 1350, z: 1300 })
  // An open entrance lets them step back outside
  assert.equal(walk([], { ...room, front: false }, { x: 1000, z: room.d }, 0, 500).z, room.d + 500)
  assert.ok(entrance([], { ...room, w: 1000, d: 1000 }).x > 0)
})

test('every material repeats without a seam and the defaults exist', () => {
  for (const list of [WORKTOPS, WALLS, FLOORS]) {
    assert.equal(new Set(list.map((m) => m.id)).size, list.length)
    for (const m of list) {
      const at = (u: number, v: number) => { const o: [number, number, number] = [0, 1, 0]; m.paint(u, v, o); return o }
      for (let i = 0; i < 200; i++) {
        const u = (i * 0.6180339) % 1, v = (i * 0.7548776) % 1
        for (const [x, y] of [[1, 0], [0, 1]]) at(u, v).forEach((c, k) => assert.ok(Math.abs(c - at(u + x, v + y)[k]) < 1e-6 && Number.isFinite(c), `${m.name} at ${u}, ${v}`))
      }
    }
  }
  assert.ok(paint(find(FLOORS, 'damero'), 8, 8).some((b) => b > 0))
  for (const [list, id] of [[WORKTOPS, top.texture], [WALLS, room.wallTexture], [FLOORS, room.floorTexture]] as const) assert.equal(find(list, id).id, id)
})

test('a project survives the trip to JSON and back, whatever it contains', () => {
  const cabinets = [...defaultKitchen(), ...Object.keys(PRESETS).map((k) => makeCabinet(k, { wall: 'free', rot: 270, x: 12.5, price: 99.95 }))]
  const p = { id: 'abc1', name: 'Ático «Sol»', cabinets, room: { ...room, front: true, openings: [makeOpening('door', { price: 0 }), makeOpening('window')], services: suggestServices(cabinets, room, top, uid) }, top: { ...top, price: 10 }, shop: { ...defaultShop, auto: true, vat: 21 } }
  assert.deepEqual(fromJson(toJson(p)), p)
})

test('files that are not projects are refused and hostile values are tamed', () => {
  const file = (o: object) => JSON.stringify({ format: 'taller-de-cocinas', version: 1, id: 'x', name: 'n', cabinets: [], ...o })
  for (const bad of ['', '{', '[]', 'null', '{"cabinets":[]}', file({ version: 2 }), file({ cabinets: [{ kind: 'nope' }] }), file({ cabinets: [null] })]) assert.throws(() => fromJson(bad), Error, bad)
  const c = { ...makeCabinet('door'), id: '"><script>', w: 1e12, h: -5, blind: 1e9, frontColor: 'url(https://x.test)', zones: Array(500).fill({ type: 'x', h: -1, shelves: 1e9 }) }
  const p = fromJson(file({ id: '../../etc', name: 'n'.repeat(500), cabinets: [c, c], room: { w: 'x', wallTexture: '__proto__', openings: [{ w: 1e9 }] }, top: null }))
  assert.match(p.id, /^[\w-]+$/)
  assert.equal(p.name.length, 60)
  assert.notEqual(p.cabinets[0].id, p.cabinets[1].id)
  assert.equal(p.cabinets[0].zones.length, 8)
  assert.equal(p.cabinets[0].frontColor, '#3d5a4c')
  assert.equal(p.room.w, room.w)
  assert.ok(buildParts(p.cabinets[0]).every((q) => q.size.every((v) => Number.isFinite(v) && v > 0)))
})

test('projects are switched without mixing them, and undo does not cross over', () => {
  const s = () => useStore.getState()
  const first = s().id, size = s().cabinets.length
  s().newProject('Dos', false)
  assert.deepEqual([s().name, s().cabinets.length, s().others.length], ['Dos', 0, 1])
  s().add(makeCabinet('door'))
  const second = s().id
  s().openProject(first)
  assert.deepEqual([s().cabinets.length, s().past.length, s().others[0].cabinets.length], [size, 0, 1])
  s().undo()
  assert.equal(s().id, first)
  s().putProject({ ...s().others[0], name: 'Dos bis' }) // same id: replaces it
  assert.deepEqual([s().id, s().name, s().others.length], [second, 'Dos bis', 1])
  // A kitchen saved before projects existed
  const old = tidy({ name: 'Mi cocina', cabinets: defaultKitchen(), room: { ...room, wallTexture: undefined }, top: { color: '#3a3b3c', finish: 'stone' } })
  assert.deepEqual([old.cabinets.length, old.room.wallTexture, old.top.texture, old.top.color], [18, 'pintura', 'marmol-claro', '#3a3b3c'])
})

test('an L fills the corner, joins both worktops and lets its neighbours touch it', () => {
  const bare = { ...room, openings: [] }
  const l = { ...makeCabinet('cornerL'), ...findCorner([], makeCabinet('cornerL'), bare)! }
  const k = [l, makeCabinet('door', { x: 900 }), makeCabinet('door', { wall: 'left', x: 900 })]
  assert.deepEqual(findWarnings(k, bare), [])
  assert.equal(findWarnings([...k, makeCabinet('door', { wall: 'left', x: 700 })], bare).length, 2)
  const inside = makeCabinet('door', { wall: 'free', x: 620, z: 620, w: 200, d: 200 }) // stands in the notch
  assert.deepEqual(findWarnings([l, inside], bare), [])
  const runs = worktopRuns(k, bare, top)
  assert.deepEqual(runs.map((r) => [r.wall, r.rect.x0, r.rect.z0, r.rect.x1, r.rect.z1]), [['back', 0, 0, 1500, 600], ['left', 0, 600, 600, 1500]])
  assert.equal(findCorner([l], makeCabinet('cornerL'), bare)!.blindSide, 'right')
  const base = cutList(buildParts(l)).find((r) => r.name === 'Base en L')!
  assert.deepEqual([base.L, base.W, base.T, base.qty], [862, 862, 19, 1])
  // Mirrored, it is the same furniture
  const area = (c: typeof l) => cutList(buildParts(c)).reduce((a, r) => a + r.qty * r.L * r.W, 0)
  assert.equal(area(l), area({ ...l, blindSide: 'right' }))
})

test('boards: every piece is placed once, inside the board, without overlaps and along the grain', () => {
  const entries = defaultKitchen().map((cabinet, i) => ({ code: `M${i}`, cabinet }))
  const wanted = entries.flatMap(({ cabinet }) => cutList(buildParts(cabinet), cabinet.frontT)).filter((r) => !r.material.startsWith('Vidrio')).reduce((a, r) => a + r.qty, 0)
  const stocks = nest(entries, defaultShop)
  assert.equal(stocks.reduce((a, s) => a + s.sheets.flat().length + s.tooBig.length, 0), wanted)
  assert.equal(stocks.flatMap((s) => s.tooBig).length, 0)
  for (const s of stocks) {
    for (const sheet of s.sheets) sheet.forEach((p, i) => {
      assert.ok(p.x >= 10 && p.y >= 10 && p.x + p.l <= 2790.001 && p.y + p.w <= 2060.001, `${s.material} ${p.label}`)
      if (s.grain) assert.equal(p.turned, false)
      for (const q of sheet.slice(i + 1)) assert.ok(p.x + p.l + 3.99 <= q.x || q.x + q.l + 3.99 <= p.x || p.y + p.w + 3.99 <= q.y || q.y + q.w + 3.99 <= p.y, `${s.material}: ${p.label} and ${q.label}`)
    })
    assert.ok(s.sheets.length <= Math.ceil(s.used / (2.8 * 2.07)) + 1, `${s.material} takes ${s.sheets.length} boards`)
  }
  assert.equal(nest([{ code: 'X', cabinet: makeCabinet('pantry') }], { ...defaultShop, sheetL: 1000 }).flatMap((s) => s.tooBig).length > 0, true)
})

test('calculated prices only fill the gaps, and grow with size and finish', () => {
  const a = makeCabinet('door'), s = defaultShop
  assert.ok(costOf(a, s).price > 50 && costOf(a, s).price < 500)
  assert.ok(costOf({ ...a, w: 900 }, s).price > costOf(a, s).price)
  assert.ok(costOf({ ...a, frontFinish: 'gloss' }, s).price > costOf(a, s).price)
  const cabs = [a, makeCabinet('door', { price: 10 })], r = { ...room, openings: [] }
  assert.equal(budget(cabs, r, top, s).missing, 1)
  const auto = budget(cabs, r, { ...top, price: 0 }, { ...s, auto: true })
  assert.deepEqual([auto.missing, auto.net], [0, Math.round((10 + costOf(a, s).price) * 100) / 100])
})

test('advice points at what is uncomfortable and stays quiet otherwise', () => {
  const codes = new Map<string, string>()
  const has = (cabs: ReturnType<typeof defaultKitchen>, re: RegExp, r = room) => findTips(cabs, r, top, codes).some((t) => re.test(t.text))
  const k = defaultKitchen()
  assert.equal(findTips(k, room, top, codes).filter((t) => /Pasillo/.test(t.text)).length, 1) // left run to island, 1021 mm
  assert.equal(has(k.map((c) => (c.wall === 'free' ? { ...c, x: c.x + 100 } : c)), /Pasillo/), false)
  const near = k.map((c) => (c.wall === 'free' ? { ...c, z: 1400 } : c))
  assert.equal(findTips(near, room, top, codes).filter((t) => /Pasillo de 821 mm/.test(t.text)).length, 1)
  assert.equal(has(k.map((c) => (c.kind === 'wall' ? { ...c, elevation: 1300 } : c)), /queda a 450 mm de la placa/), true)
  assert.equal(has([makeCabinet('hob', { x: 1000 })], /debajo de la ventana/, { ...room, openings: [makeOpening('window', { x: 1000 })] }), true)
  assert.deepEqual(findTips([], room, top, codes), [])
})

test('the proposal feeds every appliance and stays on the walls', () => {
  const k = defaultKitchen(), s = suggestServices(k, room, top, uid)
  for (const note of ['Fregadero', 'Placa de cocción', 'Horno', 'Microondas', 'Frigorífico', 'Lavavajillas', 'Campana', 'Encimera', 'Luz general']) assert.ok(s.some((p) => p.note.startsWith(note)), note)
  for (const p of s) assert.ok(p.x > 0 && p.x < (p.wall === 'back' ? room.w : room.d) && p.h > 0 && p.h < room.h, p.note)
  assert.equal(suggestServices([makeCabinet('sink', { wall: 'free', x: 1000, z: 1000 })], room, top, uid)[0].wall, 'floor')
})
