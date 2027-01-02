import { useEffect, useRef } from 'react'

import { createRenderer } from './renderer'
import { createScreen, type Screen } from './screen'
import { createTerminal } from './terminal'

const BOOT_SECONDS = 0.9
const JOLT_SECONDS = 0.25
const MAX_STEP_SECONDS = 0.05
const MIN_FRAME_MS = 12
const STILL_SECONDS = 10

function tryCreateRenderer(canvas: HTMLCanvasElement) {
  try {
    return createRenderer(canvas)
  } catch (error) {
    console.warn('Header animation disabled:', error)
    return null
  }
}

function animate(canvas: HTMLCanvasElement) {
  const renderer = tryCreateRenderer(canvas)
  if (!renderer) {
    return undefined
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const terminal = createTerminal()
  let screen: Screen | null = null
  let time = 0
  let request = 0
  let previous = 0
  let visible = false

  const tick = (now: number) => {
    request = requestAnimationFrame(tick)
    if (previous && now - previous < MIN_FRAME_MS) {
      return
    }
    const dt = previous ? Math.min(Math.max(now - previous, 0) / 1000, MAX_STEP_SECONDS) : 0
    previous = now
    time += dt
    if (screen) {
      terminal.update(dt)
      renderer.render(terminal.draw(screen, dt), {
        jolt: Math.max(0, 1 - terminal.sinceRun() / JOLT_SECONDS),
        power: Math.min(1, time / BOOT_SECONDS),
        time,
      })
    }
  }

  const stop = () => {
    cancelAnimationFrame(request)
    request = 0
    previous = 0
  }

  const hasSize = () => canvas.clientWidth > 0 && canvas.clientHeight > 0

  const sync = () => {
    stop()
    if (!visible || !screen || !hasSize()) {
      return
    }
    if (reducedMotion.matches) {
      terminal.settle()
      renderer.render(terminal.draw(screen, STILL_SECONDS), { jolt: 0, power: 1, time: 0 })
    } else {
      request = requestAnimationFrame(tick)
    }
  }

  const resizeObserver = new ResizeObserver(() => {
    if (hasSize()) {
      const grid = renderer.resize(canvas.clientWidth, canvas.clientHeight)
      screen = createScreen(grid.width, grid.height)
    }
    sync()
  })
  const intersectionObserver = new IntersectionObserver((entries) => {
    visible = entries.at(-1)?.isIntersecting ?? false
    sync()
  })
  resizeObserver.observe(canvas)
  intersectionObserver.observe(canvas)

  const locate = (event: MouseEvent) => {
    const rect = canvas.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width
    const y = (event.clientY - rect.top) / rect.height
    return { inside: x >= 0 && x <= 1 && y >= 0 && y <= 1, x: x * 2 - 1, y: y * 2 - 1 }
  }

  const listeners = new AbortController()
  const options = { passive: true, signal: listeners.signal }
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'mouse' && request) {
        const { inside, x, y } = locate(event)
        terminal.lookAt(inside ? x : 0, inside ? y : 0)
      }
    },
    options,
  )
  document.documentElement.addEventListener(
    'pointerleave',
    () => {
      terminal.lookAt(0, 0)
    },
    options,
  )
  window.addEventListener(
    'click',
    (event) => {
      if (request && event.detail > 0 && locate(event).inside) {
        terminal.skip()
      }
    },
    options,
  )
  reducedMotion.addEventListener('change', sync, options)

  return () => {
    stop()
    listeners.abort()
    resizeObserver.disconnect()
    intersectionObserver.disconnect()
    renderer.dispose()
  }
}

function CrtTerminal({ className }: { className: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return undefined
    }
    let dispose: (() => void) | undefined
    const start = () => {
      dispose = animate(canvas)
    }
    const firstSight = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        firstSight.disconnect()
        start()
      }
    })
    firstSight.observe(canvas)

    const listeners = new AbortController()
    canvas.addEventListener(
      'webglcontextlost',
      (event) => {
        event.preventDefault()
        dispose?.()
        dispose = undefined
      },
      { signal: listeners.signal },
    )
    canvas.addEventListener('webglcontextrestored', start, { signal: listeners.signal })

    return () => {
      firstSight.disconnect()
      listeners.abort()
      dispose?.()
    }
  }, [])

  return <canvas ref={canvasRef} aria-hidden='true' className={className} />
}

export { CrtTerminal }
