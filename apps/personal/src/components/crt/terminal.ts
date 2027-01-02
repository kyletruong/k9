import { ADVANCE } from './font'
import { dither, textWidth, type Rect, type Screen } from './screen'
import { drawCube, drawTerrain, type CubeMode } from './viewport'

type Settings = { drift: number; mode: CubeMode; speed: number }
type Command = { change: Partial<Settings>; input: string }

const INITIAL: Settings = { drift: 0.2, mode: 'solid', speed: 1 }

const SCRIPT: readonly [Command, ...Command[]] = [
  { change: { mode: 'wire' }, input: 'CUBE --WIRE' },
  { change: { drift: 0.5, mode: 'split', speed: 2 }, input: 'CUBE --SPLIT --FAST' },
  { change: { drift: -0.3, mode: 'solid', speed: 1 }, input: 'CUBE --SOLID' },
  { change: INITIAL, input: 'WALK --RESET' },
]

const EQUATION = 'X[T]=X[T-1]+µ+ε[T]'
const MARGIN_X = 11
const MARGIN_Y = 8
const SIDE_WIDTH = 98
const GAP = 5
const HISTORY = 100
const STEP_SECONDS = 0.14
const TYPE_SECONDS = 0.075
const HOLD_SECONDS = 0.45
const IDLE_SECONDS = 4.5
const FIRST_IDLE_SECONDS = 2.2
const WIPE_SECONDS = 0.7
const ISO_PITCH = Math.atan(Math.SQRT1_2)
const TURN_SECONDS = 4

const DIM = 0.34
const FRAME = 0.45
const MID = 0.64
const BRIGHT = 1

const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
const approach = (from: number, to: number, rate: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-rate * dt))
const pad = (n: number, width: number) => String(n).padStart(width, '0')
const degrees = (radians: number) =>
  pad(Math.round(((((radians * 180) / Math.PI) % 360) + 360) % 360) % 360, 3)
const signed = (n: number) => `${n < 0 ? '-' : '+'}${Math.abs(n).toFixed(1)}`
const clock = (now: Date) =>
  [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => pad(n, 2)).join(':')

function gaussian() {
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())
}

function layout({ height, width }: Rect) {
  const inner = width - MARGIN_X * 2
  const top = MARGIN_Y + 16
  const prompt = height - MARGIN_Y - 8
  const pane = (x: number, w: number): Rect => ({ height: prompt - 5 - top, width: w, x, y: top })
  const wide = inner >= SIDE_WIDTH * 2 + 140
  const medium = inner >= SIDE_WIDTH + 120
  const left = wide ? MARGIN_X + SIDE_WIDTH + GAP : MARGIN_X
  const right = medium ? width - MARGIN_X - SIDE_WIDTH - GAP : width - MARGIN_X
  return {
    prompt,
    system: wide ? pane(MARGIN_X, SIDE_WIDTH) : null,
    view: pane(left, right - left),
    walk: medium ? pane(width - MARGIN_X - SIDE_WIDTH, SIDE_WIDTH) : null,
    wide,
  }
}

function frame(screen: Screen, { height, width, x, y }: Rect, title: string) {
  const right = x + width - 1
  const bottom = y + height - 1
  screen.line(x, y, right, y, FRAME)
  screen.line(x, bottom, right, bottom, FRAME)
  screen.line(x, y, x, bottom, FRAME)
  screen.line(right, y, right, bottom, FRAME)
  screen.fill(x + 4, y - 3, textWidth(title) + 4, 7, 0)
  screen.text(x + 6, y - 3, title, 0.85)
}

function badge(screen: Screen, x: number, y: number, label: string) {
  const width = textWidth(label) + 6
  screen.fill(x, y - 1, width, 9, 0.2)
  screen.text(x + 3, y, label, BRIGHT)
  return x + width
}

function meter(screen: Screen, x: number, y: number, width: number, amount: number) {
  const cells = Math.floor(width / 4)
  const on = Math.round(clamp01(amount) * cells)
  for (let i = 0; i < cells; i++) {
    screen.fill(x + i * 4, y + 1, 3, 5, i < on ? 0.8 : 0.16)
  }
}

function createTerminal() {
  let settings = INITIAL
  let previousMode = INITIAL.mode
  let sinceRun = Infinity
  let step = 0
  let phaseTime = IDLE_SECONDS - FIRST_IDLE_SECONDS
  let time = 0
  let turns = 0.3
  let travel = 0
  let speed = INITIAL.speed
  let drift = INITIAL.drift
  let spread = 0
  let walkClock = 0
  let ticks = 0
  const lean = { x: 0, y: 0 }
  const target = { x: 0, y: 0 }
  let range: { high: number; low: number } | null = null
  const history = [100]

  const command = () => SCRIPT[step % SCRIPT.length] ?? SCRIPT[0]
  const typingEnd = () => IDLE_SECONDS + command().input.length * TYPE_SECONDS

  const advanceWalk = () => {
    history.push((history.at(-1) ?? 100) + settings.drift + gaussian() * 0.6)
    ticks++
    if (history.length > HISTORY) history.shift()
  }
  for (let i = 0; i < HISTORY; i++) advanceWalk()

  const run = () => {
    previousMode = settings.mode
    settings = { ...settings, ...command().change }
    sinceRun = 0
    step++
    phaseTime = 0
  }

  const update = (dt: number) => {
    time += dt
    sinceRun += dt
    phaseTime += dt
    if (phaseTime >= typingEnd() + HOLD_SECONDS) run()
    speed = approach(speed, settings.speed, 2.5, dt)
    drift = approach(drift, settings.drift, 4, dt)
    spread = approach(spread, settings.mode === 'split' ? 1 : 0, 5, dt)
    turns += (dt * speed) / TURN_SECONDS
    travel += dt * 1.4 * speed
    lean.x = approach(lean.x, target.x, 4, dt)
    lean.y = approach(lean.y, target.y, 4, dt)
    walkClock += dt
    while (walkClock >= STEP_SECONDS) {
      walkClock -= STEP_SECONDS
      advanceWalk()
    }
  }

  const pose = () => {
    const phase = turns % 1
    const eased = Math.floor(turns) + phase - (Math.sin(phase * 2 * Math.PI) / (2 * Math.PI)) * 0.85
    return {
      pitch: ISO_PITCH + 0.08 * Math.sin(time * 0.4) + lean.y * 0.22,
      yaw: Math.PI / 4 + (eased * Math.PI) / 2 + lean.x * 0.5,
    }
  }

  const drawStatus = (screen: Screen, wide: boolean) => {
    const { width } = screen.bounds
    const y = MARGIN_Y + 1
    const now = clock(new Date())
    const clockX = width - MARGIN_X - textWidth(now) - 6
    const mode = settings.mode.toUpperCase()
    const info = wide ? `TTY1  ${mode}` : mode
    const infoX = badge(screen, MARGIN_X, y, 'K9.DEV') + 6
    screen.text(infoX, y, info, MID)
    badge(screen, clockX, y, now)
    const from = infoX + textWidth(info) + 6
    if (clockX - 6 > from) screen.line(from, y + 3, clockX - 6, y + 3, DIM, 3)
  }

  const drawSystem = (screen: Screen, pane: Rect) => {
    frame(screen, pane, 'SYS')
    const { pitch, yaw: heading } = pose()
    const x = pane.x + 6
    const valueX = x + 6 * ADVANCE
    const valueWidth = pane.x + pane.width - 6 - valueX
    const rows: [string, string | number][] = [
      ['YAW', degrees(heading)],
      ['PITCH', degrees(pitch)],
      ['SPIN', speed / 2],
      ['DRIFT', drift + 0.5],
      ['T', pad(ticks % 100000, 5)],
    ]
    const boot = clamp01((time - 0.5) / 1.2)
    rows.forEach(([label, value], i) => {
      if (boot * rows.length <= i) return
      const y = pane.y + 9 + i * 11
      screen.text(x, y, label, MID)
      if (typeof value === 'number') {
        meter(screen, valueX, y, valueWidth, value * boot)
      } else {
        screen.text(valueX, y, value, 0.9)
      }
    })
  }

  const drawView = (screen: Screen, pane: Rect) => {
    const view = { height: pane.height - 2, width: pane.width - 2, x: pane.x + 1, y: pane.y + 1 }
    const cube = {
      cx: view.x + view.width / 2,
      cy: view.y + view.height / 2 + Math.sin(time * 1.3) * 1.2,
      pose: pose(),
      size: Math.min(view.height * 0.275, view.width * 0.22),
      spread,
    }
    screen.within(view, () => {
      drawTerrain(screen, view, travel)
    })
    const changing = previousMode !== settings.mode && sinceRun < WIPE_SECONDS
    const split = changing ? Math.round((view.height * sinceRun) / WIPE_SECONDS) : view.height
    screen.within({ ...view, height: split }, () => {
      drawCube(screen, settings.mode, cube)
    })
    if (changing) {
      screen.within({ ...view, height: view.height - split, y: view.y + split }, () => {
        drawCube(screen, previousMode, cube)
      })
      const half = Math.round(cube.size * 1.8)
      screen.line(cube.cx - half, view.y + split, cube.cx + half, view.y + split, 0.8)
    }
    frame(screen, pane, 'CUBE')
  }

  const drawWalk = (screen: Screen, pane: Rect, dt: number) => {
    frame(screen, pane, 'WALK')
    const plot = { height: pane.height - 24, width: pane.width - 12, x: pane.x + 5, y: pane.y + 8 }
    const visible = history.slice(-plot.width)
    const low = Math.min(...visible)
    const high = Math.max(...visible)
    range = range
      ? { high: approach(range.high, high, 6, dt), low: approach(range.low, low, 6, dt) }
      : { high, low }
    const base = range.low
    const span = Math.max(4, range.high - base)
    const toY = (v: number) =>
      plot.y + plot.height - 2 - Math.round(clamp01((v - base) / span) * (plot.height - 4))

    visible.forEach((v, i) => {
      const x = plot.x + i
      const y = toY(v)
      const column = ticks - visible.length + i
      for (let row = plot.y; row < plot.y + plot.height; row++) {
        if (row > y + 1) {
          if (dither(column, row, 0.25)) screen.plot(x, row, 0.2)
        } else if (column % 12 === 0 && (row - plot.y) % 8 === 0) {
          screen.plot(x, row, DIM)
        }
      }
      screen.line(x, toY(visible[i - 1] ?? v), x, y, 0.9)
      if (i === visible.length - 1 && Math.floor(time * 3) % 2 === 0) {
        screen.fill(x, y - 1, 3, 3, BRIGHT)
      }
    })
    const last = visible.at(-1) ?? 0
    const y = pane.y + pane.height - 11
    const change = signed(last - (visible[0] ?? 0))
    screen.text(plot.x, y, last.toFixed(1), 0.9)
    screen.text(pane.x + pane.width - 6 - textWidth(change), y, change, MID)
  }

  const drawPrompt = (screen: Screen, y: number, wide: boolean) => {
    const { width } = screen.bounds
    const prompt = wide ? 'KYLE@K9:~$ ' : '$ '
    const { input } = command()
    const typed = Math.max(0, Math.floor((phaseTime - IDLE_SECONDS) / TYPE_SECONDS))
    const shown = input.slice(0, typed)
    const x = MARGIN_X + 1 + prompt.length * ADVANCE
    screen.text(MARGIN_X + 1, y, prompt, MID)
    screen.text(x, y, shown, BRIGHT)
    if ((typed > 0 && typed < input.length) || Math.floor(time * 2) % 2 === 0) {
      screen.fill(x + shown.length * ADVANCE, y, 5, 7, BRIGHT)
    }
    if (wide) {
      screen.text(width - MARGIN_X - 1 - textWidth(EQUATION), y, EQUATION, MID)
    }
  }

  const draw = (screen: Screen, dt: number) => {
    const { prompt, system, view, walk, wide } = layout(screen.bounds)
    screen.clear()
    drawStatus(screen, wide)
    if (system) drawSystem(screen, system)
    drawView(screen, view)
    if (walk) drawWalk(screen, walk, dt)
    drawPrompt(screen, prompt, wide)
    return screen.develop(dt)
  }

  return {
    draw,
    lookAt: (x: number, y: number) => {
      target.x = x
      target.y = y
    },
    settle: () => {
      time = Math.max(time, 2)
      turns = Math.round(turns)
    },
    sinceRun: () => sinceRun,
    skip: () => {
      phaseTime = typingEnd() + HOLD_SECONDS
    },
    update,
  }
}

export { createTerminal }
