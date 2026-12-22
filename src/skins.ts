// Turns the painters of textures.ts into GPU textures, materials and thumbnails.
import * as THREE from 'three'
import { paint, type Material } from './textures.ts'

const SIZE = 1024
const maps = new Map<Material, THREE.DataTexture>()
export function textureOf(m: Material) {
  let t = maps.get(m)
  if (!t) {
    t = new THREE.DataTexture(paint(m, SIZE, SIZE), SIZE, SIZE)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.magFilter = THREE.LinearFilter
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = 8
    t.needsUpdate = true
    maps.set(m, t)
  }
  return t
}

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0]
const vec = (hex: string) => { const c = new THREE.Color(hex); return `vec3(${[c.r, c.g, c.b].map((v) => v.toFixed(4)).join()})` }
/** Mixes base colour, accent and joint in the shader, as the texture says. */
export function blend(s: Shader, m: Material) {
  s.fragmentShader = s.fragmentShader
    .replace('#include <map_fragment>', '')
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec4 skin = texture2D(map, vMapUv);
      diffuseColor.rgb = mix(mix(diffuseColor.rgb, ${vec(m.accent ?? m.color)}, skin.r), ${vec(m.joint ?? m.color)}, skin.b) * pow(skin.g, 2.2);`)
}

const skins = new Map<Material, THREE.MeshStandardMaterial>()
/** Material for walls and floors, laid out in metres of the room so that it runs on across openings. */
export function skinOf(m: Material) {
  let std = skins.get(m)
  if (!std) {
    std = new THREE.MeshStandardMaterial({ roughness: m.rough, map: textureOf(m) })
    std.onBeforeCompile = (s) => {
      blend(s, m)
      s.vertexShader = s.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        vec3 at = (modelMatrix * vec4(position, 1.)).xyz, face = abs(mat3(modelMatrix) * normal);
        vMapUv = (face.y > .6 ? vec2(at.x, -at.z) : face.x > .6 ? at.zy : at.xy) / vec2(${m.size.map((v) => v.toFixed(4)).join()});`)
    }
    std.customProgramCacheKey = () => `skin-${m.id}-${m.size}`
    skins.set(m, std)
  }
  return std
}

const THUMB = 96
const thumbs = new Map<Material, string>()
/** Small sample as a data URL, painted once. */
export function thumbOf(m: Material) {
  let url = thumbs.get(m)
  if (!url) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = THUMB
    const ctx = canvas.getContext('2d')!, img = ctx.createImageData(THUMB, THUMB)
    // About 70 cm of material, enough to recognise the pattern
    const data = paint(m, THUMB * 2, THUMB * 2, Math.min(1, 0.7 / m.size[0]))
    const [base, accent, joint] = [m.color, m.accent ?? m.color, m.joint ?? m.color].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))
    for (let y = 0; y < THUMB; y++) for (let x = 0; x < THUMB; x++) for (let k = 0; k < 4; k++) {
      let sum = 0
      for (const q of [0, 4, THUMB * 8, THUMB * 8 + 4]) {
        const i = (y * THUMB * 4 + x * 2) * 4 + q
        const a = data[i] / 255, j = data[i + 2] / 255
        sum += ((base[k] * (1 - a) + accent[k] * a) * (1 - j) + joint[k] * j) * (data[i + 1] / 255)
      }
      img.data[((THUMB - 1 - y) * THUMB + x) * 4 + k] = k === 3 ? 255 : sum / 4
    }
    ctx.putImageData(img, 0, 0)
    thumbs.set(m, (url = canvas.toDataURL('image/jpeg', 0.85)))
  }
  return url
}
