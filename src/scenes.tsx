import { Environment, Html, Lightformer, Line, OrbitControls, PerspectiveCamera } from '@react-three/drei'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import {
  assemblySteps, buildOpening, buildParts, buildWorktops, cutList, extents, floorRects, openingOrigin, origin, WALL_T, wallLength, wallPieces,
  type Cabinet, type Opening, type Part, type Room, type RoomWall, type Service, type V3, type Worktop,
} from './model.ts'
import { isTouch, Primitives, type Item, type Pose } from './primitives.tsx'
import { skinOf } from './skins.ts'
import { servicePlace, SERVICES } from './services.ts'
import { snapMove } from './store.ts'
import { find, FLOORS, WALLS } from './textures.ts'
import { Walker } from './Walk.tsx'

const MM = 0.001
RectAreaLightUniformsLib.init()

/** Vertical field of view that keeps the same width in frame when the viewer is narrow, as on a phone. */
const REF_ASPECT = 1.1
function useFov(base: number) {
  const aspect = useThree((s) => s.size.width / s.size.height)
  if (aspect >= REF_ASPECT) return base
  return Math.min(75, (360 / Math.PI) * Math.atan((Math.tan((base * Math.PI) / 360) * REF_ASPECT) / aspect))
}

export function Lights({ size, fill, night = false }: { size: number; fill: number; night?: boolean }) {
  return (
    <>
      <Environment resolution={256} frames={1} environmentIntensity={night ? 0.13 : fill}>
        <color attach="background" args={['#8d949a']} />
        <Lightformer form="rect" intensity={3.2} position={[0, 6, 2]} rotation-x={Math.PI / 2} scale={[9, 7, 1]} />
        <Lightformer form="rect" intensity={2.4} position={[-7, 3, 4]} rotation-y={Math.PI / 2.6} scale={[5, 5, 1]} color="#fff3df" />
        <Lightformer form="rect" intensity={1.6} position={[7, 2.5, 3]} rotation-y={-Math.PI / 2.4} scale={[4, 5, 1]} color="#dfeaff" />
      </Environment>
      <directionalLight
        key={size} castShadow={!night} intensity={night ? 0.06 : 2.1} color={night ? '#9fb6e8' : '#fff4e4'} position={[size * 0.55, size * 1.1, size * 1.05]}
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0002} shadow-normalBias={0.012} shadow-radius={5}
        shadow-camera-left={-size} shadow-camera-right={size} shadow-camera-top={size} shadow-camera-bottom={-size} shadow-camera-far={size * 5}
      />
    </>
  )
}

// Cabinets are immutable, so an unchanged one never rebuilds its parts
const cache = new WeakMap<Cabinet, { t: number; parts: Part[] }>()
function partsOf(c: Cabinet, t: number) {
  let hit = cache.get(c)
  if (!hit || hit.t !== t) cache.set(c, (hit = { t, parts: buildParts(c, t) }))
  return hit.parts
}

const NO_HIGHLIGHT = null

export function KitchenScene({ cabinets, room, top, selected, open, showTop, showWall, instant, walk, opened, night = false, onSelect, onOpen, onMove }: {
  cabinets: Cabinet[]; room: Room; top: Worktop; selected: string | null; open: boolean
  showTop: boolean; showWall: boolean; instant?: boolean; onSelect: (id: string | null) => void; onOpen: (id: string) => void
  onMove: (id: string, x: number, z: number) => void
  night?: boolean // lamps and strips under the wall cabinets instead of daylight
  walk?: boolean // first person: picking reports what to open instead of selecting
  opened?: ReadonlySet<string> // cabinets and openings that do the opposite of `open`
}) {
  const [hover, setHover] = useState<string | null>(null)
  const fov = useFov(38)
  const items = useMemo(() => {
    const out: Item[] = []
    for (const c of cabinets) {
      if (c.kind === 'wall' && !showWall) continue
      const o = origin(c, room)
      const base = new THREE.Matrix4()
        .makeTranslation((o.x - room.w / 2) * MM, extents(c).y0 * MM, (o.z - room.d / 2) * MM)
        .multiply(new THREE.Matrix4().makeRotationY((o.rot * Math.PI) / 180))
        .scale(new THREE.Vector3(MM, MM, MM))
      for (const part of partsOf(c, top.t)) out.push({ key: `${c.id}/${part.id}`, owner: c.id, part, base, step: 0 })
    }
    if (showTop) {
      const base = new THREE.Matrix4().makeTranslation((-room.w / 2) * MM, 0, (-room.d / 2) * MM).scale(new THREE.Vector3(MM, MM, MM))
      for (const part of buildWorktops(cabinets, room, top)) out.push({ key: part.id, owner: '', part, base, step: 0 })
    }
    return out
  }, [cabinets, room, top, showTop, showWall])
  const points = useMemo(() => room.services.filter((s) => s.wall === 'floor').map((s) => serviceItem(s, room)), [room])
  const pose = useMemo<Pose>(() => ({ open: open ? 1 : 0, explode: 0, step: null, highlight: NO_HIGHLIGHT, instant, opened }), [open, instant, opened])

  const { grab, dragging } = useCabinetDrag(cabinets, room, onMove)
  useEffect(() => {
    document.body.style.cursor = dragging ? 'grabbing' : !hover ? '' : hover === selected ? 'grab' : 'pointer'
    return () => { document.body.style.cursor = '' }
  }, [hover, selected, dragging])

  /** Worktops belong to no cabinet: a hit on one counts for the base cabinet below. */
  const ownerAt = (i: Item, p: THREE.Vector3) => {
    if (i.owner) return i.owner
    const x = p.x / MM + room.w / 2, z = p.z / MM + room.d / 2
    return cabinets.find((c) => {
      return c.kind === 'base' && floorRects(c, room).some((f) => x >= f.x0 && x <= f.x1 + 1 && z >= f.z0 && z <= f.z1 + 1)
    })?.id ?? null
  }

  /** With the mouse free, the first click only captures it. */
  const pick = (i: Item, e: ThreeEvent<MouseEvent>) => {
    if (!walk) onSelect(ownerAt(i, e.point))
    else if (i.owner && (document.pointerLockElement || isTouch(e))) onSelect(i.owner)
  }

  const [w, d] = [room.w * MM, room.d * MM]
  const frame = (id: string | null) => cabinets.find((c) => c.id === id && (showWall || c.kind !== 'wall'))
  const sel = frame(selected), hov = hover !== selected ? frame(hover) : undefined

  return (
    <>
      {night && <NightLights cabinets={showWall ? cabinets : []} room={room} />}
      {points.length > 0 && <Primitives items={points} pose={pose} onPick={pick} />}
      {walk ? <Walker cabinets={cabinets} room={room} night={night} /> : <>
        <PerspectiveCamera makeDefault fov={fov} near={0.05} far={60} position={[w * 0.34, 2.6, d / 2 + 4.3]} />
        <OrbitControls makeDefault target={[0.12, 0.98, -0.35]} minDistance={0.8} maxDistance={14} maxPolarAngle={Math.PI / 2 - 0.02} />
      </>}
      <Primitives items={items} pose={pose} onPick={pick} onOpen={(i) => !walk && i.owner && onOpen(i.owner)}
        onGrab={(i, e) => {
          e.stopPropagation() // a cabinet hidden behind this one must not be grabbed
          if (!walk && e.button === 0 && selected && ownerAt(i, e.point) === selected) grab(selected, e)
        }}
        onHover={(i) => setHover(i?.owner || null)} />
      {sel && <Outline c={sel} room={room} color="#2456c4" width={2.5} />}
      {hov && <Outline c={hov} room={room} color="#6d8fd8" width={1.2} />}
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[w, d]} />
        <primitive object={skinOf(find(FLOORS, room.floorTexture))} attach="material" color={room.floorColor} />
      </mesh>
      {(['back', 'left', 'right', 'front'] as const).map((wall) => (wall !== 'front' || room.front) && (
        <RoomSide key={wall} wall={wall} room={room} pose={pose} selected={selected} night={night} onPick={walk ? pick : (i) => onSelect(i.owner)} onHover={setHover} />
      ))}
    </>
  )
}

/**
 * Drags the selected cabinet: along its wall, or over the floor when it stands free.
 * Orbiting is paused meanwhile, and the grabbed point stays under the pointer.
 */
function useCabinetDrag(cabinets: Cabinet[], room: Room, onMove: (id: string, x: number, z: number) => void) {
  const { camera, gl } = useThree()
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null
  const [dragging, setDragging] = useState(false)
  const live = useRef({ cabinets, room, onMove })
  useLayoutEffect(() => { live.current = { cabinets, room, onMove } })
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const grab = (id: string, e: ThreeEvent<PointerEvent>) => {
    const c = cabinets.find((q) => q.id === id)
    if (!c || stop.current) return
    const from = e.point.clone()
    const { pointerId, clientX, clientY } = e.nativeEvent
    const slack = e.nativeEvent.pointerType === 'touch' ? 12 : 4 // same as a click, so selecting never nudges
    const axis = c.wall === 'left' || c.wall === 'right' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), -from.y)
    const caster = new THREE.Raycaster(), hit = new THREE.Vector3()
    let moving = false

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      if (!moving && Math.hypot(ev.clientX - clientX, ev.clientY - clientY) <= slack) return
      if (!moving) { moving = true; setDragging(true) }
      const box = gl.domElement.getBoundingClientRect()
      caster.setFromCamera(new THREE.Vector2(((ev.clientX - box.left) / box.width) * 2 - 1, 1 - ((ev.clientY - box.top) / box.height) * 2), camera)
      let [x, z] = [c.x, c.z]
      if (c.wall === 'free') {
        // Near the horizon the floor point shoots off to infinity
        if (!caster.ray.intersectPlane(floor, hit) || hit.distanceTo(camera.position) > 40) return
        // Small sideways drift is ignored, so moving along one axis keeps the row straight
        const sticky = (d: number, other: number) => (Math.abs(d) < 120 && Math.abs(other) > Math.abs(d) ? 0 : d)
        const [dx, dz] = [(hit.x - from.x) / MM, (hit.z - from.z) / MM]
        x += sticky(dx, dz)
        z += sticky(dz, dx)
      } else {
        // Point of the wall axis closest to the pointer ray
        const { origin: o, direction: r } = caster.ray
        const b = axis.dot(r), w = from.clone().sub(o)
        if (1 - b * b < 0.01) return // looking straight along the wall
        x += (b * r.dot(w) - axis.dot(w)) / (1 - b * b) / MM
      }
      const { cabinets: all, room: now, onMove: commit } = live.current
      const current = all.find((q) => q.id === id)
      if (!current) return
      const next = snapMove(all, current, now, x, z)
      if (next.x !== current.x || next.z !== current.z) commit(id, next.x, next.z)
    }
    const end = (ev: PointerEvent) => { if (ev.pointerId === pointerId) stop.current?.() }
    stop.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      if (controls) controls.enabled = true
      stop.current = null
      setDragging(false)
    }
    if (controls) controls.enabled = false
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  return { grab, dragging }
}

/** A wall with its doors and windows. Everything hides when the camera is behind it. */
function RoomSide({ wall, room, pose, selected, night, onPick, onHover }: {
  wall: RoomWall; room: Room; pose: Pose; selected: string | null; night: boolean
  onPick: (i: Item, e: ThreeEvent<MouseEvent>) => void; onHover: (id: string | null) => void
}) {
  const [facing, setFacing] = useState(true)
  useFrame(({ camera: { position: p } }) => {
    const inside = wall === 'back' ? p.z > (-room.d / 2) * MM : wall === 'front' ? p.z < (room.d / 2) * MM
      : wall === 'left' ? p.x > (-room.w / 2) * MM : p.x < (room.w / 2) * MM
    if (inside !== facing) setFacing(inside)
  })
  const openings = useMemo(() => room.openings.filter((o) => o.wall === wall), [room.openings, wall])
  const items = useMemo(() => openings.flatMap((o) => {
    const at = openingOrigin(o, room)
    const base = new THREE.Matrix4()
      .makeTranslation((at.x - room.w / 2) * MM, o.sill * MM, (at.z - room.d / 2) * MM)
      .multiply(new THREE.Matrix4().makeRotationY((at.rot * Math.PI) / 180))
      .scale(new THREE.Vector3(MM, MM, MM))
    return buildOpening(o).map((part): Item => ({ key: `${o.id}/${part.id}`, owner: o.id, part, base, step: 0 }))
  }).concat(room.services.filter((s) => s.wall === wall).map((s) => serviceItem(s, room))), [openings, room, wall])
  if (!facing) return null
  /** Places a rectangle of wall, measured like Opening.x, `back` mm behind the inner face. */
  const plane = (r: { x0: number; x1: number; z0: number; z1: number }, back = 0) => {
    const w = r.x1 - r.x0
    const at = openingOrigin({ wall, x: r.x0, w }, room)
    const a = (at.rot * Math.PI) / 180
    return {
      size: [w * MM, (r.z1 - r.z0) * MM] as [number, number],
      position: [
        (at.x - room.w / 2 + (w / 2) * Math.cos(a) - back * Math.sin(a)) * MM,
        ((r.z0 + r.z1) / 2) * MM,
        (at.z - room.d / 2 - (w / 2) * Math.sin(a) - back * Math.cos(a)) * MM,
      ] as V3,
      ry: a,
    }
  }
  const sel = openings.find((o) => o.id === selected)
  return (
    <>
      {wallPieces(wall, room).map((r) => {
        const p = plane(r)
        return (
          <mesh key={Object.values(r).join()} position={p.position} rotation-y={p.ry} receiveShadow>
            <planeGeometry args={p.size} />
            <primitive object={skinOf(find(WALLS, room.wallTexture))} attach="material" color={room.wallColor} />
          </mesh>
        )
      })}
      {openings.map((o) => {
        const len = wallLength(wall, room)
        const p = plane({ x0: Math.max(0, o.x), x1: Math.min(len, o.x + o.w), z0: o.sill, z1: o.sill + o.h }, WALL_T + 2)
        return <mesh key={o.id} position={p.position} rotation-y={p.ry} onClick={(e) => {
          // An open door leaves its gap to be clicked
          if (e.delta > (isTouch(e) ? 12 : 4)) return
          e.stopPropagation()
          const item = items.find((i) => i.owner === o.id)
          if (item) onPick(item, e)
        }}><planeGeometry args={p.size} /><Outside o={o} night={night} /></mesh>
      })}
      {items.length > 0 && <Primitives items={items} pose={pose} onPick={onPick} onHover={(i) => onHover(i?.owner ?? null)} />}
      {sel && <OpeningOutline o={sel} room={room} />}
    </>
  )
}

/** What shows through an opening: daylight behind glass, a dim passage behind a solid door. */
const Outside = ({ o, night }: { o: Opening; night: boolean }) => <meshBasicMaterial toneMapped={false} color={o.type === 'window' || o.glass ? (night ? '#141c2c' : '#dcebf4') : night ? '#2c2f30' : '#8f9694'} />

/** Small plate that marks a service point. */
function serviceItem(s: Service, room: Room): Item {
  const at = servicePlace(s, room), pipe = s.type === 'water' || s.type === 'drain' || s.type === 'vent' || s.type === 'gas', d = s.type === 'vent' ? 150 : pipe ? 40 : 82
  const base = new THREE.Matrix4().makeTranslation((at.x - room.w / 2) * MM, s.h * MM, (at.z - room.d / 2) * MM)
    .multiply(new THREE.Matrix4().makeRotationY((at.rot * Math.PI) / 180)).scale(new THREE.Vector3(MM, MM, MM))
  const flat = s.wall === 'floor'
  return {
    key: s.id, owner: s.id, base, step: 0,
    part: { id: s.id, name: SERVICES[s.type].name, step: 'finish', shape: pipe ? (flat ? 'cylY' : 'cylZ') : 'box', size: flat ? [d, 12, d] : [d, d, 12], pos: flat ? [0, 6, 0] : [0, 0, 6], explode: [0, 0, 0], color: pipe ? SERVICES[s.type].color : '#f7f6f2', surface: 'matte' },
  }
}

/** Ceiling lamps, and light strips under each stretch of wall cabinets. */
function NightLights({ cabinets, room }: { cabinets: Cabinet[]; room: Room }) {
  const lamps = useMemo(() => {
    const [nx, nz] = [Math.min(2, Math.ceil(room.w / 2600)), Math.min(2, Math.ceil(room.d / 2600))]
    return Array.from({ length: nx * nz }, (_, i) => [((((i % nx) + 0.5) / nx) * room.w - room.w / 2) * MM, (((Math.floor(i / nx) + 0.5) / nz) * room.d - room.d / 2) * MM])
  }, [room.w, room.d])
  const strips = useMemo(() => {
    const out: { x0: number; z0: number; x1: number; z1: number; y: number }[] = []
    for (const c of cabinets) {
      if (c.kind !== 'wall' || c.zones.some((z) => z.type === 'hood')) continue
      for (const f of floorRects(c, room)) {
        const near = out.find((o) => o.y === c.elevation && f.x0 <= o.x1 + 5 && f.x1 >= o.x0 - 5 && f.z0 <= o.z1 + 5 && f.z1 >= o.z0 - 5 && ((Math.abs(f.x0 - o.x0) < 5 && Math.abs(f.x1 - o.x1) < 5) || (Math.abs(f.z0 - o.z0) < 5 && Math.abs(f.z1 - o.z1) < 5)))
        if (near) Object.assign(near, { x0: Math.min(near.x0, f.x0), z0: Math.min(near.z0, f.z0), x1: Math.max(near.x1, f.x1), z1: Math.max(near.z1, f.z1) })
        else out.push({ ...f, y: c.elevation })
      }
    }
    return out.slice(0, 6) // each one costs time in every pixel
  }, [cabinets, room])
  return (
    <>
      {lamps.map(([x, z], i) => <Lamp key={`${lamps.length}-${i}`} x={x} y={(room.h - 40) * MM} z={z} power={26 / lamps.length} />)}
      {strips.map((s, i) => {
        const alongX = s.x1 - s.x0 >= s.z1 - s.z0, l = (alongX ? s.x1 - s.x0 : s.z1 - s.z0) * MM - 0.06
        return (
          <group key={i} position={[((s.x0 + s.x1) / 2 - room.w / 2) * MM, s.y * MM - 0.004, ((s.z0 + s.z1) / 2 - room.d / 2) * MM]} rotation-y={alongX ? 0 : Math.PI / 2}>
            <rectAreaLight args={['#ffd9a3', 22, l, 0.03]} rotation-x={-Math.PI / 2} />
            <mesh><boxGeometry args={[l, 0.006, 0.014]} /><meshBasicMaterial color="#ffe3b8" toneMapped={false} /></mesh>
          </group>
        )
      })}
    </>
  )
}

function Lamp({ x, y, z, power }: { x: number; y: number; z: number; power: number }) {
  const light = useRef<THREE.SpotLight>(null!)
  useLayoutEffect(() => { light.current.target.position.set(x, 0, z); light.current.target.updateMatrixWorld() }, [x, z])
  return (
    <>
      <spotLight ref={light} castShadow position={[x, y - 0.05, z]} color="#ffe2bd" intensity={power} angle={1.35} penumbra={1} decay={1.6} shadow-mapSize={[1024, 1024]} shadow-bias={-0.0004} shadow-normalBias={0.02} shadow-radius={6} />
      <mesh position={[x, y + 0.03, z]}><cylinderGeometry args={[0.09, 0.09, 0.02, 32]} /><meshBasicMaterial color="#fff1dc" toneMapped={false} /></mesh>
    </>
  )
}

function OpeningOutline({ o, room }: { o: Opening; room: Room }) {
  const at = openingOrigin(o, room)
  const [x, y, z] = [(o.w + 20) * MM, (o.h + 20) * MM, 60 * MM]
  const points = useMemo(() => boxEdges(x, y, z), [x, y, z])
  return (
    <group position={[(at.x - room.w / 2) * MM, o.sill * MM, (at.z - room.d / 2) * MM]} rotation-y={(at.rot * Math.PI) / 180}>
      <group position={[(o.w * MM) / 2, (o.h * MM) / 2, 0]}>
        <Line points={points} segments color="#2456c4" lineWidth={2.5} depthTest={false} transparent renderOrder={10} raycast={() => null} />
      </group>
    </group>
  )
}

function Outline({ c, room, color, width }: { c: Cabinet; room: Room; color: string; width: number }) {
  const e = extents(c), o = origin(c, room), p = 6
  const [x, y, z] = [(e.w + p) * MM, (e.h + p) * MM, (e.d + p) * MM]
  const points = useMemo(() => boxEdges(x, y, z), [x, y, z])
  return (
    <group position={[(o.x - room.w / 2) * MM, e.y0 * MM, (o.z - room.d / 2) * MM]} rotation-y={(o.rot * Math.PI) / 180}>
      <group position={[(e.w * MM) / 2, (e.h * MM) / 2, (e.d * MM) / 2]}>
        <Line points={points} segments color={color} lineWidth={width} depthTest={false} transparent renderOrder={10} raycast={() => null} />
      </group>
    </group>
  )
}

function boxEdges(x: number, y: number, z: number): V3[] {
  const out: V3[] = []
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    out.push([-x / 2, (a * y) / 2, (b * z) / 2], [x / 2, (a * y) / 2, (b * z) / 2])
    out.push([(a * x) / 2, -y / 2, (b * z) / 2], [(a * x) / 2, y / 2, (b * z) / 2])
    out.push([(a * x) / 2, (b * y) / 2, -z / 2], [(a * x) / 2, (b * y) / 2, z / 2])
  }
  return out
}

// ───────────────────────────── exploded view of one cabinet

export function CabinetScene({ cabinet: c, explode, open, hideFronts, numbers, step, highlight, instant, onPick }: {
  cabinet: Cabinet; explode: number; open: boolean; hideFronts: boolean; numbers: boolean
  step: number | null; highlight: ReadonlySet<string> | null; instant?: boolean; onPick: (partId: string | null) => void
}) {
  const e = extents(c)
  const fov = useFov(PARTS_FOV)
  const all = useMemo(() => buildParts(c), [c])
  const parts = useMemo(() => (hideFronts ? all.filter((p) => !p.front) : all), [all, hideFronts])
  const base = useMemo(
    () => new THREE.Matrix4().makeTranslation((-e.w / 2) * MM, 0, (-e.d / 2) * MM).scale(new THREE.Vector3(MM, MM, MM)),
    [e.w, e.d],
  )
  const items = useMemo(() => {
    const order = assemblySteps(c, all).map((s) => s.key)
    return parts.map((part): Item => ({ key: part.id, owner: part.parent ?? part.id, part, base, step: order.indexOf(part.step) }))
  }, [c, all, parts, base])
  const pose = useMemo<Pose>(() => ({ open: open ? 1 : 0, explode, step, highlight, instant }), [open, explode, step, highlight, instant])
  const at = (p: Part): V3 => {
    const k = step == null ? explode : 0
    return [0, 1, 2].map((i) => (p.pos[i] + p.explode[i] * k - (i === 0 ? e.w / 2 : i === 2 ? e.d / 2 : 0)) * MM) as V3
  }

  const rows = useMemo(() => cutList(all, c.frontT), [all, c.frontT])
  const labels = useMemo(() => {
    const no = new Map(rows.flatMap((r) => r.ids.map((id) => [id, r.no] as const)))
    return parts.filter((p) => no.has(p.id)).map((p) => ({ p, no: no.get(p.id)! }))
  }, [rows, parts])
  const focus = highlight && !open && step == null ? parts.filter((p) => highlight.has(p.id) && p.cut).slice(0, 1) : []
  const resting = step == null && explode < 0.02 && !open && !focus.length

  return (
    <>
      <PerspectiveCamera makeDefault fov={fov} near={0.02} far={60} />
      <OrbitControls makeDefault minDistance={0.4} maxDistance={16} />
      <Frame cabinet={c} />
      <Primitives items={items} pose={pose} onPick={(i) => onPick(i.owner)} />
      <mesh rotation-x={-Math.PI / 2} position-y={-0.45} receiveShadow raycast={() => null}>
        <planeGeometry args={[30, 30]} />
        <shadowMaterial opacity={0.16} />
      </mesh>
      {numbers && step == null && explode > 0.15 && labels.map(({ p, no }) => (
        <Html key={p.id} userData={{ label: String(no) }} position={at(p)} center zIndexRange={[5, 0]}>
          <button className={`balloon${highlight?.has(p.id) ? ' on' : ''}`} onClick={() => onPick(p.id)} aria-label={`Pieza ${no}, ${p.name}`}>{no}</button>
        </Html>
      ))}
      {focus.map((p) => <PartDims key={p.id} size={p.size} at={at(p)} />)}
      {resting && <PartDims size={[e.w, e.h, e.d]} at={[0, (e.h / 2) * MM, 0]} />}
    </>
  )
}

const PARTS_FOV = 32

/** Frames the camera when another cabinet opens or its size changes a lot. */
function Frame({ cabinet: c }: { cabinet: Cabinet }) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void } | null
  const e = extents(c)
  const bucket = Math.round(Math.max(e.w, e.h) / 400)
  useLayoutEffect(() => {
    if (!controls) return
    const reach = Math.max(e.h * 1.15 + 850, (e.w * 1.8 + 900) / REF_ASPECT) * MM
    const dist = reach / (2 * Math.tan((PARTS_FOV * Math.PI) / 360)) + 1
    controls.target.set(0, (e.h / 2) * MM, 0.15)
    camera.position.set(dist * 0.6, (e.h / 2) * MM + dist * 0.32, dist * 0.74)
    controls.update()
  }, [c.id, bucket, controls, camera])
  return null
}

function PartDims({ size, at }: { size: V3; at: V3 }) {
  const [x, y, z] = size.map((s) => (s * MM) / 2)
  const o = 0.07
  const lines: { a: V3; b: V3; v: number }[] = [
    { a: [-x, -y - o, z + o], b: [x, -y - o, z + o], v: size[0] },
    { a: [x + o, -y, z + o], b: [x + o, y, z + o], v: size[1] },
    { a: [x + o, -y - o, -z], b: [x + o, -y - o, z], v: size[2] },
  ]
  return (
    <group position={at}>
      {lines.map(({ a, b, v }, i) => (
        <group key={i}>
          <Line points={[a, b]} color="#2456c4" lineWidth={1.6} depthTest={false} raycast={() => null} />
          <Html userData={{ label: String(Math.round(v * 10) / 10), dim: true }} position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]} center zIndexRange={[8, 6]}>
            <span className="dim3d">{Math.round(v * 10) / 10}</span>
          </Html>
        </group>
      ))}
    </group>
  )
}
