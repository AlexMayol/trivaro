import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultKitchen, defaultRoom as room, defaultTop as top, makeCabinet, makeOpening, PRESETS, zone } from './catalog.ts'
import { snapMove } from './store.ts'
import { assemblySteps, budget, buildOpening, buildParts, buildWorktops, cutList, extents, findSlot, findWarnings, hardwareList, resolveZones, toCsv, wallPieces, worktopRuns } from './model.ts'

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
  assert.deepEqual(budget(cabs, r, { ...top, price: 1000 }), { total: 1320.85, missing: 1 })
  assert.deepEqual(budget([], { ...room, openings: [] }, top), { total: 0, missing: 0 })
})
