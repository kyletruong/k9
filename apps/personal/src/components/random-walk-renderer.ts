import {
  COMPOSITE_FS,
  CUBE_FS,
  DOWN_FS,
  LINE_FS,
  LINE_VS,
  PATHS,
  QUAD_VS,
  SPARK_FS,
  SPARK_VS,
  SPARKS,
  STEPS,
  UP_FS,
} from './random-walk-shaders'

type Frame = {
  hover: number
  intro: number
  pointerX: number
  pointerY: number
  shock: number
  spin: number
  tiltX: number
  tiltY: number
  time: number
}

type Target = { fbo: WebGLFramebuffer; height: number; tex: WebGLTexture; width: number }

const MAX_PIXELS = 1_600_000
const BLOOM_LEVELS = 5
const ISOMETRIC_PITCH = Math.atan(Math.SQRT1_2)

function gaussian() {
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random())
}

function brownianBridge(steps: number) {
  const walk = [0]
  let x = 0
  for (let i = 1; i < steps; i++) {
    x += gaussian()
    walk.push(x)
  }
  return walk.map((value, i) => (value - (i / (steps - 1)) * x) / Math.sqrt(steps))
}

function sample(walk: number[], u: number) {
  const f = u * (walk.length - 1)
  const k = Math.min(Math.floor(f), walk.length - 2)
  const a = walk[k] ?? 0
  return a + ((walk[k + 1] ?? 0) - a) * (f - k)
}

function walkTexture() {
  const data = new Float32Array(PATHS * STEPS * 4)
  for (let path = 0; path < PATHS; path++) {
    for (let channel = 0; channel < 4; channel++) {
      const coarse = brownianBridge(17)
      const medium = brownianBridge(41)
      const fine = brownianBridge(97)
      for (let i = 0; i < STEPS; i++) {
        const u = i / (STEPS - 1)
        data[(path * STEPS + i) * 4 + channel] =
          sample(coarse, u) * 1.5 + sample(medium, u) + sample(fine, u) * 0.55
      }
    }
  }
  return data
}

function viewToObject(yaw: number, pitch: number) {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
  return new Float32Array([cy, 0, -sy, -sy * sp, cp, -cy * sp, sy * cp, sp, cy * cp])
}

const half = (size: number) => Math.max(1, Math.round(size / 2))

function overshoot(t: number) {
  return 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2
}

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) {
    throw new Error('WebGL could not create a shader')
  }
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? 'Shader failed to compile')
  }
  return shader
}

function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram()
  for (const shader of [
    compile(gl, gl.VERTEX_SHADER, vertex),
    compile(gl, gl.FRAGMENT_SHADER, fragment),
  ]) {
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'Shader program failed to link')
  }
  const locations = new Map<string, WebGLUniformLocation | null>()
  const at = (name: string) => {
    let location = locations.get(name)
    if (location === undefined) {
      location = gl.getUniformLocation(program, name)
      locations.set(name, location)
    }
    return location
  }
  return { at, program }
}

type Program = ReturnType<typeof createProgram>

function createRandomWalkRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false })
  if (!gl) {
    return null
  }
  const hdr = Boolean(
    gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'),
  )
  const gain = hdr ? 1 : 0.5

  const lines = createProgram(gl, LINE_VS, LINE_FS)
  const sparks = createProgram(gl, SPARK_VS, SPARK_FS)
  const cube = createProgram(gl, QUAD_VS, CUBE_FS)
  const down = createProgram(gl, QUAD_VS, DOWN_FS)
  const up = createProgram(gl, QUAD_VS, UP_FS)
  const composite = createProgram(gl, QUAD_VS, COMPOSITE_FS)
  gl.useProgram(composite.program)
  gl.uniform1i(composite.at('uBloom'), 1)

  const walks = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, walks)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, STEPS, PATHS, 0, gl.RGBA, gl.FLOAT, walkTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)

  const createTarget = (width: number, height: number): Target => {
    const tex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, hdr ? gl.RGBA16F : gl.RGBA8, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const fbo = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { fbo, height, tex, width }
  }

  let targets: { bloom: Target; chain: [Target, Target][]; scene: Target } | null = null
  let dpr = 1

  const release = (target: Target) => {
    gl.deleteFramebuffer(target.fbo)
    gl.deleteTexture(target.tex)
  }
  const releaseTargets = () => {
    if (targets) {
      release(targets.scene)
      release(targets.bloom)
      for (const [, smaller] of targets.chain) {
        release(smaller)
      }
      targets = null
    }
  }

  const resize = (width: number, height: number) => {
    releaseTargets()
    dpr = Math.min(window.devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height)))
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    const scene = createTarget(canvas.width, canvas.height)
    const bloom = createTarget(half(width), half(height))
    const chain: [Target, Target][] = []
    let larger = bloom
    for (let i = 1; i < BLOOM_LEVELS; i++) {
      const smaller = createTarget(half(larger.width), half(larger.height))
      chain.push([larger, smaller])
      larger = smaller
    }
    targets = { bloom, chain, scene }
  }

  const bind = (unit: number, tex: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, tex)
  }

  const drawTo = (target: Target | null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fbo ?? null)
    gl.viewport(0, 0, target?.width ?? canvas.width, target?.height ?? canvas.height)
  }

  const blur = ({ at, program }: Program, from: Target, to: Target, spread: number) => {
    gl.useProgram(program)
    drawTo(to)
    bind(0, from.tex)
    gl.uniform2f(at('uTexel'), spread / to.width, spread / to.height)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  const render = (frame: Frame) => {
    if (!targets) {
      return
    }
    const { bloom, chain, scene } = targets
    const { height, width } = scene
    const unit = Math.min(height, width * 0.5)
    const reach = (width / 2 / unit) * 1.15

    const activate = ({ at, program }: Program) => {
      gl.useProgram(program)
      gl.uniform2f(at('uRes'), width, height)
      gl.uniform1f(at('uUnit'), unit)
      gl.uniform1f(at('uReach'), reach)
      gl.uniform1f(at('uStretch'), Math.min(1.8, Math.max(1, 3 / reach)))
      gl.uniform1f(at('uDpr'), dpr)
      gl.uniform1f(at('uGain'), gain)
      gl.uniform1f(at('uTime'), frame.time)
      gl.uniform1f(at('uIntro'), frame.intro)
      gl.uniform1f(at('uShock'), frame.shock)
      gl.uniform2f(at('uTilt'), frame.tiltX, frame.tiltY)
      gl.uniform3f(
        at('uPointer'),
        (frame.pointerX * dpr - width / 2) / unit,
        (height / 2 - frame.pointerY * dpr) / unit,
        frame.hover,
      )
    }

    drawTo(scene)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    bind(0, walks)
    activate(lines)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, STEPS * 2, PATHS)
    activate(sparks)
    gl.drawArrays(gl.POINTS, 0, SPARKS)

    activate(cube)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const yaw = Math.PI / 4 + 0.28 * Math.sin(frame.time * 0.35) + frame.spin + frame.tiltX * 2.5
    const pitch = ISOMETRIC_PITCH + 0.06 * Math.sin(frame.time * 0.27) - frame.tiltY * 1.5
    gl.uniformMatrix3fv(cube.at('uSpin'), false, viewToObject(yaw, pitch))
    gl.uniform1f(cube.at('uScale'), Math.max(0.01, overshoot(Math.min(1, frame.intro * 3))))
    const extent = Math.ceil(unit * 0.8)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(Math.floor(width / 2) - extent, 0, extent * 2, height)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.disable(gl.SCISSOR_TEST)

    gl.disable(gl.BLEND)
    blur(down, scene, bloom, 0.5)
    for (const [larger, smaller] of chain) {
      blur(down, larger, smaller, 0.5)
    }
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE)
    for (const [larger, smaller] of chain.toReversed()) {
      blur(up, smaller, larger, 2)
    }
    gl.disable(gl.BLEND)

    drawTo(null)
    activate(composite)
    bind(0, scene.tex)
    bind(1, bloom.tex)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  const dispose = () => {
    releaseTargets()
    gl.deleteTexture(walks)
    for (const { program } of [lines, sparks, cube, down, up, composite]) {
      gl.deleteProgram(program)
    }
  }

  return { dispose, render, resize }
}

export { createRandomWalkRenderer }
export type { Frame }
