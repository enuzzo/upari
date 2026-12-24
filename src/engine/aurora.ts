import {
  BufferAttribute, CustomBlending, DoubleSide, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  ShaderMaterial, Vector3, ZeroFactor,
} from 'three';
import { lonLatToVec } from './astro';
import { noiseGLSL } from './glsl';

// The aurora as thin curtains of light hanging where NOAA's OVATION model forecasts it for the next
// half hour. Where and how bright come from the data: every point of every curtain takes its light
// from the forecast right there, so a quiet place stays dark, a quiet day has a few faint arcs and a
// storm a wide, bright band. What the forecast does not say is the shape inside the band, and that
// comes from photographs taken from the space station: several separate arcs, each a sheet a few
// kilometres thick, folded at every scale from a thousand kilometres to thirty, with dark sky between.
// - The folds are trochoids (sideways and along the arc at once), which bunch up and curl over
//   like cloth instead of waving like a flag. They travel slowly.
// - Where a fold turns edge-on we look through more of the sheet and it brightens: most of the
//   vertical rays are just that, the finer ones are noise along the arc, the same at every height
//   because the particles fall along the field lines.
// - Every ray ends at its own height: a sharp lower edge near 100 km with a thin pink fringe
//   (nitrogen), the green of oxygen at 557.7 nm fading upwards, and above 200 km the faint red of
//   oxygen at 630 nm, dissolving in the sky. Heights share the atmosphere's 1.6 thickening.
// - A sheet seen from straight above has no width: a soft line along its foot takes over there.
// - A very faint, patchy veil fills the band, the diffuse aurora between the arcs.
// Light is laid with a "screen" blend: it adds, but many curtains in a row can never pile up
// into white. Only the night side shows them, and the planet hides the far side.
// The ribbon idea (upright tube strips with a vertical fade and seamless noise along the ring)
// comes from the CodePen "[Three.js] Aurora ribbons" (see THIRD_PARTY_NOTICES.md); the code is ours.

const R_EARTH_KM = 6371, THICK = 1.6;
const LOW_KM = 92, HIGH_KM = 430;
const radius = (km: number) => 1 + (km * THICK) / R_EARTH_KM;
const N = 360, LAT0 = 44, NLAT = 46;
/** Arcs in each hemisphere, and the distance between two points along one. */
const ARCS = 22, STEP_KM = 5;

const shared = /* glsl */ `
  uniform float uTime, uOpacity;
  uniform vec3 uSun;
  // 5% is where the legend starts, 50% where it ends.
  float brightness(float p) { return pow(clamp((p - 0.05) / 0.85, 0.0, 1.0), 0.62); }
  // Light and how much of the light already there it takes over, never all of it.
  vec4 lay(vec3 light) {
    vec3 e = 1.0 - exp(-max(light, 0.0));
    return vec4(e * 0.36, max(e.r, max(e.g, e.b)) * 0.62);
  }
  float nightAt(vec3 p) { return 1.0 - smoothstep(-0.16, 0.06, dot(normalize(p), uSun)); }`;

// Where the sheet stands beside its smooth path: x along, y across, in thousands of km like s.
const foldGLSL = /* glsl */ `
  attribute vec3 along;  // direction of the path, on the ground
  attribute vec4 arc;    // place along the arc (thousands of km), chance of aurora, seed, 0 foot / 1 top
  attribute float fade;  // the arc's own weight, thinning out at its two ends
  // Light that changes slowly along the arc: broad patches (x) and bundles of rays (y).
  vec2 patchwork(float s, float seed) {
    float z = seed * 3.0;
    return vec2(vnoise(vec3(s * 4.0, z, uTime * 0.03)) * 0.65 + vnoise(vec3(s * 11.0, z, uTime * 0.05 + 7.0)) * 0.35,
                vnoise(vec3(s * 38.0, z, uTime * 0.08 + 3.0)));
  }
  // How bright the arc is here; nothing by day, or below the horizon even at the top of the curtain.
  float lit() {
    float seen = smoothstep(0.0, 0.05, dot(position, normalize(cameraPosition)) + 0.52 - 1.0 / max(length(cameraPosition), 1.0));
    return seen * brightness(arc.y) * fade * nightAt(position) * uOpacity;
  }
  const vec4 AWAY = vec4(2.0, 2.0, 2.0, 1.0);
  // The large folds are nearly the same in neighbouring arcs, which keeps them side by side; the
  // small ones are each arc's own, and from far away they would only be a tremor in the line.
  vec2 fold(float s, float seed, float near) {
    float t = uTime;
    // Calm stretches and curled ones follow one another.
    float wild = 0.5 + 0.5 * sin(s * 1.7 + seed * 0.3 + 1.6 * sin(s * 0.71 + seed * 0.2) + t * 0.011);
    float fine = 0.5 + 0.5 * sin(s * 4.3 + seed * 2.7 + 1.8 * sin(s * 1.9 + seed * 3.0) - t * 0.023);
    float a = s * 4.7 + seed * 0.16 + 1.7 * sin(s * 2.1 + seed * 0.1) + t * 0.018;
    float b = s * 13.0 + seed * 0.4 + 2.1 * sin(s * 4.3 + seed * 0.3) - t * 0.04;
    float e = s * 27.0 + seed * 5.3 + 2.0 * sin(s * 8.9 + seed * 1.7) + t * 0.06;
    float c = s * 66.0 + seed * 3.7 + 1.9 * sin(s * 19.0 + seed * 4.0) - t * 0.09;
    float d = s * 150.0 + seed * 9.1 + 1.6 * sin(s * 47.0 + seed * 6.0) + t * 0.15;
    return vec2(0.3 * cos(a), sin(a)) * (0.05 + 0.07 * wild)
         + vec2(0.6 * cos(b), sin(b)) * (0.006 + 0.046 * wild * wild)
         + vec2(0.6 * cos(e), sin(e)) * (0.003 + 0.02 * fine * fine) * (0.35 + 0.65 * near)
         + vec2(cos(c), sin(c)) * (0.001 + 0.006 * wild * fine) * near
         + vec2(cos(d), sin(d)) * 0.0014 * (0.3 + fine) * near;
  }
  const float KKM = 1000.0 / ${R_EARTH_KM.toFixed(1)};
  // The point of the sheet on the unit sphere, the way it faces there and how much the fold gathers
  // it (0 at the tip of a curl).
  float gather;
  void sheet(float shift, float detail, out vec3 dir, out vec3 face) {
    vec3 side = cross(position, along);
    float near = detail * (1.0 - smoothstep(0.35, 1.0, distance(cameraPosition, position)));
    vec2 f = fold(arc.x, arc.z, near), g = (fold(arc.x + 0.001, arc.z, near) - f) / 0.001;
    vec3 run = along * (1.0 + g.x) + side * g.y;
    face = cross(position, run);
    gather = length(face);
    face /= max(gather, 1e-4);
    dir = normalize(position + (along * f.x + side * f.y) * KKM + face * shift * KKM);
  }`;

/** read(lon, lat) → probability of seeing an aurora there, 0..1 for 0..50% (the OVATION grid). */
export function createAuroraCurtains(read: (lon: number, lat: number) => number) {
  const pos: number[] = [], alongs: number[] = [], arcs: number[] = [], fades: number[] = [], index: number[] = [];
  const veilPos: number[] = [], veilAttr: number[] = [], veilIndex: number[] = [];
  const v = new Vector3(), a = new Vector3(), b = new Vector3();
  // The same curtains every time for the same forecast.
  let seed = 20261224;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  for (const sign of [1, -1]) {
    // The forecast of this hemisphere, one value per degree, softened: the grid is coarse and in
    // whole per cents, and its steps would show as cuts in the light.
    const raw = new Float32Array(N * NLAT), mid = new Float32Array(N * NLAT), field = new Float32Array(N * NLAT);
    for (let y = 0; y < NLAT; y++) for (let x = 0; x < N; x++) raw[y * N + x] = read(x - 180, sign * (LAT0 + y)) || 0;
    const blur = (src: Float32Array, dst: Float32Array, reach: number, sigma: number, wide: boolean) => {
      for (let y = 0; y < NLAT; y++) for (let x = 0; x < N; x++) {
        let sum = 0, m = 0;
        for (let k = -reach; k <= reach; k++) {
          const yy = wide ? y : Math.min(NLAT - 1, Math.max(0, y + k)), xx = wide ? (x + k + N) % N : x;
          const g = Math.exp(-(k * k) / (2 * sigma * sigma));
          sum += src[yy * N + xx] * g; m += g;
        }
        dst[y * N + x] = sum / m;
      }
    };
    blur(raw, mid, 8, 3.2, true);
    blur(mid, field, 3, 1.1, false);
    const chance = (lon: number, lat: number) => {
      const x = (((lon + 180) % N) + N) % N, y = Math.min(NLAT - 1.001, Math.max(0, Math.abs(lat) - LAT0));
      const x0 = Math.floor(x) % N, x1 = (x0 + 1) % N, y0 = Math.floor(y), tx = x - Math.floor(x), ty = y - y0;
      return (field[y0 * N + x0] * (1 - tx) + field[y0 * N + x1] * tx) * (1 - ty) + (field[(y0 + 1) * N + x0] * (1 - tx) + field[(y0 + 1) * N + x1] * tx) * ty;
    };
    // The middle of the band and its width at every degree of longitude.
    const ring = Array.from({ length: N }, (_, x) => {
      let w = 0, m = 0, q = 0;
      for (let y = 0; y < NLAT; y++) { const p = raw[y * N + x] ** 2, l = LAT0 + y; w += p; m += l * p; q += l * l * p; }
      const lat = w > 1e-4 ? m / w : 67;
      return { lat, w: Math.min(6, Math.max(1.6, w > 1e-4 ? Math.sqrt(Math.max(0, q / w - lat * lat)) * 1.5 : 2)) };
    });
    const soft = ring.map((_, i) => {
      let lat = 0, w = 0, m = 0;
      for (let k = -24; k <= 24; k++) { const r = ring[(i + k + N) % N], g = Math.exp(-(k * k) / 200); lat += r.lat * g; w += r.w * g; m += g; }
      return { lat: lat / m, w: w / m };
    });
    const band = (lon: number) => {
      const x = (((lon + 180) % N) + N) % N, i = Math.floor(x) % N, j = (i + 1) % N, k = x - Math.floor(x);
      return { lat: soft[i].lat * (1 - k) + soft[j].lat * k, w: soft[i].w * (1 - k) + soft[j].w * k };
    };

    // The arcs: each covers a part of the oval, starts and ends in the dark, and wanders across the
    // band on its way, so that they come together and part instead of running like tracks.
    for (let n = 0; n < ARCS; n++) {
      const start = (n * 137.508 + random() * 30) % 360, span = 70 + random() * 110, own = random() * 6;
      const offset = ((n * 0.618034) % 1) * 2 - 1, lean = (random() - 0.5) * 0.6, weight = 0.5 + 0.5 * random();
      const path: { p: Vector3; s: number; c: number; f: number }[] = [];
      let lon = start, s = 0;
      while (lon < start + span) {
        const k = (lon - start) / span, r = band(lon);
        const u = offset + lean * (k - 0.5) + 0.12 * Math.sin(k * 9 + own) + 0.05 * Math.sin(k * 23 + own * 2);
        const lat = Math.min(86, r.lat + u * r.w * 1.3);
        const ends = Math.min(1, k / 0.16) * Math.min(1, (1 - k) / 0.16);
        path.push({ p: lonLatToVec(lon, lat * sign, 1, new Vector3()), s: start * 0.0416 + s, c: chance(lon, lat), f: weight * ends * ends * (3 - 2 * ends) });
        lon += STEP_KM / (111.2 * Math.max(0.07, Math.cos((lat * Math.PI) / 180)));
        s += STEP_KM / 1000;
      }
      let last = -1;
      path.forEach((q, i) => {
        // Nothing to draw where nothing is forecast.
        if (q.c < 0.045) { last = -1; return; }
        a.subVectors(path[Math.min(path.length - 1, i + 2)].p, path[Math.max(0, i - 2)].p);
        a.addScaledVector(q.p, -a.dot(q.p)).normalize();
        const at = pos.length / 3;
        for (const top of [0, 1]) { pos.push(q.p.x, q.p.y, q.p.z); alongs.push(a.x, a.y, a.z); arcs.push(q.s, q.c, own, top); fades.push(q.f); }
        if (last >= 0) index.push(last, at, last + 1, at, at + 1, last + 1);
        last = at;
      });
    }

    // The veil: the band itself, light and patchy.
    const ACROSS = 15, first = veilPos.length / 3, turns = N / 2;
    for (let i = 0; i <= turns; i++) {
      const lon = -180 + i * 2, r = band(lon);
      for (let k = 0; k < ACROSS; k++) {
        const u = (k / (ACROSS - 1)) * 2 - 1, lat = Math.min(88, r.lat + u * r.w * 2.4);
        lonLatToVec(lon, lat * sign, radius(112), v);
        veilPos.push(v.x, v.y, v.z);
        veilAttr.push(chance(lon, lat), u);
      }
    }
    for (let i = 0; i < turns; i++) for (let k = 0; k < ACROSS - 1; k++) {
      const p = first + i * ACROSS + k, q = p + ACROSS;
      veilIndex.push(p, q, p + 1, q, q + 1, p + 1);
    }
  }

  const uniforms = { uTime: { value: 0 }, uOpacity: { value: 0 }, uSun: { value: new Vector3(1, 0, 0) } };
  const light = {
    uniforms, depthWrite: false, transparent: true, side: DoubleSide,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  } as const;
  const strips = {
    position: new BufferAttribute(new Float32Array(pos), 3), along: new BufferAttribute(new Float32Array(alongs), 3),
    arc: new BufferAttribute(new Float32Array(arcs), 4), fade: new BufferAttribute(new Float32Array(fades), 1),
  };
  const strip = (copies: number) => {
    const g = new InstancedBufferGeometry();
    for (const [k, attribute] of Object.entries(strips)) g.setAttribute(k, attribute);
    g.setIndex(index);
    g.instanceCount = copies;
    return g;
  };

  // Each sheet is drawn three times a few kilometres apart: a thickness, which softens the edge
  // of every fold.
  const material = new ShaderMaterial({
    ...light,
    vertexShader: /* glsl */ `
      ${noiseGLSL}
      ${shared}
      ${foldGLSL}
      varying vec4 vArc; varying vec3 vWorld; varying vec3 vFace; varying float vLight; varying vec2 vPatch;
      void main() {
        vArc = arc; vWorld = vFace = position; vPatch = vec2(0.0);
        vLight = lit();
        if (vLight < 0.002) { gl_Position = AWAY; return; }
        vec3 dir, face;
        sheet(float(gl_InstanceID - 1) * 0.0032, 1.0, dir, face);
        vec3 p = dir * (1.0 + mix(${LOW_KM.toFixed(1)}, ${HIGH_KM.toFixed(1)}, arc.w) * ${(THICK / R_EARTH_KM).toFixed(8)});
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        vFace = face;
        // A sheet passing right by the camera would be a wall of light: it thins out before.
        vLight *= smoothstep(0.012, 0.07, distance(cameraPosition, world.xyz));
        vPatch = patchwork(arc.x + uTime * 0.0012, arc.z);
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      ${shared}
      varying vec4 vArc; varying vec3 vWorld; varying vec3 vFace; varying float vLight; varying vec2 vPatch;
      float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      // Rays: noise along the arc, changing slowly, that turns into its mean before it gets finer
      // than the pixels.
      float ray(float s, float width, float per, float z) {
        vec2 p = vec2(s * per, z), i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float v = mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
        return mix(v, 0.5, smoothstep(0.25, 0.8, width * per));
      }
      void main() {
        if (vLight < 0.002) discard;
        float s = vArc.x, w = fwidth(s);
        float km = mix(${LOW_KM.toFixed(1)}, ${HIGH_KM.toFixed(1)}, vArc.w);
        float drift = s + uTime * 0.0012, own = floor(vArc.z * 50.0) * 7.0;
        float patches = vPatch.x, broad = vPatch.y;
        float thin = ray(drift, w, 120.0, own + uTime * 0.11) * 0.6 + ray(drift, w, 300.0, own + 3.5 + uTime * 0.15) * 0.4;
        float glow = 0.12 + 1.15 * smoothstep(0.28, 0.78, patches);
        float rays = 0.35 + 1.1 * smoothstep(0.2, 0.85, broad * 0.55 + thin * 0.45);
        // Height above the lower edge, which is not a ruled line either.
        float x = km - 97.0 - 7.0 * broad;
        float tall = 10.0 + 44.0 * smoothstep(0.3, 0.85, patches * 0.45 + broad * 0.3 + thin * 0.25);
        float foot = smoothstep(-3.0, 7.0, x), up = max(x, 0.0);
        float green = foot * exp(-up / tall);
        float red = smoothstep(25.0, 135.0, x) * exp(-max(x - 95.0, 0.0) / 60.0) * (1.0 - smoothstep(${(HIGH_KM - 110).toFixed(1)}, ${HIGH_KM.toFixed(1)}, km));
        float violet = smoothstep(10.0, 60.0, x) * exp(-max(x - 40.0, 0.0) / 45.0);
        float fringe = foot * exp(-up * up / 60.0) * smoothstep(0.45, 0.9, vLight);
        // Looking along the sheet there is more of it to look through; exactly along it, the foot takes over.
        float c = clamp(abs(dot(normalize(cameraPosition - vWorld), normalize(vFace))), 0.0, 1.0);
        float depth = 1.3 / (c + 0.3) * smoothstep(0.0, 0.55, c);
        // Oxygen takes almost two minutes to give its red: up there the rays have blurred away.
        float green_ = vLight * glow * depth, soft = vLight * (0.25 + 0.75 * glow) * 0.9 / (c + 0.5);
        vec3 col = vec3(0.03, 1.0, 0.22) * green * rays * green_
          + vec3(0.60, 0.02, 0.09) * red * soft * 0.068
          + vec3(0.26, 0.05, 0.60) * violet * soft * (0.4 + 0.6 * rays) * 0.07
          + vec3(0.75, 0.10, 0.42) * fringe * green_ * 0.3;
        gl_FragColor = lay(col * 0.8);
      }`,
  });
  const mesh = new Mesh(strip(3), material);

  // The line of light along the foot of each sheet, for the views from above.
  const line = new Mesh(strip(1), new ShaderMaterial({
    ...light,
    vertexShader: /* glsl */ `
      ${noiseGLSL}
      ${shared}
      ${foldGLSL}
      varying vec3 vLine; varying float vLight;
      void main() {
        vLine = vec3(0.0); vLight = lit();
        if (vLight < 0.002) { gl_Position = AWAY; return; }
        vec3 dir, face;
        sheet(0.0, 0.0, dir, face);
        vec3 p = dir * ${radius(108).toFixed(6)};
        // Never thinner than about a pixel and a half, dimmer instead.
        float px = distance(cameraPosition, p) * 2.0 / (projectionMatrix[1][1] * 900.0);
        float half_ = 60.0 / ${R_EARTH_KM.toFixed(1)}, wide = max(half_, px * 4.0);
        p += face * (arc.w * 2.0 - 1.0) * wide;
        vLine = vec3(patchwork(arc.x + uTime * 0.0012, arc.z), arc.w * 2.0 - 1.0);
        float above = clamp(dot(normalize(cameraPosition - p), dir), 0.0, 1.0);
        vLight *= smoothstep(0.1, 0.9, above) * smoothstep(0.25, 0.9, gather) * mix(1.0, half_ / wide, 0.5);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${shared}
      varying vec3 vLine; varying float vLight;
      void main() {
        float y = vLine.z, across = (0.48 * exp(-y * y * 20.0) + 0.3 * exp(-y * y * 4.0)) * (1.0 - smoothstep(0.6, 1.0, abs(y)));
        float I = vLight * (0.05 + 1.3 * smoothstep(0.3, 0.75, vLine.x)) * across;
        gl_FragColor = lay(vec3(0.03, 1.0, 0.22) * I * 1.15);
      }`,
  }));

  const veilGeo = new InstancedBufferGeometry();
  veilGeo.setAttribute('position', new BufferAttribute(new Float32Array(veilPos), 3));
  veilGeo.setAttribute('aur', new BufferAttribute(new Float32Array(veilAttr), 2));
  veilGeo.setIndex(veilIndex);
  veilGeo.instanceCount = 1;
  const veil = new Mesh(veilGeo, new ShaderMaterial({
    ...light,
    vertexShader: /* glsl */ `
      attribute vec2 aur; // chance of aurora, across the band (-1 .. 1)
      varying vec2 vAur; varying vec3 vPos;
      void main() { vAur = aur; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      ${noiseGLSL}
      ${shared}
      varying vec2 vAur; varying vec3 vPos;
      void main() {
        float base = brightness(vAur.x) * (1.0 - smoothstep(0.6, 1.0, abs(vAur.y))) * nightAt(vPos) * uOpacity;
        // Seen along its edge the thin shell would end in a line.
        base *= smoothstep(0.02, 0.4, abs(dot(normalize(cameraPosition - vPos), normalize(vPos))));
        if (base < 0.004) discard;
        // Wisps, drawn out by a slower noise under them.
        vec3 drift = vec3(0.0, uTime * 0.012, 0.0);
        float bend = vnoise(vPos * 9.0 + drift) * 5.0;
        float n = vnoise(vPos * 24.0 + vec3(bend, -bend, bend * 0.5)) * 0.6 + vnoise(vPos * 58.0 + vec3(-bend, bend, bend) * 1.8) * 0.4;
        float I = base * (0.06 + 0.94 * smoothstep(0.35, 0.8, n));
        gl_FragColor = lay(vec3(0.02, 1.0, 0.25) * I * 0.11);
      }`,
  }));
  for (const m of [mesh, line, veil]) { m.frustumCulled = false; m.renderOrder = 4; }
  mesh.add(line, veil);
  mesh.visible = false;
  return { mesh, material };
}
