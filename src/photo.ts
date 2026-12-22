// Realistic stills. The scene is rendered many times with the lights in slightly different
// places and the results are averaged: shadows turn soft and corners darken as in a real room.
import * as THREE from 'three'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

type Progress = (done: number, total: number) => void
const pause = () => new Promise((r) => setTimeout(r, 0))
/** Evenly spread numbers in 0..1 (Halton), so few samples already look smooth. */
const spread = (i: number, base: number) => { let f = 1, r = 0; for (let n = i + 1; n > 0; n = Math.floor(n / base)) { f /= base; r += f * (n % base) } return r }

/** Sets the scene up for sampling and returns how to move the lights for sample i, and how to leave all as it was. */
function studio(scene: THREE.Scene, backdrop: string) {
  const undo: (() => void)[] = []
  const movers: ((i: number) => void)[] = []
  const env = scene.environmentIntensity, background = scene.background
  scene.background = new THREE.Color(backdrop)
  undo.push(() => { scene.environmentIntensity = env; scene.background = background })
  let sun: THREE.DirectionalLight | null = null
  scene.traverse((o) => {
    const line = o as THREE.Object3D & { isLineSegments2?: boolean; isLine2?: boolean }
    if ((line.isLineSegments2 || line.isLine2) && o.visible) { o.visible = false; undo.push(() => { o.visible = true }) } // selection outlines
    const l = o as THREE.Light
    if (!l.isLight || !l.castShadow || !l.visible) return
    const from = l.position.clone(), far = (l as THREE.DirectionalLight).isDirectionalLight
    if (far) sun = l as THREE.DirectionalLight
    const r = far ? from.length() * 0.1 : 0.16
    movers.push((i) => { const a = spread(i, 2) * Math.PI * 2, d = Math.sqrt(spread(i, 3)) * r; l.position.set(from.x + Math.cos(a) * d, from.y, from.z + Math.sin(a) * d) })
    undo.push(() => l.position.copy(from))
  })
  if (sun && (sun as THREE.DirectionalLight).intensity > 1) {
    // Daylight from the whole sky takes over most of the flat fill light
    const main = sun as THREE.DirectionalLight, reach = main.position.length()
    const sky = new THREE.DirectionalLight('#eaf1ff', 1.5)
    sky.castShadow = true
    sky.shadow.mapSize.set(1024, 1024)
    sky.shadow.camera.copy(main.shadow.camera)
    sky.shadow.bias = main.shadow.bias
    sky.shadow.normalBias = main.shadow.normalBias
    scene.add(sky)
    scene.environmentIntensity = env * 0.55
    movers.push((i) => {
      const y = 0.12 + 0.88 * spread(i, 5), a = spread(i, 7) * Math.PI * 2, r = Math.sqrt(1 - y * y)
      sky.position.set(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(reach)
    })
    undo.push(() => { scene.remove(sky); sky.dispose() })
  }
  return { move: (i: number) => movers.forEach((m) => m(i)), restore: () => undo.forEach((u) => u()) }
}

const target = (gl: THREE.WebGLRenderer, w: number, h: number, depth: boolean) =>
  new THREE.WebGLRenderTarget(w, h, { type: gl.extensions.has('EXT_float_blend') && gl.extensions.has('EXT_color_buffer_float') && !depth ? THREE.FloatType : THREE.HalfFloatType, depthBuffer: depth })

/** Tone maps like the screen does and reads the picture back. */
async function develop(gl: THREE.WebGLRenderer, sum: THREE.WebGLRenderTarget): Promise<Blob> {
  const { width: w, height: h } = sum
  const out = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }), pass = new OutputPass()
  pass.renderToScreen = false
  pass.render(gl, out, sum, 0, false)
  const px = new Uint8Array(w * h * 4)
  gl.readRenderTargetPixels(out, 0, 0, w, h, px)
  gl.setRenderTarget(null)
  out.dispose(); pass.dispose()
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const img = new ImageData(w, h)
  for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4)
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255
  canvas.getContext('2d')!.putImageData(img, 0, 0)
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('No se ha podido crear la imagen'))), 'image/jpeg', 0.92))
}

/** Runs the samples, handing the renderer back to the page every few so it does not freeze. */
async function average(gl: THREE.WebGLRenderer, scene: THREE.Scene, backdrop: string, samples: number, sum: THREE.WebGLRenderTarget, shoot: (i: number) => void, quad: FullScreenQuad, onProgress: Progress) {
  const set = studio(scene, backdrop), auto = gl.autoClear
  try {
    gl.setRenderTarget(sum); gl.setClearColor(0x000000, 0); gl.clear()
    for (let i = 0; i < samples; i++) {
      set.move(i)
      gl.autoClear = true
      shoot(i)
      gl.autoClear = false
      gl.setRenderTarget(sum)
      quad.render(gl)
      gl.setRenderTarget(null)
      gl.autoClear = auto
      if (i % 4 === 3) { onProgress(i + 1, samples); await pause() }
    }
    return await develop(gl, sum)
  } finally {
    set.restore()
    gl.autoClear = auto
    gl.setRenderTarget(null)
    sum.dispose()
    ;(quad.material as THREE.Material).dispose()
    quad.dispose()
  }
}

const adding = (uniforms: Record<string, THREE.IUniform>, fragment: string) => new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms, vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: fragment,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true,
}))

/** The current view, `width` pixels wide. */
export function takePhoto(gl: THREE.WebGLRenderer, scene: THREE.Scene, view: THREE.PerspectiveCamera, width: number, backdrop: string, onProgress: Progress) {
  const w = Math.min(width, gl.capabilities.maxTextureSize), h = Math.round(w / view.aspect), samples = 72
  const camera = view.clone()
  view.updateMatrixWorld()
  camera.matrixWorld.copy(view.matrixWorld)
  const shot = target(gl, w, h, true), sum = target(gl, w, h, false)
  const quad = adding({ map: { value: shot.texture }, k: { value: 1 / samples } }, 'uniform sampler2D map; uniform float k; varying vec2 vUv; void main() { gl_FragColor = vec4(min(texture2D(map, vUv).rgb, vec3(12.)) * k, k); }')
  return average(gl, scene, backdrop, samples, sum, (i) => {
    camera.setViewOffset(w, h, spread(i, 2) - 0.5, spread(i, 3) - 0.5, w, h) // a different part of each pixel every time
    gl.setRenderTarget(shot)
    gl.render(scene, camera)
  }, quad, onProgress).finally(() => shot.dispose())
}

/** Everything around the viewer, as the equirectangular picture that 360° viewers expect. */
export async function takePanorama(gl: THREE.WebGLRenderer, scene: THREE.Scene, view: THREE.PerspectiveCamera, width: number, backdrop: string, onProgress: Progress) {
  const w = Math.min(width, gl.capabilities.maxTextureSize), h = w / 2, samples = 32
  const cube = new THREE.WebGLCubeRenderTarget(w / 4, { type: THREE.HalfFloatType }), eye = new THREE.CubeCamera(0.03, 60, cube)
  view.updateMatrixWorld()
  eye.position.setFromMatrixPosition(view.matrixWorld)
  const ahead = view.getWorldDirection(new THREE.Vector3())
  const quad = adding({ map: { value: cube.texture }, k: { value: 1 / samples }, yaw: { value: Math.atan2(ahead.x, -ahead.z) } }, `uniform samplerCube map; uniform float k, yaw; varying vec2 vUv;
    void main() { float a = (vUv.x - .5) * 6.2831853 + yaw, b = (vUv.y - .5) * 3.1415927; gl_FragColor = vec4(min(textureCube(map, vec3(sin(a) * cos(b), sin(b), -cos(a) * cos(b))).rgb, vec3(12.)) * k, k); }`)
  const sum = target(gl, w, h, false), shadows = gl.shadowMap.autoUpdate
  try {
    const blob = await average(gl, scene, backdrop, samples, sum, () => {
      gl.shadowMap.autoUpdate = false // one set of shadows serves the six faces
      gl.shadowMap.needsUpdate = true
      eye.update(gl, scene)
      gl.shadowMap.autoUpdate = shadows
    }, quad, onProgress)
    return tagPanorama(blob, w, h)
  } finally { gl.shadowMap.autoUpdate = shadows; cube.dispose() }
}

/** Adds the metadata by which photo apps recognise a 360° picture. */
async function tagPanorama(jpeg: Blob, w: number, h: number) {
  const bytes = new Uint8Array(await jpeg.arrayBuffer())
  const xmp = new TextEncoder().encode(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" GPano:ProjectionType="equirectangular" GPano:UsePanoramaViewer="True" GPano:FullPanoWidthPixels="${w}" GPano:FullPanoHeightPixels="${h}" GPano:CroppedAreaImageWidthPixels="${w}" GPano:CroppedAreaImageHeightPixels="${h}" GPano:CroppedAreaLeftPixels="0" GPano:CroppedAreaTopPixels="0"/></rdf:RDF></x:xmpmeta>`)
  const size = xmp.length + 2
  return new Blob([bytes.subarray(0, 2), new Uint8Array([0xff, 0xe1, size >> 8, size & 255]), xmp, bytes.subarray(2)], { type: 'image/jpeg' })
}
