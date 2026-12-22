// Off-screen photo studio: mounts one scene after another in a hidden canvas and
// hands back a JPEG of each, plus where its labels fall so they can be printed as text.
import { Canvas, flushSync, useThree } from '@react-three/fiber'
import { memo, useEffect, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import type { V3 } from './model.ts'
import { Lights } from './scenes.tsx'

export interface Shot {
  key: string
  node: ReactNode
  light: { size: number; fill: number }
  size: [w: number, h: number]
  dpr: number
  /** Either a fixed eye, or a direction from which every point fits in frame. */
  view: { eye: V3; target: V3; fov: number } | { from: V3; fit: V3[] }
}
export interface Photo { url: string; w: number; h: number; labels: { text: string; dim: boolean; x: number; y: number }[] }

const FIT_FOV = 26
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function aim(camera: THREE.PerspectiveCamera, view: Shot['view']) {
  if ('eye' in view) {
    camera.position.set(...view.eye)
    camera.fov = view.fov
    camera.lookAt(...view.target)
  } else {
    const box = new THREE.Box3().setFromPoints(view.fit.map((p) => new THREE.Vector3(...p)))
    const target = box.getCenter(new THREE.Vector3())
    camera.fov = FIT_FOV
    camera.position.copy(target).add(new THREE.Vector3(...view.from).normalize())
    camera.lookAt(target)
    camera.updateMatrixWorld()
    const [right, up, back] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
    camera.matrixWorld.extractBasis(right, up, back)
    const tan = Math.tan((FIT_FOV * Math.PI) / 360)
    // Slide the view sideways a few times: perspective makes the centre of the box differ from the centre of the image
    let dist = 1
    for (let i = 0; i < 4; i++) {
      const rel = view.fit.map((p) => new THREE.Vector3(...p).sub(target))
      dist = Math.max(...rel.map((v) => v.dot(back) + Math.max(Math.abs(v.dot(right)) / (tan * camera.aspect), Math.abs(v.dot(up)) / tan)))
      const x = rel.map((v) => v.dot(right) / (dist - v.dot(back))), y = rel.map((v) => v.dot(up) / (dist - v.dot(back)))
      target.addScaledVector(right, ((Math.min(...x) + Math.max(...x)) / 2) * dist).addScaledVector(up, ((Math.min(...y) + Math.max(...y)) / 2) * dist)
    }
    camera.position.copy(target).addScaledVector(back, dist * 1.09)
  }
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

function Photographer({ shots, onPhoto, onDone }: StudioProps) {
  const get = useThree((s) => s.get)
  const [i, setI] = useState(0)
  const shot = shots[i]
  useEffect(() => {
    let live = true
    const shoot = async () => {
      // Controls and cameras register themselves in effects, one commit after mounting
      const { size: [w, h], dpr } = shot
      get().setDpr(dpr)
      get().setSize(w, h)
      const last = shots[i - 1]
      await sleep(last?.light === shot.light && last.size === shot.size ? 0 : 80)
      if (!live) return
      const frame = () => {
        const s = get()
        const controls = s.controls as unknown as { enabled: boolean } | null
        if (controls) controls.enabled = false
        aim(s.camera as THREE.PerspectiveCamera, shot.view)
        s.advance(performance.now() / 1000)
      }
      // Walls behind the camera hide themselves on the first frame; apply that before the second
      flushSync(frame)
      await sleep(0)
      if (!live) return
      frame()
      const { gl, scene, camera } = get()
      const labels: Photo['labels'] = []
      scene.traverse((o) => {
        if (!o.userData.label) return
        const p = o.getWorldPosition(new THREE.Vector3()).project(camera)
        labels.push({ text: o.userData.label, dim: !!o.userData.dim, x: (p.x + 1) / 2, y: (1 - p.y) / 2 })
      })
      // Same task as the render, before the browser clears the drawing buffer
      const blob = await new Promise<Blob | null>((r) => gl.domElement.toBlob(r, 'image/jpeg', 0.9))
      if (!live) return
      if (!blob) throw new Error('El navegador no ha podido crear la imagen')
      onPhoto(shot.key, { url: URL.createObjectURL(blob), w, h, labels })
      if (i + 1 < shots.length) setI(i + 1)
      else onDone()
    }
    shoot().catch((e) => { if (live) onDone(e) })
    return () => { live = false }
  }, [i, shot, shots, get, onPhoto, onDone])
  return <><color attach="background" args={['#ffffff']} /><Lights {...shot.light} />{shot.node}</>
}

interface StudioProps { shots: Shot[]; onPhoto: (key: string, p: Photo) => void; onDone: (error?: unknown) => void }

// Memoised: a re-render of the canvas would reset the size set for the current shot
export const Studio = memo((props: StudioProps) => (
  <div className="studio" aria-hidden inert>
    <Canvas shadows="percentage" frameloop="never"><Photographer {...props} /></Canvas>
  </div>
))
