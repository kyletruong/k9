import { ADVANCE, GLYPH_HEIGHT, GLYPH_WIDTH, GLYPHS } from './font'

type Rect = { height: number; width: number; x: number; y: number }

const AFTERGLOW = 0.4
const DECAY_PER_SECOND = 11
const GLOW_RADIUS = 3

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16)

const dither = (x: number, y: number, level: number) => level > (BAYER[(y & 3) * 4 + (x & 3)] ?? 0)

const textWidth = (text: string) => text.length * ADVANCE - 1

function blur(
  from: Float32Array,
  to: Float32Array,
  count: number,
  length: number,
  step: number,
  stride: number,
) {
  const scale = 1 / (GLOW_RADIUS * 2 + 1)
  for (let line = 0; line < count; line++) {
    const start = line * stride
    let sum = 0
    for (let i = 0; i <= GLOW_RADIUS && i < length; i++) {
      sum += from[start + i * step] ?? 0
    }
    for (let i = 0; i < length; i++) {
      to[start + i * step] = sum * scale
      const enter = i + GLOW_RADIUS + 1
      const leave = i - GLOW_RADIUS
      if (enter < length) sum += from[start + enter * step] ?? 0
      if (leave >= 0) sum -= from[start + leave * step] ?? 0
    }
  }
}

function createScreen(width: number, height: number) {
  const size = width * height
  const beam = new Float32Array(size)
  const phosphor = new Float32Array(size)
  const scratch = new Float32Array(size)
  const glow = new Float32Array(size)
  const output = new Uint8Array(size * 2)
  const bounds: Rect = { height, width, x: 0, y: 0 }
  let clip = bounds

  const plot = (x: number, y: number, level: number) => {
    const px = Math.round(x)
    const py = Math.round(y)
    if (px >= clip.x && py >= clip.y && px < clip.x + clip.width && py < clip.y + clip.height) {
      beam[py * width + px] = level
    }
  }

  const fill = (x: number, y: number, w: number, h: number, level: number) => {
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        plot(x + col, y + row, level)
      }
    }
  }

  const line = (x0: number, y0: number, x1: number, y1: number, level: number, dash = 0) => {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
    for (let i = 0; i <= steps; i++) {
      if (dash === 0 || Math.floor(i / dash) % 2 === 0) {
        plot(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, level)
      }
    }
  }

  const text = (x: number, y: number, value: string, level: number) => {
    let left = x
    for (const char of value) {
      const glyph = GLYPHS.get(char)
      if (glyph) {
        for (let row = 0; row < GLYPH_HEIGHT; row++) {
          const bits = glyph[row] ?? 0
          for (let col = 0; col < GLYPH_WIDTH; col++) {
            if ((bits >> (GLYPH_WIDTH - 1 - col)) & 1) {
              plot(left + col, y + row, level)
            }
          }
        }
      }
      left += ADVANCE
    }
  }

  const within = (rect: Rect, draw: () => void) => {
    clip = rect
    draw()
    clip = bounds
  }

  const clear = () => {
    beam.fill(0)
  }

  const develop = (dt: number) => {
    const decay = Math.exp(-DECAY_PER_SECOND * dt)
    for (let i = 0; i < size; i++) {
      const lit = beam[i] ?? 0
      const faded = (phosphor[i] ?? 0) * decay
      phosphor[i] = Math.max(lit, faded)
      glow[i] = Math.max(lit, faded * AFTERGLOW)
    }
    for (let i = 0; i < size; i++) {
      output[i * 2] = Math.min(255, (glow[i] ?? 0) * 255)
    }
    blur(glow, scratch, height, width, 1, width)
    blur(scratch, glow, width, height, width, 1)
    blur(glow, scratch, height, width, 1, width)
    blur(scratch, glow, width, height, width, 1)
    for (let i = 0; i < size; i++) {
      output[i * 2 + 1] = Math.min(255, (glow[i] ?? 0) * 255)
    }
    return output
  }

  return { bounds, clear, develop, fill, line, plot, text, within }
}

type Screen = ReturnType<typeof createScreen>

export { createScreen, dither, textWidth }
export type { Rect, Screen }
