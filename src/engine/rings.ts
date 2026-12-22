import {
  AdditiveBlending, BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector2, Vector3,
} from 'three';

// The fever of the air, drawn around the planet that has it: every year since 1940 is a ring of
// light, one turn from January to December. The farther from the Earth, the warmer the day was
// against the average of 1991–2020 for the same day of the year; the scale is linear and the
// colours are symmetric around that average. The first to wind a year of temperatures into a
// spiral was Ed Hawkins (University of Reading, 2016); the drawing and the data here are ours
// and ERA5's.

/** Distance from the centre of the Earth of the 1991–2020 average, and of one degree more. */
const BASE = 1.62, PER_DEGREE = 0.27;
/** Days in a step of the line: the noise of single days would read as a saw. */
const STEP = 5;

/** How far out a day runs that is so much warmer than the average (planet radii). */
export const ringRadius = (anomaly: number) => BASE + anomaly * PER_DEGREE;

export interface TemperatureYears { years: Record<string, (number | null)[]>; clim: number[] }

export interface Rings {
  mesh: Mesh;
  material: ShaderMaterial;
  first: number;
  last: number;
  /** Where the average of 1991–2020 runs, on the side facing this longitude (planet radii). */
  base: number;
}

export function createRings(d: TemperatureYears): Rings {
  const years = Object.keys(d.years).map(Number).sort((a, b) => a - b);
  const first = years[0], last = years[years.length - 1];
  // One point every few days: the mean of those days against the mean of the same days.
  const points: { at: number; anomaly: number }[] = [];
  for (const y of years) {
    const days = d.years[y];
    for (let k = 0; k + STEP <= 365; k += STEP) {
      let s = 0, n = 0;
      for (let i = k; i < k + STEP; i++) { const v = days[i]; if (v != null) { s += v - d.clim[i]; n++; } }
      if (n) points.push({ at: y + (k + STEP / 2) / 365, anomaly: s / n });
    }
  }
  const place = (at: number, anomaly: number, v: Vector3) => {
    const a = (at % 1) * Math.PI * 2, r = ringRadius(anomaly);
    return v.set(Math.cos(a) * r, 0, -Math.sin(a) * r);
  };
  const span = last + 1 - first;
  const segs: { a: Vector3; b: Vector3; t: number; anomaly: number; kind: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1], q = points[i];
    if (q.at - p.at > (STEP * 2.5) / 365) continue; // a gap in the record stays a gap
    segs.push({ a: place(p.at, p.anomaly, new Vector3()), b: place(q.at, q.anomaly, new Vector3()), t: (q.at - first) / span, anomaly: (p.anomaly + q.anomaly) / 2, kind: 0 });
  }
  // The average itself: a dashed circle.
  for (let i = 0; i < 180; i += 2) segs.push({ a: place(i / 180, 0, new Vector3()), b: place((i + 1) / 180, 0, new Vector3()), t: 0, anomaly: 0, kind: 1 });

  const n = segs.length;
  const a = new Float32Array(n * 3), b = new Float32Array(n * 3), info = new Float32Array(n * 3);
  segs.forEach((s, i) => { a.set(s.a.toArray(), i * 3); b.set(s.b.toArray(), i * 3); info.set([s.t, s.anomaly, s.kind], i * 3); });
  const geo = new InstancedBufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  geo.setAttribute('a', new InstancedBufferAttribute(a, 3));
  geo.setAttribute('b', new InstancedBufferAttribute(b, 3));
  geo.setAttribute('info', new InstancedBufferAttribute(info, 3));
  geo.instanceCount = n;
  const material = new ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uHead: { value: 1 }, uYears: { value: span }, uMine: { value: -1 }, uRes: { value: new Vector2(1, 1) } },
    vertexShader: /* glsl */ `
      attribute vec3 a, b, info;
      uniform vec2 uRes;
      uniform float uHead, uYears, uMine;
      varying float vSide, vAge, vAnomaly, vKind, vHot, vMine;
      void main() {
        vMine = uMine >= 0.0 && info.z < 0.5 && abs(floor(info.x * uYears - 0.001) - uMine) < 0.5 ? 1.0 : 0.0;
        vec4 ca = projectionMatrix * modelViewMatrix * vec4(a, 1.0), cb = projectionMatrix * modelViewMatrix * vec4(b, 1.0);
        vec2 dir = (cb.xy / cb.w - ca.xy / ca.w) * uRes;
        dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
        // Years since this stretch was drawn: the pen glows, then the line thins into the bundle.
        vAge = info.z > 0.5 ? 0.0 : (uHead - info.x) * uYears;
        vHot = info.z > 0.5 ? 0.0 : exp(-max(vAge, 0.0) * 0.9);
        float width = info.z > 0.5 ? 1.1 : 1.1 + 1.6 * vHot + 1.5 * smoothstep(0.3, 1.3, info.y) + 1.6 * vMine;
        vec4 c = mix(ca, cb, position.x);
        c.xy += vec2(-dir.y, dir.x) * position.y * (width + 1.0) / uRes * c.w;
        gl_Position = c;
        vSide = position.y * (width + 1.0) / width;
        vAnomaly = info.y;
        vKind = info.z;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity, uMine;
      varying float vSide, vAge, vAnomaly, vKind, vHot, vMine;
      void main() {
        if (vAge < 0.0) discard;
        float edge = 1.0 - smoothstep(0.55, 1.1, abs(vSide));
        // Symmetric around the average: 1.5 degrees colder is as blue as 1.5 warmer is red.
        float k = clamp(vAnomaly / 1.5, -1.0, 1.0);
        vec3 cold = mix(vec3(0.62, 0.70, 0.78), vec3(0.03, 0.22, 0.95), sqrt(max(-k, 0.0)));
        vec3 warm = mix(vec3(0.62, 0.70, 0.78), vec3(1.0, 0.10, 0.02), sqrt(max(k, 0.0)));
        vec3 col = k < 0.0 ? cold : warm;
        float light = 0.34 + 0.4 * max(-k, 0.0) + 2.2 * smoothstep(0.15, 0.9, k) + 2.8 * vHot;
        if (uMine >= 0.0) light *= 0.4;
        if (vMine > 0.5) { col = vec3(0.62, 0.93, 1.0); light = 1.5; }
        if (vKind > 0.5) { col = vec3(1.0, 0.92, 0.78); light = 0.5; }
        gl_FragColor = vec4(col * light * edge * uOpacity, 1.0);
      }`,
    blending: AdditiveBlending, depthWrite: false, transparent: true,
  });
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.visible = false;
  return { mesh, material, first, last, base: BASE };
}
