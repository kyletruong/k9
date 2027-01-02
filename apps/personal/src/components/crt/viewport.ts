import { dither, type Rect, type Screen } from './screen'

type Vec3 = readonly [number, number, number]
type Pose = { pitch: number; yaw: number }

const LIGHT: Vec3 = [-0.62, 0.74, 0.26]
const TERRAIN_ROWS = 14
const TERRAIN_COLS = 14
const CAMERA_HEIGHT = 1.3
const HALO = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-2, 0],
  [2, 0],
  [0, -2],
  [0, 2],
] as const

function hash(x: number, z: number) {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function noise(x: number, z: number) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const top = hash(ix, iz) + (hash(ix + 1, iz) - hash(ix, iz)) * fx
  const bottom = hash(ix, iz + 1) + (hash(ix + 1, iz + 1) - hash(ix, iz + 1)) * fx
  return top + (bottom - top) * fz
}

function elevation(col: number, row: number) {
  const rise = Math.min(1, Math.max(0, (Math.abs(col) - 2) / 4))
  const ridge = noise(col * 0.4 + 20, row * 0.28) * 0.85 + hash(col, row) * 0.15
  return rise * rise * (0.4 + ridge * 3.6)
}

function drawTerrain(screen: Screen, view: Rect, travel: number) {
  const horizonY = view.y + view.height * 0.5
  const centerX = view.x + view.width / 2
  const focal = view.height * 0.95
  const skyline = new Float32Array(view.width).fill(Infinity)
  const next = new Float32Array(view.width)
  const first = Math.floor(travel)
  const progress = travel - first

  const project = (col: number, row: number): [number, number] => {
    const depth = row - first + 1.6 - progress
    return [
      centerX + (col * focal) / depth,
      horizonY + ((CAMERA_HEIGHT - elevation(col, row)) * focal) / depth,
    ]
  }

  const trace = ([x0, y0]: [number, number], [x1, y1]: [number, number], level: number) => {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(x0 + ((x1 - x0) * i) / steps)
      const y = Math.round(y0 + ((y1 - y0) * i) / steps)
      const index = x - view.x
      if (index >= 0 && index < view.width && y < (skyline[index] ?? 0)) {
        screen.plot(x, y, level)
        next[index] = Math.min(next[index] ?? 0, y)
      }
    }
  }

  for (let i = 0; i < 40; i++) {
    const x = view.x + Math.floor(hash(i, 91) * view.width)
    const y = view.y + Math.floor(hash(i, 17) * view.height * 0.45)
    screen.plot(x, y, 0.15 + hash(i, 5) * 0.3)
  }

  let near = Array.from({ length: TERRAIN_COLS * 2 + 1 }, (_, i) =>
    project(i - TERRAIN_COLS, first),
  )
  for (let r = 1; r <= TERRAIN_ROWS; r++) {
    const far = near.map((_, i) => project(i - TERRAIN_COLS, first + r))
    const level = 0.46 * (1 - (r - progress) / TERRAIN_ROWS)
    next.set(skyline)
    far.forEach((point, i) => {
      const before = far[i - 1]
      const below = near[i]
      if (before) trace(before, point, level)
      if (below) trace(below, point, level * 0.8)
    })
    skyline.set(next)
    near = far
  }
}

function rotation({ pitch, yaw }: Pose) {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
  const toView = ([x, y, z]: Vec3): Vec3 => {
    const depth = z * cy - x * sy
    return [x * cy + z * sy, y * cp - depth * sp, y * sp + depth * cp]
  }
  const toObject = ([x, y, z]: Vec3): Vec3 => {
    const depth = z * cp - y * sp
    return [x * cy - depth * sy, y * cp + z * sp, x * sy + depth * cy]
  }
  return { toObject, toView }
}

const CORNERS: Vec3[] = Array.from({ length: 8 }, (_, i) => [
  i & 1 ? 1 : -1,
  i & 2 ? 1 : -1,
  i & 4 ? 1 : -1,
])
const EDGES = CORNERS.flatMap((_, i) =>
  [1, 2, 4].filter((bit) => (i & bit) === 0).map((bit) => [i, i | bit] as const),
)
const AXES = [0, 1, 2] as const

function intersect(origin: Vec3, dir: Vec3, center: Vec3, half: number) {
  let near = -Infinity
  let far = Infinity
  let axis: 0 | 1 | 2 = 0
  for (const a of AXES) {
    const t0 = (center[a] - half - origin[a]) / dir[a]
    const t1 = (center[a] + half - origin[a]) / dir[a]
    const enter = Math.min(t0, t1)
    if (enter > near) {
      near = enter
      axis = a
    }
    far = Math.min(far, Math.max(t0, t1))
  }
  return near < far ? { axis, distance: near } : null
}

type Cube = { cx: number; cy: number; pose: Pose; size: number; spread: number }
type Face = { edge: number; light: number }
type Shade = (face: Face, x: number, y: number) => number

function paintCube(
  screen: Screen,
  { cx, cy, pose, size, spread }: Cube,
  pieces: boolean,
  shade: Shade,
) {
  const { toObject, toView } = rotation(pose)
  const dir = toObject([0, 0, -1])
  const half = pieces ? 0.5 - 0.1 * spread : 1
  const offset = 0.5 + 0.16 * spread
  const centers: Vec3[] = pieces
    ? CORNERS.map(([x, y, z]) => [x * offset, y * offset, z * offset])
    : [[0, 0, 0]]
  const reach = Math.ceil(size * 1.75 * (pieces ? offset + half : 1)) + 2
  const shades = AXES.map((a) =>
    [-1, 1].map((sign) => {
      const n = toView([a === 0 ? sign : 0, a === 1 ? sign : 0, a === 2 ? sign : 0])
      return Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])
    }),
  )
  const left = Math.floor(cx) - reach
  const top = Math.floor(cy) - reach
  const span = reach * 2 + 1
  const faces: (Face | null)[] = []

  for (let y = top; y < top + span; y++) {
    for (let x = left; x < left + span; x++) {
      const origin = toObject([(x - cx) / size, (cy - y) / size, 6])
      let best: { axis: 0 | 1 | 2; center: Vec3; distance: number } | null = null
      for (const center of centers) {
        const hit = intersect(origin, dir, center, half)
        if (hit && (!best || hit.distance < best.distance)) {
          best = { ...hit, center }
        }
      }
      if (!best) {
        faces.push(null)
        continue
      }
      const { axis, center, distance } = best
      let edge = Infinity
      for (const a of AXES) {
        if (a !== axis) {
          edge = Math.min(edge, half - Math.abs(origin[a] + dir[a] * distance - center[a]))
        }
      }
      faces.push({ edge: edge * size, light: shades[axis]?.[dir[axis] < 0 ? 1 : 0] ?? 0 })
    }
  }

  const at = (col: number, row: number) =>
    col < 0 || col >= span ? null : (faces[row * span + col] ?? null)

  for (let row = 0; row < span; row++) {
    for (let col = 0; col < span; col++) {
      const face = at(col, row)
      const x = left + col
      const y = top + row
      if (face) {
        screen.plot(x, y, shade(face, x, y))
      } else if (HALO.some(([dx, dy]) => at(col + dx, row + dy))) {
        screen.plot(x, y, 0)
      }
    }
  }
}

function shadeFace({ edge, light }: Face, x: number, y: number) {
  if (edge < 1) {
    return 1
  }
  const level = 0.16 + light * 0.95
  return dither(x, y, level) ? 0.45 + light * 0.5 : 0.1 + light * 0.3
}

function drawWire(screen: Screen, cube: Cube) {
  const { cx, cy, pose, size } = cube
  paintCube(screen, cube, false, () => 0)
  const project = (view: Pose, scale: number) => {
    const { toView } = rotation(view)
    return CORNERS.map((corner) => {
      const [x, y, z] = toView(corner)
      return [cx + x * scale, cy - y * scale, z] as const
    })
  }
  const outer = project(pose, size)
  const hidden = outer.reduce((low, p, i) => (p[2] < (outer[low]?.[2] ?? 0) ? i : low), 0)
  const inner = project({ pitch: -pose.pitch, yaw: -pose.yaw * 1.7 }, size * 0.42)

  const edges = (points: typeof outer, draw: (a: Vec3, b: Vec3, back: boolean) => void) => {
    for (const [a, b] of EDGES) {
      const p = points[a]
      const q = points[b]
      if (p && q) draw(p, q, a === hidden || b === hidden)
    }
  }
  edges(inner, (p, q) => {
    screen.line(p[0], p[1], q[0], q[1], 0.55)
  })
  edges(outer, (p, q, back) => {
    screen.line(p[0], p[1], q[0], q[1], back ? 0.4 : 1, back ? 2 : 0)
  })
  outer.forEach(([x, y], i) => {
    if (i !== hidden) screen.fill(Math.round(x) - 1, Math.round(y) - 1, 3, 3, 1)
  })
}

const CUBE_MODES = {
  solid: (screen: Screen, cube: Cube) => {
    paintCube(screen, cube, false, shadeFace)
  },
  split: (screen: Screen, cube: Cube) => {
    paintCube(screen, { ...cube, size: cube.size * (1 - 0.12 * cube.spread) }, true, shadeFace)
  },
  wire: drawWire,
}

type CubeMode = keyof typeof CUBE_MODES

function drawCube(screen: Screen, mode: CubeMode, cube: Cube) {
  CUBE_MODES[mode](screen, cube)
}

export { drawCube, drawTerrain }
export type { CubeMode }
