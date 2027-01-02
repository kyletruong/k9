const MAX_PIXELS = 1_400_000
const ROWS = 112

const VERTEX = `#version 300 es
void main() {
  vec2 corner = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;

uniform sampler2D uScreen;
uniform vec2 uRes;
uniform vec2 uGrid;
uniform float uTime;
uniform float uPower;
uniform float uJolt;
uniform float uScale;
out vec4 outColor;

const vec3 PHOSPHOR = vec3(0.50, 0.80, 0.13);
const vec3 HOT = vec3(0.86, 1.0, 0.62);
const vec3 GLASS = vec3(0.034, 0.062, 0.024);

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

vec2 fetch(vec2 p) { return texture(uScreen, p).rg; }

float tube(vec2 c, float aspect) {
  vec2 extent = vec2(aspect, 1.0);
  float radius = 0.16;
  vec2 d = abs(c * extent) - extent + radius;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - radius;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  uv.y = 1.0 - uv.y;
  float aspect = uRes.x / uRes.y;

  vec2 c = uv * 2.0 - 1.0;
  c *= vec2(1.0 + c.y * c.y * 0.05 / aspect, 1.0 + c.x * c.x * min(0.075, 0.03 * aspect));
  float edge = tube(c, aspect);
  float inside = 1.0 - smoothstep(-0.012, 0.004, edge);

  float open = smoothstep(0.25, 1.0, uPower);
  float wide = smoothstep(0.0, 0.3, uPower);
  vec2 s = vec2(c.x / max(wide, 0.001), c.y / max(open, 0.012));
  float lit = step(abs(s.x), 1.0) * step(abs(s.y), 1.0) * step(0.001, uPower);

  vec2 p = s * 0.5 + 0.5;
  float row = floor(p.y * uGrid.y);
  float tick = floor(uTime * 24.0);

  float roll = (fract(p.y * 0.8 - uTime * 0.11) - 0.5) * 7.0;
  float band = exp(-roll * roll);
  float tear = step(0.82, hash(vec2(floor(row / 6.0), tick)));
  p.x += (hash(vec2(row, tick)) - 0.5) * (0.12 + uJolt * (1.5 + tear * 5.0)) / uGrid.x;

  vec2 cell = p * uGrid;
  vec2 f = fract(cell) - 0.5;
  vec2 center = (floor(cell) + 0.5) / uGrid;
  vec2 dx = vec2(1.0 / uGrid.x, 0.0);
  float here = fetch(center).r;
  float side = fetch(center + dx * sign(f.x)).r;
  float beam = mix(here, side, smoothstep(0.2, 0.5, abs(f.x)) * 0.5);

  float width = mix(0.27, 0.46, beam);
  float scan = exp(-(f.y * f.y) / (width * width));
  float sharp = smoothstep(2.2, 3.2, uScale);
  float coarse = mod(floor(gl_FragCoord.y), 3.0) < 1.0 ? 0.62 : 1.15;
  float raster = mix(coarse, scan * 1.45, sharp);

  vec2 px = gl_FragCoord.xy / max(1.0, floor(uScale * 0.5));
  float grille = mod(floor(px.x) + mod(floor(px.y / 2.0), 2.0), 2.0);
  float mask = mix(1.0, mix(0.86, 1.1, grille), sharp);

  float glow = fetch(p).g;
  float grain = hash(floor(gl_FragCoord.xy / 2.0) + tick) - 0.5;
  float flicker = 1.0 + 0.012 * sin(uTime * 50.0) + 0.05 * band;
  float vignette = 1.0 - 0.4 * smoothstep(0.55, 1.35, length(c * vec2(0.95, 0.75)));

  float level = beam * raster * mask * flicker;
  level += glow * 0.5;
  level = level * (1.0 + (1.0 - open)) + pow(1.0 - open, 3.0) * 0.8;
  level *= lit * vignette;

  vec3 color = PHOSPHOR * level * 1.2;
  color = mix(color, HOT * max(level, 1.0), smoothstep(0.75, 1.5, level) * 0.6);
  float glass = (0.6 + 0.6 * mix(coarse - 0.5, scan, sharp) + grain * 0.35 + band * 0.4) * vignette;
  color += GLASS * glass * smoothstep(0.0, 0.6, uPower);
  color += PHOSPHOR * 0.09 * exp(min(edge, 0.0) * 40.0) * open;

  outColor = vec4(min(color, 1.0) * inside, inside);
}`

type Signal = { jolt: number; power: number; time: number }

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

function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false })
  if (!gl) {
    return null
  }
  const program = gl.createProgram()
  for (const shader of [
    compile(gl, gl.VERTEX_SHADER, VERTEX),
    compile(gl, gl.FRAGMENT_SHADER, FRAGMENT),
  ]) {
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) ?? 'Shader program failed to link')
  }
  gl.useProgram(program)
  const at = (name: string) => gl.getUniformLocation(program, name)
  const uniforms = { jolt: at('uJolt'), power: at('uPower'), time: at('uTime') }

  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

  let grid = { height: 1, width: 1 }

  const resize = (width: number, height: number) => {
    const dpr = Math.min(window.devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height)))
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    const rows = ROWS
    const cols = Math.max(1, Math.round((ROWS * width) / height))
    grid = { height: rows, width: cols }
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, cols, rows, 0, gl.RG, gl.UNSIGNED_BYTE, null)
    gl.uniform2f(at('uRes'), canvas.width, canvas.height)
    gl.uniform2f(at('uGrid'), cols, rows)
    gl.uniform1f(at('uScale'), canvas.height / rows)
    return grid
  }

  const render = (pixels: Uint8Array, { jolt, power, time }: Signal) => {
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      grid.width,
      grid.height,
      gl.RG,
      gl.UNSIGNED_BYTE,
      pixels,
    )
    gl.uniform1f(uniforms.time, time)
    gl.uniform1f(uniforms.power, power)
    gl.uniform1f(uniforms.jolt, jolt)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  const dispose = () => {
    gl.deleteTexture(texture)
    gl.deleteProgram(program)
  }

  return { dispose, render, resize }
}

export { createRenderer }
