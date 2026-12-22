// Draws any number of parts with one InstancedMesh per (shape, surface) pair, so
// draw calls stay constant however many cabinets there are. Matrices are only
// rewritten while something moves; the canvas renders on demand.
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Part, Shape, Surface } from './model.ts'

export interface Item { key: string; owner: string; part: Part; base: THREE.Matrix4; step: number }
export interface Pose { open: number; explode: number; step: number | null; highlight: ReadonlySet<string> | null; instant?: boolean }

const R = 0.01
const cyl = (axis: Shape) => {
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 28)
  if (axis === 'cylX') g.rotateZ(Math.PI / 2)
  if (axis === 'cylZ') g.rotateX(Math.PI / 2)
  return g
}
const GEOMETRY: Record<Shape, THREE.BufferGeometry> = {
  box: new RoundedBoxGeometry(1, 1, 1, 1, R), cylX: cyl('cylX'), cylY: cyl('cylY'), cylZ: cyl('cylZ'),
}

// ── procedural, tileable greyscale textures, tinted by the instance colour
function noise(px: number, py: number, seed: number) {
  const g = Float32Array.from({ length: px * py }, (_, i) => {
    const s = Math.sin((i + 1) * 127.1 + seed * 311.7) * 43758.5453
    return s - Math.floor(s)
  })
  const f = (t: number) => t * t * (3 - 2 * t)
  return (u: number, v: number) => {
    const x = (((u % 1) + 1) % 1) * px, y = (((v % 1) + 1) % 1) * py
    const xi = Math.floor(x), yi = Math.floor(y), fx = f(x - xi), fy = f(y - yi)
    const at = (a: number, b: number) => g[(b % py) * px + (a % px)]
    return (at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx) * (1 - fy) + (at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx) * fy
  }
}
function texture(shade: (u: number, v: number) => number) {
  const S = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = S
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(S, S)
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const v = Math.max(0, Math.min(1, shade(x / S, y / S))) * 255
      img.data.set([v, v, v, 255], (y * S + x) * 4)
    }
  ctx.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(canvas)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}
const wood = (() => {
  const warp = noise(3, 2, 1), fine = noise(180, 5, 2), mid = noise(40, 3, 3), broad = noise(7, 2, 4)
  return texture((u, v) => {
    const ring = Math.sin((u * 9 + warp(u, v) * 2.6) * Math.PI * 2) * 0.5 + 0.5
    return 0.8 + 0.09 * broad(u, v) + 0.07 * ring + 0.07 * mid(u, v) - 0.12 * Math.pow(fine(u, v), 3)
  })
})()
const stone = (() => {
  const a = noise(4, 4, 7), b = noise(11, 11, 8), c = noise(60, 60, 9), mask = noise(3, 3, 12)
  return texture((u, v) => {
    // Few, thin, diagonal veins that fade in and out
    const vein = 1 - Math.abs(Math.sin((u * 2 + v + a(u, v) * 0.55 + b(u, v) * 0.16) * Math.PI))
    return 0.98 - 0.2 * Math.pow(vein, 26) * mask(u, v) - 0.06 * Math.pow(vein, 4) * mask(v, u) - 0.03 * c(u, v)
  })
})()
export const concrete = (() => {
  const a = noise(4, 4, 21), b = noise(14, 14, 22), c = noise(120, 120, 23)
  return texture((u, v) => 0.86 + 0.07 * a(u, v) + 0.04 * b(u, v) + 0.03 * c(u, v))
})()

/** Real-size bevel and world-scale texture mapping for scaled unit boxes. */
function patch(m: THREE.MeshStandardMaterial, tile: [number, number]) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRest;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vec3 iS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #ifdef USE_MAP
          vec3 wp = position * iS + aRest.xyz;
          vec3 an = abs(normal);
          vMapUv = an.z > .6 ? wp.xy : an.x > .6 ? wp.zy : (iS.x >= iS.z ? wp.zx : wp.xz);
          vMapUv /= vec2(${tile[0].toFixed(3)}, ${tile[1].toFixed(3)});
        #endif`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal * iS;')
      .replace('#include <begin_vertex>', `vec3 corner = sign(position) * .5;
        vec3 transformed = corner + (position - corner) * (aRest.w / ${R.toFixed(3)}) / iS;`)
  }
  m.customProgramCacheKey = () => `box${tile}`
  return m
}

const PARAMS: Record<Surface, THREE.MeshStandardMaterialParameters> = {
  matte: { roughness: 0.62 },
  gloss: { roughness: 0.12 },
  wood: { roughness: 0.58, map: wood },
  stone: { roughness: 0.28, map: stone },
  metal: { roughness: 0.32, metalness: 0.95 },
  glass: { roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false },
}
const materials = new Map<string, THREE.Material>()
function material(shape: Shape, surface: Surface) {
  const key = `${shape === 'box' ? 'box' : 'cyl'}|${surface}`
  let m = materials.get(key)
  if (!m) {
    const std = new THREE.MeshStandardMaterial(PARAMS[surface])
    m = shape === 'box' ? patch(std, surface === 'stone' ? [1.6, 1.6] : [0.7, 1.9]) : std
    materials.set(key, m)
  }
  return m
}

const colors = new Map<string, THREE.Color>()
const colorOf = (hex: string) => {
  let c = colors.get(hex)
  if (!c) colors.set(hex, (c = new THREE.Color(hex)))
  return c
}
const ACCENT = new THREE.Color('#2f66e0')
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)')

const M = new THREE.Matrix4(), Q = new THREE.Matrix4(), tint = new THREE.Color()

/** Part-local matrix for a given explosion (e) and opening (o), both 0..1. */
function partMatrix(p: Part, e: number, o: number, out: THREE.Matrix4) {
  out.makeTranslation(p.explode[0] * e, p.explode[1] * e, p.explode[2] * e)
  if (p.motion && o > 0) {
    if (p.motion.type === 'slide') out.multiply(Q.makeTranslation(0, 0, p.motion.dist * o))
    else {
      const { pivot, axis, angle } = p.motion
      const a = THREE.MathUtils.degToRad(angle * o)
      out.multiply(Q.makeTranslation(...pivot))
      out.multiply(axis === 'x' ? Q.makeRotationX(a) : Q.makeRotationY(a))
      out.multiply(Q.makeTranslation(-pivot[0], -pivot[1], -pivot[2]))
    }
  }
  return out.multiply(Q.makeTranslation(...p.pos)).multiply(Q.makeScale(...p.size))
}

/** Fingers wobble more than a mouse and never hover. */
const isTouch = (e: ThreeEvent<MouseEvent>) => (e.nativeEvent as PointerEvent).pointerType === 'touch'

interface BatchProps {
  shape: Shape; surface: Surface; items: Item[]; pose: Pose
  onPick?: (i: Item, e: ThreeEvent<MouseEvent>) => void; onOpen?: (i: Item) => void; onHover?: (i: Item | null) => void
  onGrab?: (i: Item, e: ThreeEvent<PointerEvent>) => void
}

function Batch({ shape, surface, items, pose, onPick, onOpen, onHover, onGrab }: BatchProps) {
  const mesh = useRef<THREE.InstancedMesh>(null!)
  const invalidate = useThree((s) => s.invalidate)
  const capacity = Math.ceil(items.length / 64) * 64
  const geometry = useMemo(() => {
    const g = GEOMETRY[shape].clone()
    g.setAttribute('aRest', new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4))
    return g
  }, [shape, capacity])
  useEffect(() => () => geometry.dispose(), [geometry])

  const state = useRef(new Map<string, { e: number; o: number }>())
  const shown = useRef<Item[]>([])
  const dirty = useRef(true)
  useLayoutEffect(() => { dirty.current = true; invalidate() }, [items, pose, geometry, invalidate])

  useFrame((_, dt) => {
    if (!dirty.current) return
    const k = reduceMotion.matches || pose.instant ? 1 : 1 - Math.exp(-Math.min(dt, 1 / 30) * 9)
    const rest = geometry.getAttribute('aRest') as THREE.InstancedBufferAttribute
    const list: Item[] = []
    let moving = false
    for (const it of items) {
      if (pose.step != null && it.step > pose.step) { state.current.delete(it.key); continue }
      const te = pose.step == null ? pose.explode : 0
      const to = it.part.motion ? pose.open : 0
      let s = state.current.get(it.key)
      // Parts of the current assembly step fly in from their exploded position
      if (!s) state.current.set(it.key, (s = { e: pose.step === it.step ? 1 : te, o: to }))
      s.e += (te - s.e) * k
      s.o += (to - s.o) * k
      if (Math.abs(te - s.e) > 5e-4 || Math.abs(to - s.o) > 5e-4) moving = true
      else { s.e = te; s.o = to }
      const i = list.push(it) - 1
      const p = it.part
      partMatrix(p, s.e, s.o, M).premultiply(it.base)
      mesh.current.setMatrixAt(i, M)
      tint.copy(colorOf(p.color))
      if (pose.highlight?.has(p.parent ?? p.id)) tint.lerp(ACCENT, 0.8)
      mesh.current.setColorAt(i, tint)
      const bevel = Math.min(0.0012, Math.min(...p.size) * 0.0003)
      rest.setXYZW(i, (p.pos[0] + it.base.elements[12] * 1000) / 1000, p.pos[1] / 1000, (p.pos[2] + it.base.elements[14] * 1000) / 1000, bevel)
    }
    shown.current = list
    mesh.current.count = list.length
    mesh.current.instanceMatrix.needsUpdate = true
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true
    rest.needsUpdate = true
    mesh.current.boundingSphere = null // recomputed lazily by the raycaster
    dirty.current = moving
    if (moving) invalidate()
  })

  const at = (e: ThreeEvent<MouseEvent>) => (e.instanceId == null ? undefined : shown.current[e.instanceId])
  return (
    <instancedMesh
      key={capacity} ref={mesh} args={[geometry, material(shape, surface), capacity]}
      castShadow={surface !== 'glass'} receiveShadow frustumCulled={false}
      onClick={onPick && ((e) => { if (e.delta > (isTouch(e) ? 12 : 4)) return; e.stopPropagation(); const i = at(e); if (i) onPick(i, e) })}
      onPointerDown={onGrab && ((e) => { const i = at(e); if (i) onGrab(i, e) })}
      onDoubleClick={onOpen && ((e) => { e.stopPropagation(); const i = at(e); if (i) onOpen(i) })}
      onPointerMove={onHover && ((e) => { if (isTouch(e)) return; e.stopPropagation(); onHover(at(e) ?? null) })}
      onPointerOut={onHover && (() => onHover(null))}
    />
  )
}

export function Primitives({ items, ...rest }: Omit<BatchProps, 'shape' | 'surface'>) {
  const batches = useMemo(() => [...Map.groupBy(items, (i) => `${i.part.shape}|${i.part.surface}`)], [items])
  return batches.map(([key, list]) => {
    const [shape, surface] = key.split('|') as [Shape, Surface]
    return <Batch key={key} shape={shape} surface={surface} items={list} {...rest} />
  })
}
