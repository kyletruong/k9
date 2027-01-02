import { useEffect, useRef } from 'react'

import { createRandomWalkRenderer, type Frame } from './random-walk-renderer'

const INTRO_SECONDS = 2.6
const MAX_STEP_SECONDS = 0.05
const NO_SHOCK = 60

const approach = (from: number, to: number, rate: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-rate * dt))

function tryCreateRenderer(canvas: HTMLCanvasElement) {
  try {
    return createRandomWalkRenderer(canvas)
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
  const frame: Frame = {
    hover: 0,
    intro: 0,
    pointerX: 0,
    pointerY: 0,
    shock: NO_SHOCK,
    spin: 0,
    tiltX: 0,
    tiltY: 0,
    time: 20,
  }
  const goal = { hover: 0, pointerX: 0, pointerY: 0, spin: 0, tiltX: 0, tiltY: 0 }
  let request = 0
  let previous = 0
  let visible = false

  const tick = (now: number) => {
    const dt = previous ? Math.min(Math.max(now - previous, 0) / 1000, MAX_STEP_SECONDS) : 0
    previous = now
    frame.time += dt
    frame.shock += dt
    frame.intro = Math.min(1, frame.intro + dt / INTRO_SECONDS)
    frame.spin = approach(frame.spin, goal.spin, 4, dt)
    frame.hover = approach(frame.hover, goal.hover, 4, dt)
    frame.pointerX = approach(frame.pointerX, goal.pointerX, 8, dt)
    frame.pointerY = approach(frame.pointerY, goal.pointerY, 8, dt)
    frame.tiltX = approach(frame.tiltX, goal.tiltX, 3, dt)
    frame.tiltY = approach(frame.tiltY, goal.tiltY, 3, dt)
    renderer.render(frame)
    request = requestAnimationFrame(tick)
  }

  const stop = () => {
    cancelAnimationFrame(request)
    request = 0
    previous = 0
  }

  const hasSize = () => canvas.clientWidth > 0 && canvas.clientHeight > 0

  const sync = () => {
    stop()
    if (!visible || !hasSize()) {
      return
    }
    if (reducedMotion.matches) {
      frame.intro = 1
      renderer.render({ ...frame, hover: 0, shock: NO_SHOCK, tiltX: 0, tiltY: 0 })
    } else {
      request = requestAnimationFrame(tick)
    }
  }

  const resizeObserver = new ResizeObserver(() => {
    if (hasSize()) {
      renderer.resize(canvas.clientWidth, canvas.clientHeight)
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
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    return { inside: y >= 0 && y <= rect.height, x, y }
  }

  const listeners = new AbortController()
  const options = { passive: true, signal: listeners.signal }
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType !== 'mouse') {
        return
      }
      const { inside, x, y } = locate(event)
      if (inside) {
        goal.pointerX = x
        goal.pointerY = y
        if (frame.hover < 0.05) {
          frame.pointerX = x
          frame.pointerY = y
        }
      }
      goal.hover = inside ? 1 : 0
      goal.tiltX = (event.clientX / window.innerWidth - 0.5) * 0.12
      goal.tiltY = (0.5 - event.clientY / window.innerHeight) * 0.06
    },
    options,
  )
  document.documentElement.addEventListener(
    'pointerleave',
    () => {
      goal.hover = 0
    },
    options,
  )
  window.addEventListener(
    'click',
    (event) => {
      if (request && event.detail > 0 && frame.shock > 0.5 && locate(event).inside) {
        frame.shock = 0
        goal.spin += Math.PI / 2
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

function RandomWalkScene() {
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

  return (
    <canvas
      ref={canvasRef}
      aria-hidden='true'
      className='inset-x-0 top-0 pointer-events-none absolute hidden h-(--header) w-full dark:block'
    />
  )
}

export { RandomWalkScene }
