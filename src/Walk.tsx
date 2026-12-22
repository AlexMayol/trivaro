// First-person visit: keyboard to walk, mouse to look, with walls and cabinets in the way.
import { PerspectiveCamera } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { entrance, EYE, walk, type Cabinet, type Room } from './model.ts'
import { isTouch } from './primitives.tsx'

const MM = 0.001
/** What is beyond the room. */
export const DAY = '#d3dad9', NIGHT = '#1b2126'
const SPEED = 1500, RUN = 3000 // mm per second
const KEYS: Record<string, [right: number, ahead: number]> = {
  KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
}

export function Walker({ cabinets, room, night }: { cabinets: Cabinet[]; room: Room; night: boolean }) {
  const { gl, invalidate, setEvents } = useThree()
  const get = useThree((s) => s.get)
  const camera = useRef<THREE.PerspectiveCamera>(null!)
  const at = useRef(useMemo(() => entrance(cabinets, room), [])) // eslint-disable-line react-hooks/exhaustive-deps
  const look = useRef({ yaw: 0, pitch: -0.12 })
  const held = useRef(new Set<string>())
  const speed = useRef({ x: 0, z: 0 })
  const goal = useRef<{ x: number; z: number } | null>(null)

  useEffect(() => {
    const el = gl.domElement
    const locked = () => document.pointerLockElement === el
    const turn = (yaw: number, pitch: number) => {
      look.current.yaw += yaw
      look.current.pitch = Math.min(1.45, Math.max(-1.45, look.current.pitch + pitch))
      invalidate()
    }
    const down = (e: KeyboardEvent) => {
      const busy = (e.target as HTMLElement).closest?.('input:not([type=checkbox]), textarea, select, dialog, .report, summary')
      const id = e.key === 'Shift' ? 'Shift' : e.code
      if (busy || e.metaKey || e.ctrlKey || e.altKey || !(id in KEYS || id === 'Shift')) return
      if (id in KEYS) { e.preventDefault(); goal.current = null }
      held.current.add(id)
      invalidate()
    }
    const up = (e: KeyboardEvent) => { held.current.delete(e.key === 'Shift' ? 'Shift' : e.code) }
    const release = () => held.current.clear()
    // Without capture (touch, or refused by the browser) dragging pulls the view along
    let drag: { id: number; x: number; y: number; far: boolean } | null = null
    const press = (e: PointerEvent) => { if (!locked()) drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: false } }
    const move = (e: PointerEvent) => {
      if (locked()) return turn(-e.movementX * 0.0022, -e.movementY * 0.0022)
      if (drag?.id !== e.pointerId) return
      const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y]
      if (!drag.far && Math.hypot(dx, dy) < 5) return
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, far: true }
      turn(dx * 0.004, dy * 0.004)
    }
    let dragged = false
    const drop = () => { dragged = !!drag?.far; drag = null }
    const click = (e: MouseEvent) => {
      if (locked() || dragged || (e as PointerEvent).pointerType === 'touch') return
      // Browsers refuse for a moment after Esc; dragging still works meanwhile
      Promise.resolve(el.requestPointerLock()).catch(() => {})
    }
    const { touchAction } = el.style
    el.style.touchAction = 'none' // or the browser takes over the finger to scroll
    addEventListener('keydown', down)
    addEventListener('keyup', up)
    addEventListener('blur', release)
    document.addEventListener('pointerlockchange', release)
    el.addEventListener('pointerdown', press)
    addEventListener('pointermove', move)
    addEventListener('pointerup', drop)
    addEventListener('pointercancel', drop)
    el.addEventListener('click', click)

    // A captured pointer has no position: what counts is the centre of the view
    const { compute } = get().events
    setEvents({ compute: (e, state, previous) => {
      if (!locked()) return compute?.(e, state, previous)
      state.pointer.set(0, 0)
      state.raycaster.setFromCamera(state.pointer, state.camera)
    } })
    return () => {
      removeEventListener('keydown', down)
      removeEventListener('keyup', up)
      removeEventListener('blur', release)
      document.removeEventListener('pointerlockchange', release)
      el.removeEventListener('pointerdown', press)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', drop)
      removeEventListener('pointercancel', drop)
      el.removeEventListener('click', click)
      el.style.touchAction = touchAction
      setEvents({ compute })
      if (locked()) document.exitPointerLock()
    }
  }, [gl, get, invalidate, setEvents])

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05) // the first frame after a rest reports the whole rest
    const { yaw, pitch } = look.current
    let [x, z] = [0, 0]
    for (const k of held.current) if (k in KEYS) {
      const [right, ahead] = KEYS[k]
      x += right * Math.cos(yaw) - ahead * Math.sin(yaw)
      z += -right * Math.sin(yaw) - ahead * Math.cos(yaw)
    }
    if (goal.current) [x, z] = [goal.current.x - at.current.x, goal.current.z - at.current.z]
    const len = Math.hypot(x, z)
    if (goal.current && len < 60) goal.current = null
    const pace = len < 0.01 || (goal.current === null && !held.current.size) ? 0 : held.current.has('Shift') ? RUN : SPEED
    const v = speed.current, k = 1 - Math.exp(-dt * 12)
    v.x += ((len && (x / len) * pace) - v.x) * k
    v.z += ((len && (z / len) * pace) - v.z) * k
    const next = walk(cabinets, room, at.current, v.x * dt, v.z * dt)
    if (goal.current && Math.hypot(next.x - at.current.x, next.z - at.current.z) < 0.5 && Math.hypot(v.x, v.z) > SPEED / 2) goal.current = null // blocked
    at.current = next
    camera.current.position.set((next.x - room.w / 2) * MM, EYE * MM, (next.z - room.d / 2) * MM)
    camera.current.rotation.set(pitch, yaw, 0, 'YXZ')
    if (pace || Math.hypot(v.x, v.z) > 5) invalidate()
  }, -1)

  const [w, d] = [room.w * MM, room.d * MM]
  return (
    <>
      <PerspectiveCamera ref={camera} makeDefault fov={64} near={0.03} far={60} />
      <mesh rotation-x={Math.PI / 2} position-y={room.h * MM}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color="#f4f3ef" roughness={0.95} emissive="#f4f3ef" emissiveIntensity={night ? 0.1 : 0.28} />
      </mesh>
      <ambientLight intensity={night ? 0.12 : 0.45} />
      {/* Ground beyond doors and an open entrance, fading into the backdrop */}
      <fog attach="fog" key={String(night)} args={[night ? NIGHT : DAY, Math.max(w, d) + 1, Math.max(w, d) + 11]} />
      <mesh rotation-x={-Math.PI / 2} position-y={-0.01}>
        <circleGeometry args={[40, 48]} />
        <meshStandardMaterial color={room.floorColor} roughness={0.9} />
      </mesh>
      {/* Touch: tap the floor to walk there */}
      <mesh visible={false} rotation-x={-Math.PI / 2} onClick={(e) => {
        if (!isTouch(e) || e.delta > 12) return
        goal.current = { x: e.point.x / MM + room.w / 2, z: e.point.z / MM + room.d / 2 }
        invalidate()
      }}>
        <planeGeometry args={[w, d]} />
      </mesh>
    </>
  )
}
