import { CANOPY, DECK, LED, LIFT, PERFORMER } from './dimensions'

const f = (value: number) => value.toFixed(3)
const vec3 = (x: number, y: number, z: number) => `vec3(${f(x)}, ${f(y)}, ${f(z)})`

/** Splat behaviours, stored in texel 0.w. Values are shared by the builders and the shader. */
export const KIND = {
  // Sorted, alpha-blended pass
  matte: 0,
  led: 1,
  logo: 2,
  figure: 3,
  bulb: 4,
  frame: 5,
  floor: 6,
  grass: 7,
  imag: 8,
  fascia: 9,
  body: 10,
  cloth: 11,
  arm: 12,
  // Additive, order-independent pass
  glow: 20,
  beam: 21,
  haze: 22,
  ember: 23,
  confetti: 24,
  aura: 25,
  faceGlow: 26,
  halo: 27,
  flame: 28,
  field: 29,
} as const

const common = /* glsl */ `
uniform highp sampler2D uData;
uniform vec2 uViewport;
uniform vec4 uFacing;
uniform float uTime, uMix, uGlow, uFrame, uEmbers, uConfetti, uRainbow, uTitle, uFigure, uBeat;
uniform int uSceneA, uSceneB;
uniform vec3 uWash, uAccent, uBeams;
attribute uint aIndex;
flat varying vec4 vColor;
flat varying float vCut;
varying vec2 vPos;

vec4 splatTexel(int k) {
  int i = int(aIndex);
  return texelFetch(uData, ivec2((i & 255) * 4 + k, i >> 8), 0);
}
float hash1(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), q = fract(p);
  q = q * q * (3.0 - 2.0 * q);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), q.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), q.x), q.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}
vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }

/** Moves only the depth-test position toward the eye, so the ground plane does not slice long flat splats. */
float depthPull = 0.0;

/**
 * EWA projection: Sigma' = J W Sigma W^T J^T, then an eigen-decomposition gives
 * the screen ellipse and the quad is expanded to at most 3 sqrt(lambda).
 * Sigma = R S S^T R^T is precomputed per splat when the buffers are built.
 */
void emitSplat(vec3 center, mat3 sigma, vec3 color, float opacity) {
  gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  vPos = vec2(0.0);
  vCut = 1.0;
  vColor = vec4(0.0);
  vec3 cam = (viewMatrix * vec4(center, 1.0)).xyz;
  float z = -cam.z;
  if (z < 0.15 || opacity < 0.004) return;

  mat3 W = mat3(viewMatrix);
  mat3 C = W * sigma * transpose(W);
  vec2 P = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  vec2 focal = P * uViewport * 0.5;
  // The affine approximation explodes far off-axis, so clamp the slope it uses.
  vec2 slope = clamp(cam.xy / z, -1.5 / P, 1.5 / P);
  vec3 jx = vec3(focal.x, 0.0, focal.x * slope.x) / z;
  vec3 jy = vec3(0.0, focal.y, focal.y * slope.y) / z;
  vec3 cx = C * jx, cy = C * jy;
  float a = dot(jx, cx), b = dot(jx, cy), d = dot(jy, cy);

  // Pixel-sized low-pass filter; opacity drops so sub-pixel splats keep their energy.
  float before = max(a * d - b * b, 0.0);
  a += 0.3; d += 0.3;
  opacity *= sqrt(before / (a * d - b * b));
  if (opacity < 0.004) return;

  float mid = 0.5 * (a + d);
  float spread = length(vec2(0.5 * (a - d), b));
  float l1 = mid + spread, l2 = max(mid - spread, 0.05);
  vec2 e1 = abs(b) < 1e-4 ? (a >= d ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) : normalize(vec2(b, l1 - a));
  // Stop where the splat falls under 1/250: faint splats get smaller quads.
  float cut = min(3.0, sqrt(2.0 * log(opacity / 0.004)));
  vec2 radius = min(sqrt(vec2(l1, l2)) * cut, uViewport.y * 1.5);
  vec4 clip = projectionMatrix * vec4(cam, 1.0);
  vec2 margin = 1.0 + 2.0 * radius.x / uViewport;
  if (any(greaterThan(abs(clip.xy / clip.w), margin))) return;

  vec2 offset = position.x * radius.x * e1 + position.y * radius.y * vec2(-e1.y, e1.x);
  gl_Position = clip;
  if (depthPull > 0.0) {
    vec4 pulled = projectionMatrix * vec4(cam * (1.0 - min(depthPull / length(cam), 0.7)), 1.0);
    gl_Position.z = pulled.z / pulled.w * clip.w;
  }
  gl_Position.xy += offset / uViewport * 2.0 * clip.w;
  vPos = position.xy * cut;
  vCut = exp(-0.5 * cut * cut);
  vColor = vec4(color, opacity);
}

/** Path length of the segment camera -> p inside a box, softened to a 0..1 visibility. */
float boxVisibility(vec3 p, vec3 center, vec3 halfSize, float softness) {
  vec3 ro = cameraPosition - center;
  vec3 rd = p - cameraPosition;
  vec3 inv = 1.0 / (rd + vec3(1e-5));
  vec3 t0 = (-halfSize - ro) * inv, t1 = (halfSize - ro) * inv;
  vec3 lo = min(t0, t1), hi = max(t0, t1);
  float enter = max(max(max(lo.x, lo.y), lo.z), 0.0);
  float leave = min(min(min(hi.x, hi.y), hi.z), 1.0);
  return 1.0 - smoothstep(0.0, softness, (leave - enter) * length(rd));
}
/** These passes do not write depth, so the opaque stage volumes are tested analytically. */
float stageVisibility(vec3 p) {
  return boxVisibility(p, ${vec3(0, LED.bottom + LED.height / 2, 0)}, ${vec3(LED.width / 2 - 0.2, LED.height / 2 - 0.1, LED.depth / 2 - 0.2)}, 1.2)
    * boxVisibility(p, ${vec3(0, CANOPY.bottom + 1.6, 0)}, ${vec3(CANOPY.width / 2 - 1.5, 1.0, CANOPY.depth / 2 - 1.5)}, 1.2);
}

/** Shared by the lamps and their halos so they chase together. type 0: canopy rim, 1: deck edge, 2: canopy underside. */
vec3 bulbColor(float phase, float type) {
  if (type > 1.5) return vec3(1.7, 1.6, 1.75) * (0.55 + 0.45 * uBeat);
  float chase = 0.55 + 0.45 * sin(uTime * 2.6 - phase * 75.4);
  vec3 plain = mix(vec3(1.0, 0.97, 0.9), uAccent, 0.45);
  if (type > 0.5) return mix(plain, uAccent, 0.3) * (0.6 + 0.9 * chase);
  // Runs of four lamps share a colour, as on the real rim (nest_226_0005).
  vec3 rainbow = hue(floor(phase * 33.0) * 0.143 - floor(uTime * 0.5) * 0.143) * 1.7 + 0.06;
  return mix(plain, rainbow, uRainbow) * (0.45 + 0.9 * chase);
}
`

const ledContent = /* glsl */ `
/** What the LED box plays. p is in scene units from the face centre, x to the viewer's right. */
vec3 ledScene(int scene, vec2 p, float halfWidth) {
  float t = uTime;
  float up = (p.y + ${f(LED.height / 2)}) / ${f(LED.height)};
  if (scene == 0) {
    // Dark wall, embers glowing along the bottom, red haze breathing behind the logotype.
    float smoke = fbm(p * 0.2 + vec2(t * 0.07, -t * 0.12));
    float floorGlow = exp(-up * 9.0) * pow(fbm(vec2(p.x * 0.35, up * 2.0 - t * 0.55)), 2.0) * 2.4;
    return vec3(0.007, 0.0025, 0.004) + vec3(0.2, 0.006, 0.012) * smoke * smoke * smoke * 0.8 + vec3(0.9, 0.05, 0.02) * floorGlow;
  }
  if (scene == 1) {
    // Liquid light: domain-warped ridges, brighter toward the bottom.
    vec2 q = p * vec2(0.13, 0.17);
    float warp = fbm(q + vec2(t * 0.05, -t * 0.035));
    float depth = fbm(q * 1.6 + warp * 2.2 - vec2(0.0, t * 0.06));
    float ridge = 1.0 - abs(2.0 * fbm(q * 1.9 + warp * 2.6 + vec2(-t * 0.05, t * 0.03)) - 1.0);
    float vein = pow(ridge, 15.0) * mix(1.5, 0.35, smoothstep(0.1, 0.85, up));
    return mix(vec3(0.002, 0.014, 0.075), vec3(0.02, 0.17, 0.75), smoothstep(0.3, 0.75, depth))
      + vec3(0.42, 0.85, 1.25) * vein;
  }
  if (scene == 2) {
    // Flames: rising noise eaten away with height, mapped through a black-body style ramp.
    float n = fbm(vec2(p.x * 0.3 + sin(up * 5.0 + t) * 0.12, up * 2.3 - t * 0.85));
    float tongues = noise(vec2(p.x * 0.75, up * 2.0 - t * 1.6));
    float heat = clamp(n * 1.75 + tongues * 0.28 - up * 1.05 - 0.22, 0.0, 1.0);
    return vec3(0.012, 0.004, 0.002) + vec3(1.35, 0.0, 0.0) * smoothstep(0.03, 0.5, heat)
      + vec3(0.0, 0.5, 0.0) * smoothstep(0.2, 1.0, heat) + vec3(0.25, 0.22, 0.12) * smoothstep(0.72, 1.0, heat);
  }
  if (scene == 3) {
    // Two strips of picture tiles; the lower strip leans and scrolls the other way.
    float upper = step(0.0, p.y);
    float x = upper > 0.5 ? p.x + t * 0.8 : p.x - t * 0.8 + p.y * 0.28;
    float wide = upper > 0.5 ? 1.8 : 2.6;
    float id = floor(x / wide), fx = fract(x / wide) - 0.5;
    float fy = upper > 0.5 ? (p.y - 3.4) / 5.0 : (p.y + 3.1) / 5.2;
    float inside = smoothstep(0.45, 0.4, abs(fx)) * smoothstep(0.5, 0.47, abs(fy));
    float r = hash2(vec2(id, upper * 7.0 + 3.0));
    vec3 tint = r < 0.42 ? vec3(0.42, 0.1, 1.25) : r < 0.62 ? vec3(1.3, 0.12, 0.75) : r < 0.8 ? vec3(0.08, 0.65, 1.3) : r < 0.92 ? vec3(0.9, 0.86, 1.05) : vec3(1.3, 0.42, 0.08);
    float art = 0.3 + 0.95 * fbm(vec2(fx * 3.0 + r * 40.0, fy * 3.0 + r * 17.0 + t * 0.12));
    return vec3(0.01, 0.006, 0.02) + tint * inside * art * (0.8 + 0.5 * step(0.8, hash2(vec2(id, floor(t * 1.25)))));
  }
  // Burst: dashed streaks flying out of a flare set right of centre.
  vec2 d = p - vec2(halfWidth * 0.2, -0.4);
  float r = length(d);
  float ray = (atan(d.y, d.x) / 6.28318 + 0.5) * 210.0;
  float id = floor(ray);
  float h = hash1(id + 3.0);
  float dash = fract(r * (0.1 + 0.2 * h) - t * (0.3 + 0.7 * h) + h * 9.0);
  float streak = smoothstep(0.5, 0.1, abs(fract(ray) - 0.5)) * pow(dash, 5.0) * step(0.3, h) * smoothstep(0.8, 3.5, r);
  float core = exp(-r * 1.5) * (1.5 + 0.8 * uBeat);
  float flare = exp(-abs(dot(d, normalize(vec2(1.0, 0.28)))) * 4.5) * exp(-r * 0.4) * 0.8;
  vec3 field = vec3(0.42, 0.005, 0.01) * (0.25 + 0.85 * fbm(p * 0.22 + t * 0.08)) * exp(-r * 0.028);
  return field + vec3(1.7, 0.36, 0.27) * streak * exp(-r * 0.03) * 1.5 + vec3(1.5, 0.75, 0.62) * (core + flare);
}
vec3 ledColor(vec2 p, float halfWidth) {
  vec3 c = ledScene(uSceneA, p, halfWidth);
  if (uMix > 0.0) {
    // The next look wipes outward from the middle, panel column by panel column.
    float wipe = smoothstep(0.0, 0.18, uMix * 1.18 - abs(floor(p.x / 1.5) * 1.5) / halfWidth * 0.98);
    c = mix(c, ledScene(uSceneB, p, halfWidth), wipe);
  }
  // Cabinet seams, with a pulse of light running through the grid on the beat.
  vec2 cell = abs(fract(p / vec2(3.0, 3.25) + 0.5) - 0.5) * vec2(3.0, 3.25);
  float seam = 1.0 - smoothstep(0.0, 0.13, min(cell.x, cell.y));
  float pulse = exp(-abs(length(p) - (1.0 - uBeat) * 24.0) * 0.55) * uBeat;
  return c * (1.0 - 0.45 * seam) + uWash * seam * (0.012 + 0.3 * pulse);
}
`

const stageMain = /* glsl */ `
vec3 octDecode(float packed) {
  vec2 e = vec2(floor(packed / 4096.0), mod(packed, 4096.0)) / 4095.0 * 2.0 - 1.0;
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}
const vec3 PERFORMER = ${vec3(PERFORMER.x, PERFORMER.y, PERFORMER.z)};

void main() {
  vec4 t0 = splatTexel(0), t1 = splatTexel(1), t2 = splatTexel(2), t3 = splatTexel(3);
  int kind = int(t0.w + 0.5);
  vec3 center = t0.xyz, color = t3.rgb;
  float opacity = t2.z, A = t2.w, B = t3.w;
  mat3 sigma = mat3(t1.x, t1.y, t1.z, t1.y, t1.w, t2.x, t1.z, t2.x, t2.y);

  if (kind == ${KIND.led} || kind == ${KIND.logo} || kind == ${KIND.figure}) {
    // One long and one short face are built, then turned 180 degrees to face the camera.
    // The swap happens while a face is edge-on, so it is never seen.
    float group = kind == ${KIND.led} ? t3.g : B;
    if (group >= 0.0) {
      float side = group < 0.5 ? uFacing.x : uFacing.y;
      if ((group < 0.5 ? uFacing.z : uFacing.w) < 0.5) opacity = 0.0;
      center.xz *= side;
      sigma[0][1] *= side; sigma[1][0] *= side; sigma[1][2] *= side; sigma[2][1] *= side;
    }
    if (kind == ${KIND.led}) {
      color = ledColor(vec2(A, B), t3.r);
    } else if (kind == ${KIND.logo}) {
      opacity *= smoothstep(A * 0.7, A * 0.7 + 0.3, uTitle);
      float heat = 0.8 + 0.25 * noise(center.xy * 0.8 + uTime * 0.9) + 0.25 * uBeat;
      color = mix(vec3(1.5, 0.028, 0.018), vec3(1.75, 0.13, 0.04), noise(center.xy * 0.35 - uTime * 0.25)) * heat;
    } else {
      // Live feed of the performer, tinted by the wash. Always on the side screens, LED box only in its scene.
      if (group >= 0.0) opacity *= uFigure;
      color *= mix(uAccent, vec3(1.0), 0.25);
    }
  } else if (kind == ${KIND.bulb}) {
    color = bulbColor(A, B) * 1.3;
  } else if (kind == ${KIND.frame}) {
    float lick = noise(vec2(dot(center, vec3(0.7, 0.9, 0.8)), uTime * 2.4));
    color = mix(vec3(1.0), uAccent, 0.35) * uFrame * 1.15 + uWash * (0.3 + 1.2 * lick * lick) * uGlow;
  } else if (kind == ${KIND.floor}) {
    // Polished floor: projected light patterns, the lift's spotlight pool, and a grazing sheen.
    vec3 view = normalize(cameraPosition - center);
    float n = fbm(center.xz * 0.24 + vec2(uTime * 0.09, -uTime * 0.06));
    float web = pow(1.0 - abs(2.0 * n - 1.0), 9.0);
    vec2 cell = abs(fract(center.xz / 3.0) - 0.5);
    float grid = smoothstep(0.44, 0.5, max(cell.x, cell.y));
    float inner = step(center.y, ${f(DECK.height - 0.1)});
    float under = exp(-dot(center.xz * vec2(0.045, 0.075), center.xz * vec2(0.045, 0.075)));
    float graze = pow(1.0 - clamp(view.y, 0.0, 1.0), 4.0);
    color = color * (0.4 + 0.6 * A) + uWash * (0.008 + 0.05 * under * uGlow + inner * (0.2 * web + 0.03 * grid) * uGlow)
      + uAccent * (inner * web * web * 0.12 + graze * (0.012 + 0.05 * n));
    float pool = length(center.xz - PERFORMER.xz) / 3.6;
    color += vec3(1.0, 0.96, 0.9) * exp(-pow(pool, 4.0)) * (0.1 + 0.12 * A);
    // Contact shadow under the feet.
    vec2 feet = (center.xz - PERFORMER.xz) * vec2(1.0, 1.5);
    color *= 1.0 - 0.8 * exp(-dot(feet, feet) * 7.0) * step(${f(DECK.height + 0.1)}, center.y);
  } else if (kind == ${KIND.grass}) {
    center.x += sin(uTime * 1.3 + center.x * 0.7 + center.z * 0.4) * 0.05 * A;
    float sweep = pow(0.5 + 0.5 * sin(center.x * 0.16 + center.z * 0.21 - uTime * 0.6 + B * 0.8), 3.0);
    float nearDeck = 1.0 - smoothstep(0.0, 6.0, max(abs(center.x) - ${f(DECK.width / 2)}, abs(center.z) - ${f(DECK.depth / 2)}));
    color = color * (0.26 + 0.55 * A) + uWash * (0.004 + (0.03 * nearDeck + 0.045 * sweep) * A * uGlow) + uAccent * nearDeck * A * 0.016;
  } else if (kind == ${KIND.imag}) {
    vec2 p = vec2(A, B);
    float n = fbm(p * 0.22 + vec2(0.0, -uTime * 0.12));
    color = uWash * (0.02 + 0.4 * n * n + 0.1 * exp(-dot(p, p) * 0.018)) + uAccent * 0.06 * smoothstep(2.0, 10.0, p.y);
  } else if (kind == ${KIND.fascia}) {
    // Light spilling down the slats from the lamp line above (nest_226_0001).
    float streak = 0.45 + 0.55 * hash1(floor(B * 1.6));
    color = color + mix(uAccent, uWash, 0.5) * exp(-A * 1.9) * streak * (0.2 + 0.15 * uBeat);
  } else if (kind >= ${KIND.body}) {
    vec3 n = octDecode(A);
    float glint = step(2.0, B);
    float flex = B - 2.0 * glint;
    float h = center.y / 1.8;
    if (kind == ${KIND.cloth}) center.xz += flex * vec2(0.05 * sin(uTime * 2.1 + center.y * 7.0 + center.x * 9.0), 0.035 * sin(uTime * 1.7 + center.x * 8.0));
    if (kind == ${KIND.arm}) center += flex * vec3(0.02 * sin(uTime * 1.1), 0.07 * sin(uTime * 1.1 + 0.4), 0.03 * cos(uTime * 0.9));
    center.x += sin(uTime * 0.8) * 0.035 * h * sqrt(h);
    center += PERFORMER;
    vec3 view = normalize(cameraPosition - center);
    float facing = dot(n, view);
    if (kind == ${KIND.cloth}) { n *= sign(facing); facing = abs(facing); }
    // Front-top follow spot, and rim light from the rig behind.
    float key = max(dot(n, normalize(vec3(0.12, 0.8, 0.6))), 0.0);
    float rim = pow(1.0 - clamp(facing, 0.0, 1.0), 2.0);
    color = color * (vec3(1.0, 0.97, 0.92) * (0.04 + 0.62 * key) + uWash * 0.2)
      + mix(uAccent, vec3(1.0), 0.3) * rim * (0.3 + 0.85 * abs(n.x) + 0.5 * max(n.y, 0.0)) * (kind == ${KIND.cloth} ? 0.6 : 1.3);
    color += glint * vec3(2.4, 2.5, 2.7) * pow(0.5 + 0.5 * sin(uTime * 3.0 + center.x * 210.0 + center.y * 170.0), 12.0);
    if (facing < -0.15) opacity = 0.0;
    opacity *= stageVisibility(center) * boxVisibility(center, ${vec3(0, DECK.height + LIFT.height / 2, LIFT.z)}, ${vec3(LIFT.half, LIFT.height / 2 - 0.02, LIFT.half)}, 0.1);
  } else {
    color = color * 0.35 + uWash * A * (0.1 + 0.16 * uGlow);
  }
  if (kind < ${KIND.body}) {
    // A little lit air between the camera and the dark structure.
    color += uWash * 0.006 * (1.0 - exp(-distance(cameraPosition, center) * 0.014));
  }
  emitSplat(center, sigma, color, opacity);
}
`

const fxMain = /* glsl */ `
void main() {
  vec4 t0 = splatTexel(0), t1 = splatTexel(1), t2 = splatTexel(2), t3 = splatTexel(3);
  int kind = int(t0.w + 0.5);
  vec3 center = t0.xyz, dir = t1.xyz, color = t3.rgb;
  float along = t1.w, sigmaLong = t2.x, sigmaWide = t2.y, opacity = t2.z, phase = t2.w, param = t3.w;
  float nearFade = 1.0;

  if (kind == ${KIND.beam}) {
    // color.r: group, color.g: distance along the beam 0..1, color.b: accent share. param: sway.
    float pan = sin(uTime * 0.55 + phase) * param;
    dir.xz = mat2(cos(pan), sin(pan), -sin(pan), cos(pan)) * dir.xz;
    dir.y *= 1.0 + 0.3 * sin(uTime * 0.41 + phase * 1.3);
    dir = normalize(dir);
    center += dir * along;
    float strength = color.r < 0.5 ? uBeams.x : color.r < 1.5 ? uBeams.y : uBeams.z;
    float chop = 0.72 + 0.28 * sin(uTime * 1.9 + phase * 2.0);
    color = mix(vec3(1.0), mix(uAccent, uWash, 0.45), color.b) * strength * chop * (1.0 + 0.35 * uBeat);
  } else if (kind == ${KIND.haze}) {
    center += vec3(sin(uTime * 0.07 + phase) * 2.6, sin(uTime * 0.05 + phase * 2.0) * 0.5, cos(uTime * 0.06 + phase) * 2.0);
    color = mix(uWash, uAccent, 0.18 * color.r) * (0.55 + 0.45 * uGlow);
    nearFade = smoothstep(sigmaWide * 1.1, sigmaWide * 2.8, distance(cameraPosition, center));
  } else if (kind == ${KIND.ember}) {
    float life = fract(phase + uTime * param);
    center += vec3(sin(uTime * 0.6 + phase * 40.0) * 1.3, life * 26.0, cos(uTime * 0.5 + phase * 31.0) * 1.3);
    opacity *= uEmbers * smoothstep(0.0, 0.08, life) * smoothstep(1.0, 0.45, life) * (0.45 + 0.55 * sin(uTime * 7.0 + phase * 300.0));
    color = mix(uWash, uAccent, color.r) * 3.0;
  } else if (kind == ${KIND.confetti}) {
    float life = fract(phase - uTime * param);
    center += vec3(sin(uTime * 0.9 + phase * 50.0) * 1.6, life * 30.0, cos(uTime * 0.8 + phase * 37.0) * 1.6);
    float spin = uTime * 3.0 + phase * 90.0;
    dir = vec3(cos(spin), sin(spin * 0.7), sin(spin));
    opacity *= uConfetti * smoothstep(0.0, 0.1, life) * (0.35 + 0.65 * abs(sin(spin * 1.3)));
  } else if (kind == ${KIND.aura}) {
    // Always on the far side of the figure, so it reads as a silhouette from every seat.
    center = ${vec3(PERFORMER.x, PERFORMER.y, PERFORMER.z)} + center + normalize(vec3(${f(PERFORMER.x)}, ${f(PERFORMER.y + 1)}, ${f(PERFORMER.z)}) - cameraPosition) * along;
    // The streak stays level with the horizon whichever side it is seen from.
    if (param > 0.5) dir = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
    color = mix(uAccent, uWash, color.r) * (0.85 + 0.3 * uBeat);
  } else if (kind == ${KIND.faceGlow}) {
    color = mix(uWash, uAccent, color.r * 0.4) * uGlow;
  } else if (kind == ${KIND.halo}) {
    color = bulbColor(phase, param);
  } else if (kind == ${KIND.flame}) {
    float lick = noise(vec2(phase * 57.0, uTime * 2.2 + phase * 9.0));
    center.y += param * lick * 0.9;
    color = mix(uWash, uAccent, lick * 0.6) * lick * lick * 2.6 * uGlow;
  } else if (kind == ${KIND.field}) {
    color = uWash * (0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 0.35 + phase), 2.0)) * uGlow;
    nearFade = smoothstep(2.5, 11.0, distance(cameraPosition, center));
  } else {
    color = mix(color, color * uAccent, param);
  }

  mat3 sigma = mat3(sigmaWide * sigmaWide) + (sigmaLong * sigmaLong - sigmaWide * sigmaWide) * outerProduct(dir, dir);
  nearFade *= smoothstep(0.8, 3.0, distance(cameraPosition, center));
  opacity *= nearFade * stageVisibility(center);
  depthPull = 2.5 * max(sigmaLong, sigmaWide);
  emitSplat(center, sigma, color, opacity);
}
`

export const stageVertexShader = common + ledContent + stageMain
export const fxVertexShader = common + fxMain

/** Premultiplied output. Tone mapping only runs when drawing straight to the canvas. */
export const fragmentShader = /* glsl */ `
flat varying vec4 vColor;
flat varying float vCut;
varying vec2 vPos;
void main() {
  float weight = max(exp(-0.5 * dot(vPos, vPos)) - vCut, 0.0);
  // Opacity may exceed 1 on solid surfaces, which flattens the top of the Gaussian.
  float alpha = min(weight * vColor.a, 1.0);
  gl_FragColor = vec4(vColor.rgb, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #ifdef ADDITIVE
    gl_FragColor = vec4(gl_FragColor.rgb * alpha, 0.0);
  #else
    gl_FragColor = vec4(gl_FragColor.rgb * alpha, alpha);
  #endif
}
`
