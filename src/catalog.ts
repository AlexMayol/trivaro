import type { Cabinet, Finish, Kind, Opening, Room, Worktop, Zone, ZoneType } from './model.ts'

export const KIND_LABEL: Record<Kind, string> = { base: 'Bajo', wall: 'Alto', tall: 'Columna' }
export const ZONE_LABEL: Record<ZoneType, string> = {
  door: 'Puerta', drawer: 'Cajón o gaveta', open: 'Hueco abierto', fixed: 'Frente fijo',
  oven: 'Horno', microwave: 'Microondas', fridge: 'Frigorífico integrado', dishwasher: 'Lavavajillas', hood: 'Campana',
  pullout: 'Extraíble con cestas', bins: 'Cubos de reciclaje',
}

export const FRONT_SWATCHES: { name: string; color: string; finish: Finish }[] = [
  { name: 'Blanco roto', color: '#ebe8e0', finish: 'matte' },
  { name: 'Arena', color: '#cfc4b0', finish: 'matte' },
  { name: 'Salvia', color: '#9aa58f', finish: 'matte' },
  { name: 'Verde bosque', color: '#3d5a4c', finish: 'matte' },
  { name: 'Azul tinta', color: '#2f435a', finish: 'matte' },
  { name: 'Teja', color: '#a9583f', finish: 'matte' },
  { name: 'Grafito', color: '#3c4042', finish: 'matte' },
  { name: 'Roble', color: '#cda274', finish: 'wood' },
  { name: 'Nogal', color: '#80573c', finish: 'wood' },
  { name: 'Fresno', color: '#e2cca9', finish: 'wood' },
]
export const HANDLE_SWATCHES = [
  { name: 'Latón', color: '#c09a55' }, { name: 'Acero', color: '#c3c6c8' }, { name: 'Negro', color: '#222325' },
  { name: 'Cobre', color: '#b8704a' }, { name: 'Blanco', color: '#f2f1ed' },
]

let n = 0
export const uid = () => `${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`

export const zone = (type: ZoneType, h: number | null = null, o: Partial<Zone> = {}): Zone =>
  ({ id: uid(), type, h, doors: 1, hinge: 'left', shelves: 0, glass: false, ...o })

const common = {
  x: 0, z: 0, rot: 0, wall: 'back', elevation: 1480, plinth: 100, board: 19, frontT: 19, backT: 8,
  backMode: 'groove', joint: 'confirmat', blind: 0, blindSide: 'left', ret: 0, fillerL: 0, fillerR: 0, sideL: false, sideR: false,
  backPanel: false, equipment: 'none', frontStyle: 'slab', frontColor: '#3d5a4c', frontFinish: 'matte',
  bodyColor: '#efeeea', bodyFinish: 'matte', plinthColor: '#2c3a34', handle: { type: 'bar', color: '#c09a55', length: 200 },
} as const

type Preset = { label: string; hint: string; make: () => Partial<Cabinet> & Pick<Cabinet, 'kind' | 'w' | 'zones'> }
export const PRESETS: Record<string, Preset> = {
  door: { label: 'Bajo con puerta', hint: 'Una balda regulable', make: () => ({ kind: 'base', w: 600, zones: [zone('door', null, { shelves: 1 })] }) },
  drawers: { label: 'Bajo cajonero', hint: 'Un cajón y dos gavetas', make: () => ({ kind: 'base', w: 600, zones: [zone('drawer', 144), zone('drawer'), zone('drawer')] }) },
  sink: { label: 'Bajo fregadero', hint: 'Dos puertas y seno encastrado', make: () => ({ kind: 'base', w: 800, equipment: 'sink', zones: [zone('door', null, { doors: 2 })] }) },
  hob: { label: 'Bajo placa', hint: 'Gavetas y placa de cocción', make: () => ({ kind: 'base', w: 900, equipment: 'hob', zones: [zone('drawer', 144), zone('drawer'), zone('drawer')] }) },
  corner: { label: 'Bajo rincón', hint: 'Parte ciega para la esquina', make: () => ({ kind: 'base', w: 1100, blind: 650, zones: [zone('door', null, { shelves: 1, hinge: 'right' })] }) },
  cornerL: { label: 'Rincón en L', hint: 'Dos puertas y balda en L', make: () => ({ kind: 'base', w: 900, ret: 900, zones: [zone('door', null, { shelves: 1 })] }) },
  pullout: { label: 'Extraíble estrecho', hint: 'Carro con cestas', make: () => ({ kind: 'base', w: 300, zones: [zone('pullout')] }) },
  bins: { label: 'Bajo de reciclaje', hint: 'Carro con cubos', make: () => ({ kind: 'base', w: 450, zones: [zone('bins')] }) },
  dishwasher: { label: 'Lavavajillas', hint: 'Solo panel, sin armazón', make: () => ({ kind: 'base', w: 600, zones: [zone('dishwasher')] }) },
  openBase: { label: 'Bajo abierto', hint: 'Baldas a la vista', make: () => ({ kind: 'base', w: 400, topMode: 'panel', zones: [zone('open', null, { shelves: 2 })] }) },
  wallDoor: { label: 'Alto con puertas', hint: 'Dos puertas y dos baldas', make: () => ({ kind: 'wall', w: 800, zones: [zone('door', null, { doors: 2, shelves: 2 })] }) },
  wallLift: { label: 'Alto elevable', hint: 'Puerta que abre hacia arriba', make: () => ({ kind: 'wall', w: 800, h: 400, zones: [zone('door', null, { hinge: 'up' })] }) },
  wallGlass: { label: 'Alto vitrina', hint: 'Puerta de vidrio', make: () => ({ kind: 'wall', w: 500, zones: [zone('door', null, { glass: true, shelves: 2 })] }) },
  wallOpen: { label: 'Alto abierto', hint: 'Baldas a la vista', make: () => ({ kind: 'wall', w: 400, zones: [zone('open', null, { shelves: 2 })] }) },
  wallCornerL: { label: 'Alto rincón en L', hint: 'Dos puertas y baldas en L', make: () => ({ kind: 'wall', w: 650, ret: 650, zones: [zone('door', null, { shelves: 2 })] }) },
  hood: { label: 'Alto campana', hint: 'Extractor integrado', make: () => ({ kind: 'wall', w: 900, zones: [zone('door', null, { doors: 2, shelves: 1 }), zone('hood', 110)] }) },
  ovenTall: { label: 'Columna horno', hint: 'Horno, microondas y gavetas', make: () => ({ kind: 'tall', w: 600, zones: [zone('door', null, { shelves: 0 }), zone('microwave', 390), zone('oven', 595), zone('drawer', 360), zone('drawer', 360)] }) },
  fridgeTall: { label: 'Columna frigorífico', hint: 'Combi integrado y altillo', make: () => ({ kind: 'tall', w: 600, zones: [zone('door'), zone('fridge', 1080), zone('fridge', 720)] }) },
  pulloutTall: { label: 'Despensa extraíble', hint: 'Carro alto con cestas', make: () => ({ kind: 'tall', w: 300, zones: [zone('pullout')] }) },
  shelving: { label: 'Estantería', hint: 'Baldas a la vista, poco fondo', make: () => ({ kind: 'tall', w: 800, d: 300, zones: [zone('open', null, { shelves: 5 })] }) },
  pantry: { label: 'Columna despensa', hint: 'Dos puertas y baldas', make: () => ({ kind: 'tall', w: 600, zones: [zone('door', null, { shelves: 3 }), zone('door', 720, { shelves: 1 })] }) },
}

const SIZE: Record<Kind, { h: number; d: number }> = { base: { h: 720, d: 560 }, wall: { h: 720, d: 350 }, tall: { h: 2100, d: 560 } }

export function makeCabinet(preset: string, o: Partial<Cabinet> = {}): Cabinet {
  const p = PRESETS[preset]
  const m = p.make()
  return { ...common, handle: { ...common.handle }, topMode: m.kind === 'base' ? 'rails' : 'panel', name: p.label, ...SIZE[m.kind], ...m, ...o, id: uid() }
}

export function makeOpening(type: Opening['type'], o: Partial<Opening> = {}): Opening {
  const size = type === 'door' ? { w: 820, h: 2080, sill: 0 } : { w: 1000, h: 1200, sill: 950 }
  return { id: uid(), type, wall: 'back', x: 0, leaves: 1, hinge: 'left', swing: 'in', glass: type === 'window', color: '#f4f3ef', finish: 'matte', ...size, ...o }
}

// ── The ready-made kitchen: L-shape with a column block and an island
export const defaultRoom: Room = {
  w: 4250, d: 4100, h: 2600, wallTexture: 'pintura', wallColor: '#e9e8e3', floorTexture: 'microcemento', floorColor: '#b9b4aa', front: false,
  openings: [
    makeOpening('window', { wall: 'left', x: 2700, w: 1200, h: 1200, sill: 950, leaves: 2 }),
    makeOpening('door', { wall: 'right', x: 2900 }),
  ],
  services: [],
}
export const defaultTop: Worktop = { t: 30, overhang: 21, texture: 'marmol-claro', color: '#eeece7', splash: 630 }

export function defaultKitchen(): Cabinet[] {
  const oak = { frontColor: '#cda274', frontFinish: 'wood' } as const
  const light = { frontColor: '#ebe8e0', frontFinish: 'matte' } as const
  return [
    makeCabinet('corner', { x: 0 }),
    makeCabinet('hob', { x: 1100 }),
    makeCabinet('drawers', { x: 2000, w: 400 }),
    makeCabinet('ovenTall', { x: 2400, ...oak }),
    makeCabinet('fridgeTall', { x: 3000, ...oak }),
    makeCabinet('pantry', { x: 3600, fillerR: 50, ...oak }),
    makeCabinet('sink', { wall: 'left', x: 579, fillerR: 71 }),
    makeCabinet('dishwasher', { wall: 'left', x: 1450 }),
    makeCabinet('door', { wall: 'left', x: 2050, w: 450, sideL: true }),
    makeCabinet('wallDoor', { x: 0, w: 1100, blind: 450, name: 'Alto rincón', ...light }),
    makeCabinet('hood', { x: 1100, ...light }),
    makeCabinet('wallDoor', { x: 2000, w: 400, zones: [zone('door', null, { shelves: 2 })], ...light }),
    makeCabinet('wallDoor', { wall: 'left', x: 369, w: 1000, fillerR: 81, ...light }),
    makeCabinet('wallOpen', { wall: 'left', x: 1450, w: 600, bodyColor: '#cda274', bodyFinish: 'wood' }),
    makeCabinet('wallGlass', { wall: 'left', x: 2050, w: 450, sideL: true, ...light }),
    makeCabinet('drawers', { wall: 'free', x: 1600, z: 2050, w: 800, sideL: true, backPanel: true, name: 'Isla gavetas', zones: [zone('drawer'), zone('drawer')] }),
    makeCabinet('openBase', { wall: 'free', x: 2419, z: 2050, w: 400, backPanel: true, name: 'Isla abierto', bodyColor: '#cda274', bodyFinish: 'wood' }),
    makeCabinet('drawers', { wall: 'free', x: 2819, z: 2050, w: 800, sideR: true, backPanel: true, name: 'Isla cajonero' }),
  ]
}
