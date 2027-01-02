const PATHS = 120
const STEPS = 192
const SPARKS = 160

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

const int PATHS = ${PATHS};
const int STEPS = ${STEPS};
const float LENS = 0.215;
const float FOCAL = 5.0;
const vec3 LIME = vec3(0.32, 0.85, 0.05);

uniform vec2 uRes;
uniform float uUnit;
uniform float uReach;
uniform float uStretch;
uniform float uTime;
uniform float uIntro;
uniform float uDpr;
uniform vec3 uPointer;
uniform vec2 uTilt;
uniform float uShock;
uniform float uGain;

float sq(float x) { return x * x; }
float ramp(float from, float to, float x) {
  float t = clamp((x - from) / (to - from), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

float hash(float n) {
  uint x = uint(int(n) + 4096) * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return float((x >> 22u) ^ x) / 4294967295.0;
}

vec3 tint(float x) { return mix(vec3(0.15, 0.65, 1.0), vec3(0.55, 1.0, 0.15), ramp(-0.25, 0.25, x)); }

vec4 toClip(vec2 s) {
  return vec4(s * uUnit / uRes * 2.0, 0.0, 1.0);
}
`

const WALK = `
uniform sampler2D uWalks;

float laneOf(int path) { return (hash(float(path) + 101.0) + hash(float(path) + 202.0) + hash(float(path) + 303.0) - 1.5) * 1.3; }
bool isHero(int path) { return path % 24 == 0; }

vec3 walkPoint(int path, float x) {
  float f = clamp(x / max(uReach, 2.6) * 0.5 + 0.5, 0.0, 1.0) * float(STEPS - 1);
  int i = min(int(f), STEPS - 2);
  vec4 w = mix(texelFetch(uWalks, ivec2(i, path), 0), texelFetch(uWalks, ivec2(i + 1, path), 0), f - float(i));
  float id = float(path);
  float phase = uTime * (0.15 + 0.15 * hash(id)) + hash(id + 500.0) * 6.2832;
  vec2 walk = w.xy * cos(phase) + w.zw * sin(phase);

  float lane = isHero(path) ? laneOf(path) * 0.4 : laneOf(path);
  float depth = (hash(id + 404.0) - 0.5) * 2.0;
  float along = abs(x) * uStretch;
  float open = 1.0 - exp(-along * 0.9);
  float spread = x < 0.0 ? 0.015 + 0.15 * open * open + 0.02 * along : 0.015 + 0.12 * open * open + 0.05 * along;
  float drift = x < 0.0 ? -0.10 * open : 0.13 * (1.0 - exp(-along * 0.6));

  vec3 p = vec3(x, (lane + walk.x * 0.9) * spread, (depth * 0.8 + walk.y) * (0.15 + 0.5 * open));
  p.y = 0.3 * tanh(p.y / 0.3) + drift;

  float wave = exp(-sq((along - uShock * 3.0) * 2.5)) * exp(-uShock * 1.2);
  p.y = drift + (p.y - drift) * (1.0 + wave * 0.7) + wave * 0.04 * sin(id * 12.0 + x * 9.0);
  return p;
}

vec2 toScreen(vec3 p) {
  vec2 s = p.xy * FOCAL / (FOCAL - p.z * 0.6);
  s += p.z * uTilt * ramp(0.0, 1.0, abs(p.x));
  float r = length(s) + 1e-4;
  float lensed = 0.5 * (r + sqrt(r * r + 4.0 * LENS * LENS * 1.05));
  lensed = mix(lensed, r, ramp(0.3, 1.6, r));
  s *= lensed / r;
  vec2 d = s - uPointer.xy;
  float pr = length(d) + 1e-3;
  s += d / pr * 0.07 * exp(-pr * pr * 14.0) * uPointer.z;
  return s;
}

vec3 walkColor(int path, float x) {
  float h = hash(float(path) + 900.0);
  vec3 cool = mix(vec3(0.06, 0.22, 0.9), vec3(0.04, 0.7, 0.75), h);
  float k = clamp(0.45 + laneOf(path) * 0.45 + (h - 0.5) * 0.35, 0.0, 1.0);
  vec3 warm = mix(vec3(0.03, 0.7, 0.35), vec3(0.35, 0.9, 0.04), ramp(0.0, 0.45, k));
  warm = mix(warm, vec3(1.0, 0.68, 0.06), ramp(0.55, 1.0, k));
  return mix(cool, warm, ramp(-0.15, 0.35, x * uStretch));
}
`

const LINE_VS = `${HEADER}${WALK}
out float vAcross;
out vec3 vColor;
out float vSoft;

float xAt(int i) {
  float t = float(clamp(i, 0, STEPS - 1)) / float(STEPS - 1) * 2.0 - 1.0;
  return sign(t) * pow(abs(t), 1.7) * uReach;
}

void main() {
  int path = gl_InstanceID;
  int i = gl_VertexID / 2;
  float across = float(gl_VertexID % 2) * 2.0 - 1.0;
  float x = xAt(i);
  vec3 p = walkPoint(path, x);
  vec2 s = toScreen(p);
  vec2 a = toScreen(walkPoint(path, xAt(i - 1)));
  vec2 b = toScreen(walkPoint(path, xAt(i + 1)));
  vec2 dir = normalize(b - a + vec2(1e-5, 0.0));
  vec2 n = vec2(-dir.y, dir.x);

  float id = float(path);
  bool hero = isHero(path);
  float blur = hero ? 0.0 : clamp(abs(p.z) * 1.6 - 0.35, 0.0, 1.0);
  float width = ((hero ? 2.4 : 1.25) + blur * 3.5) * uDpr;

  float ax = abs(x) * uStretch;
  float speed = 0.45 + 0.6 * hash(id + 31.0);
  float period = 2.0 + 3.5 * hash(id + 57.0);
  float travel = fract((x * uStretch - uTime * speed) / period + hash(id + 13.0));
  float pulse = pow(travel, 16.0) * ramp(1.0, 0.985, travel) * (hero ? 1.0 : step(0.45, hash(id + 61.0)));

  float falloff = 0.25 + 0.75 * exp(-ax * 0.55);
  float energy = (hero ? 0.75 : 0.04 + 0.3 * pow(hash(id + 5.0), 3.0)) * falloff;
  energy += pulse * (hero ? 2.5 : 1.3) * (0.4 + 0.6 * falloff);
  energy *= 0.45 + 0.55 * ramp(0.0, 0.8, ax);
  energy *= 1.0 + 0.6 * exp(-max(length(s) - LENS, 0.0) * 10.0);

  vec2 dp = s - uPointer.xy;
  energy *= 1.0 + 2.0 * exp(-dot(dp, dp) * 8.0) * uPointer.z;
  energy += (hero ? 1.5 : 0.5) * exp(-sq((ax - uShock * 3.0) * 3.0)) * exp(-uShock * 1.2);

  float grow = clamp((uIntro - 0.1 - 0.3 * hash(id + 71.0)) / 0.6, 0.0, 1.0);
  float reveal = (1.0 - sq(1.0 - grow)) * (uReach * uStretch + 0.6) - 0.3;
  energy *= ramp(reveal, reveal - 0.3, ax);
  energy += (hero ? 2.0 : 0.6) * exp(-sq((ax - reveal + 0.25) * 6.0)) * (1.0 - grow) * step(0.001, grow);

  vec3 col = mix(walkColor(path, x), vec3(1.0, 1.0, 0.9), pulse * 0.45 + (hero ? 0.15 : 0.0));
  vColor = col * energy / (1.0 + blur * 4.0);
  vAcross = across;
  vSoft = blur;
  gl_Position = toClip(s + n * across * width / uUnit);
}
`

const LINE_FS = `${HEADER}
in float vAcross;
in vec3 vColor;
in float vSoft;
out vec4 o;
void main() {
  float d = min(abs(vAcross), 1.0);
  float a = exp(-d * d * mix(5.0, 2.5, vSoft)) * (1.0 - d * d);
  o = vec4(vColor * a * uGain, 0.0);
}
`

const SPARK_VS = `${HEADER}${WALK}
out vec3 vColor;
void main() {
  float id = float(gl_VertexID) + 3000.0;
  int path = int(hash(id) * float(PATHS)) % PATHS;
  float t = fract(hash(id + 400.0) + uTime * (0.015 + 0.03 * hash(id + 800.0)));
  float x = (t * 2.0 - 1.0) * uReach;
  vec3 p = walkPoint(path, x);
  float loose = step(0.55, hash(id + 1200.0));
  vec3 jitter = vec3(hash(id + 1600.0), hash(id + 2000.0), hash(id + 2400.0)) - 0.5;
  p += jitter * vec3(0.5, 0.7, 1.5) * loose;
  p.y += sin(uTime * 0.6 + id) * 0.03 * loose;
  vec2 s = toScreen(p);
  float twinkle = 0.55 + 0.45 * sin(uTime * (1.0 + 2.5 * hash(id + 2800.0)) + id * 3.0);
  float bokeh = loose * ramp(0.3, 1.0, abs(p.z));
  float size = mix(2.5 + 3.0 * hash(id + 3200.0), 16.0, bokeh);
  float life = ramp(0.0, 0.15, t) * ramp(1.0, 0.85, t) * ramp(0.3, 1.0, uIntro);
  vColor = mix(walkColor(path, x), vec3(1.0), 0.25) * twinkle * life * mix(1.1, 0.08, bokeh) * mix(1.0, 0.5, loose);
  gl_PointSize = size * uDpr;
  gl_Position = toClip(s);
}
`

const SPARK_FS = `${HEADER}
in vec3 vColor;
out vec4 o;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r = dot(d, d);
  o = vec4(vColor * exp(-r * 4.0) * max(1.0 - r, 0.0) * uGain, 0.0);
}
`

const QUAD_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`

const DOWN_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
in vec2 vUv;
out vec4 o;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 4.0;
  c += texture(uSrc, vUv + uTexel * vec2(-1, -1)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1, -1)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1, 1)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1, 1)).rgb;
  o = vec4(c / 8.0, 1.0);
}
`

const UP_FS = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
in vec2 vUv;
out vec4 o;
void main() {
  vec2 t = uTexel;
  vec3 c = texture(uSrc, vUv + vec2(-2, 0) * t).rgb + texture(uSrc, vUv + vec2(2, 0) * t).rgb;
  c += texture(uSrc, vUv + vec2(0, -2) * t).rgb + texture(uSrc, vUv + vec2(0, 2) * t).rgb;
  c += 2.0 * (texture(uSrc, vUv + vec2(-1, 1) * t).rgb + texture(uSrc, vUv + vec2(1, 1) * t).rgb);
  c += 2.0 * (texture(uSrc, vUv + vec2(-1, -1) * t).rgb + texture(uSrc, vUv + vec2(1, -1) * t).rgb);
  o = vec4(c / 12.0, 1.0);
}
`

const CUBE_FS = `${HEADER}
uniform mat3 uSpin;
uniform float uScale;
out vec4 o;

const float B = 0.165;
const float BEVEL = 0.012;

float sdCube(vec3 p) {
  vec3 q = abs(p) - B + BEVEL;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - BEVEL;
}

vec2 hitBox(vec3 ro, vec3 rd, float b) {
  vec3 inv = 1.0 / (rd + vec3(equal(rd, vec3(0.0))) * 1e-5);
  vec3 t0 = (-b - ro) * inv, t1 = (b - ro) * inv;
  vec3 lo = min(t0, t1), hi = max(t0, t1);
  return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}
float edgeDist(vec3 p, float b) {
  vec3 g = b - abs(p);
  return max(min(g.x, g.y), min(max(g.x, g.y), g.z));
}
vec3 faceNormal(vec3 p) {
  vec3 q = abs(p);
  return q.x > q.y && q.x > q.z ? vec3(sign(p.x), 0, 0) : (q.y > q.z ? vec3(0, sign(p.y), 0) : vec3(0, 0, sign(p.z)));
}

void main() {
  vec2 s = (gl_FragCoord.xy - uRes * 0.5) / uUnit;
  float on = ramp(0.0, 0.35, uIntro);
  float flash = exp(-uShock * 2.5);
  vec3 rimCol = tint(s.x);

  vec3 ro = uSpin * vec3(s / uScale, 1.0);
  vec3 rd = uSpin * vec3(0.0, 0.0, -1.0);
  float t = 0.6, dmin = 1e3, tmin = t;
  for (int i = 0; i < 40; i++) {
    float d = sdCube(ro + rd * t);
    if (d < dmin) { dmin = d; tmin = t; }
    if (d < 0.0003 || t > 1.4) break;
    t += max(d, 0.002);
  }
  float px = 1.0 / (uUnit * uScale);
  float cover = ramp(px * 1.2, 0.0, dmin);
  float outside = max(dmin, 0.0) * uScale;

  float ang = atan(s.y, s.x + 1e-5);
  float shimmer = 0.75 + 0.25 * sin(ang * 3.0 - uTime * 1.3) * sin(ang * 2.0 + uTime * 0.7);
  vec3 glow = rimCol * (1.8 * exp(-outside * 160.0) + 0.35 * exp(-outside * 28.0) + 0.08 * exp(-outside * 8.0)) * shimmer;
  glow *= (1.0 + 1.2 * flash) * on * ramp(0.75, 0.3, length(s));

  vec3 body = vec3(0.0);
  if (cover > 0.0) {
    vec3 p = ro + rd * tmin;
    vec3 fn = faceNormal(p);
    vec3 wn = transpose(uSpin) * fn;
    float e = edgeDist(p, B);
    vec3 L = normalize(vec3(-0.5, 0.85, 0.25));
    float key = max(dot(wn, L), 0.0);
    vec3 face = mix(vec3(0.04, 0.45, 0.08), vec3(0.5, 0.95, 0.12), key * key);
    float grad = clamp(0.5 + s.y * 2.2 - s.x, 0.0, 1.0);
    body = face * (0.015 + 0.22 * key * key * key) * (0.3 + 1.2 * grad * grad);

    vec3 back = p + rd * hitBox(p, rd, B).y;
    body += face * exp(-edgeDist(back, B) * 220.0) * 0.35;

    for (int k = 0; k < 2; k++) {
      float fk = float(k);
      float ib = B * (0.62 - 0.32 * fk);
      vec2 h = hitBox(p, rd, ib);
      float beat = 0.55 + 0.45 * sin(uTime * 1.6 - fk * 1.4);
      if (h.x < h.y) {
        vec3 ip = p + rd * h.x;
        vec3 iq = p + rd * h.y;
        float ik = max(dot(transpose(uSpin) * faceNormal(ip), L), 0.0);
        body += LIME * (exp(-edgeDist(ip, ib) * 300.0) * 0.9 + exp(-edgeDist(iq, ib) * 300.0) * 0.3) * beat;
        body += mix(LIME, vec3(0.75, 1.0, 0.35), fk * 0.6) * (0.08 + 0.6 * ik * ik) * (0.25 + fk * 2.2) * (0.8 + 0.2 * beat);
      }
    }
    float closest = length(cross(rd, p));
    body += LIME * 0.5 * exp(-closest * 16.0);

    float sweep = exp(-sq((s.x * 0.8 + s.y * 0.6 - (fract(uTime * 0.1) * 4.0 - 1.0)) * 12.0));
    body += vec3(0.6, 0.9, 0.6) * sweep * 0.12;

    float run = 0.65 + 0.35 * sin((p.x + p.y * 1.3 + p.z * 0.7) * 22.0 - uTime * 2.5);
    body += mix(face, vec3(0.8, 1.0, 0.6), 0.35) * (exp(-e * 300.0) * 1.8 * run + exp(-e * 45.0) * 0.08);
    body *= (1.0 + 0.8 * flash) * on;
  }
  o = vec4((body * cover + glow * (1.0 - cover)) * uGain, cover);
}
`

const COMPOSITE_FS = `${HEADER}
uniform sampler2D uScene;
uniform sampler2D uBloom;
in vec2 vUv;
out vec4 o;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

float grain(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 s = (px - uRes * 0.5) / uUnit;
  float r = length(s);
  float on = ramp(0.15, 0.8, uIntro);
  float flash = exp(-uShock * 2.5);

  vec4 scene = texture(uScene, vUv);
  vec3 c = scene.rgb / uGain;
  float cover = scene.a;
  vec3 bloom = texture(uBloom, vUv).rgb / uGain;
  c += bloom * mix(0.16, 0.05, cover);

  vec3 air = vec3(0.0);
  air += tint(s.x * 0.3) * 0.04 * exp(-length(s * vec2(0.3 * uStretch, 2.6)) * 2.0);
  air += tint(s.x) * 0.07 * exp(-r * 3.5);
  air += mix(tint(s.x), vec3(1.0), 0.3) * (0.25 + 0.6 * flash) * exp(-abs(s.y) * 120.0) * exp(-abs(s.x) * 1.6);
  c += air * on * (1.0 - cover);

  float v = px.y / uRes.y;
  float mask = ramp(0.02, 0.25, v) * ramp(1.0, 0.9, v);
  mask *= ramp(0.0, 0.14 * uRes.x, min(px.x, uRes.x - px.x));

  vec3 col = pow(aces(c * 1.15), vec3(1.0 / 2.2)) * mask;
  col = max(col + (grain(px + 17.0) - 0.5) / 255.0 * mask, 0.0);
  float a = max(max(col.r, col.g), max(col.b, cover));
  o = vec4(col, a);
}
`

export {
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
}
