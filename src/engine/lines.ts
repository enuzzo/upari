import {
  AdditiveBlending, BufferAttribute, BufferGeometry, InstancedBufferAttribute, InstancedBufferGeometry, LineSegments, Mesh,
  ShaderMaterial, Vector2, Vector3,
} from 'three';
import { lonLatToVec } from './astro';
import { hexToLinear } from './palettes';
import { liftGLSL, type EarthUniforms } from './earth';
import { getJson } from './fresh';

// Lines on the globe: the boundaries of the tectonic plates as ribbons of light that follow
// the relief, and the air routes as arcs that rise from one airport and come down on another.

/** Spreading, converging, sliding past: the three ways two plates meet. */
export const PLATE_COLORS = ['#ffb84d', '#ff5d73', '#7fd8ff'] as const;

export interface Plates {
  mesh: Mesh;
  material: ShaderMaterial;
  /** Kilometres of boundary of each kind. */
  km: [number, number, number];
}

export async function loadPlates(u: EarthUniforms): Promise<Plates> {
  const d = await getJson('earth/plates.json') as { km: [number, number, number]; steps: [number, number, number, number, number][] };
  const n = d.steps.length;
  const a = new Float32Array(n * 3), b = new Float32Array(n * 3), tint = new Float32Array(n * 3), uvA = new Float32Array(n * 2), uvB = new Float32Array(n * 2);
  const v = new Vector3();
  const colors = PLATE_COLORS.map((c) => hexToLinear(c));
  d.steps.forEach(([lon1, lat1, lon2, lat2, k], i) => {
    lonLatToVec(lon1 / 100, lat1 / 100, 1, v); a.set([v.x, v.y, v.z], i * 3);
    lonLatToVec(lon2 / 100, lat2 / 100, 1, v); b.set([v.x, v.y, v.z], i * 3);
    uvA.set([(lon1 / 100 + 180) / 360, (lat1 / 100 + 90) / 180], i * 2);
    uvB.set([(lon2 / 100 + 180) / 360, (lat2 / 100 + 90) / 180], i * 2);
    tint.set(colors[k], i * 3);
  });
  const geo = new InstancedBufferGeometry();
  // One quad per step: x runs along it, y across.
  geo.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  geo.setAttribute('a', new InstancedBufferAttribute(a, 3));
  geo.setAttribute('b', new InstancedBufferAttribute(b, 3));
  geo.setAttribute('uvA', new InstancedBufferAttribute(uvA, 2));
  geo.setAttribute('uvB', new InstancedBufferAttribute(uvB, 2));
  geo.setAttribute('tint', new InstancedBufferAttribute(tint, 3));
  geo.instanceCount = n;
  const material = new ShaderMaterial({
    uniforms: {
      uRelief: u.uRelief, uExag: u.uExag, uAtlasId: u.uAtlasId, uAtlasValues: u.uAtlasValues, uAtlasLift: { value: 0 },
      uAtlasYear: u.uAtlasYear, uAtlasYears: u.uAtlasYears, uAtlasRange: u.uAtlasRange,
      uOpacity: { value: 0 }, uWidth: { value: 2.2 }, uRes: { value: new Vector2(1, 1) }, uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${liftGLSL}
      attribute vec3 a, b, tint;
      attribute vec2 uvA, uvB;
      uniform vec2 uRes;
      uniform float uWidth;
      varying vec3 vColor;
      varying float vSide, vFace, vAlong;
      void main() {
        // The ribbon lies on the ground, wherever the relief has taken it.
        vec3 pa = a * (1.002 + liftAt(uvA)), pb = b * (1.002 + liftAt(uvB));
        vec4 ca = projectionMatrix * modelViewMatrix * vec4(pa, 1.0), cb = projectionMatrix * modelViewMatrix * vec4(pb, 1.0);
        vec2 dir = (cb.xy / cb.w - ca.xy / ca.w) * uRes;
        dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
        vec4 c = mix(ca, cb, position.x);
        c.xy += vec2(-dir.y, dir.x) * position.y * uWidth / uRes * c.w;
        gl_Position = c;
        vec3 p = mix(a, b, position.x);
        vFace = dot(normalize(p), normalize(cameraPosition - p));
        vSide = position.y;
        vAlong = position.x;
        vColor = tint;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vSide, vFace, vAlong;
      void main() {
        float edge = 1.0 - smoothstep(0.35, 1.0, abs(vSide));
        gl_FragColor = vec4(vColor * edge * smoothstep(0.0, 0.14, vFace) * uOpacity * 1.5, 1.0);
      }`,
    blending: AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
  });
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.visible = false;
  return { mesh, material, km: d.km };
}

export interface Airport { lon: number; lat: number; routes: number; iata: string; city: string; country: string }

export interface Airways {
  lines: LineSegments;
  material: ShaderMaterial;
  airports: Airport[];
  count: number;
  longest: { km: number; a: Airport; b: Airport };
  /** The longest route again, as a thread with a pulse that flies it: for when it is told alone. */
  far: { mesh: Mesh; material: ShaderMaterial };
  asOf: string;
}

/** Every route as a great-circle arc, the short hops first when the story draws them. */
export async function loadAirways(): Promise<Airways> {
  const d = await getJson('statistics/airways.json') as {
    asOf: string; count: number; routes: number[]; longest: { km: number; a: number; b: number };
    airports: [number, number, number, string, string, string][];
  };
  const airports: Airport[] = d.airports.map(([lon, lat, routes, iata, city, country]) => ({ lon, lat, routes, iata, city, country }));
  const vec = airports.map((p) => lonLatToVec(p.lon, p.lat, 1, new Vector3()));
  const pos: number[] = [], along: number[] = [], order: number[] = [];
  const p = new Vector3(), q = new Vector3();
  const at = (va: Vector3, vb: Vector3, w: number, t: number, out: Vector3) => {
    const s = Math.sin(w);
    out.copy(va).multiplyScalar(Math.sin((1 - t) * w) / s).addScaledVector(vb, Math.sin(t * w) / s);
    // Higher the farther it goes: a hop skims the ground, an ocean crossing climbs.
    return out.multiplyScalar(1.0015 + (0.004 + 0.085 * (w / Math.PI)) * Math.sin(Math.PI * t));
  };
  for (let i = 0; i < d.routes.length; i += 2) {
    const va = vec[d.routes[i]], vb = vec[d.routes[i + 1]];
    const w = Math.acos(Math.min(1, Math.max(-1, va.dot(vb))));
    if (w < 1e-3) continue;
    const n = Math.max(3, Math.min(28, Math.round(w * 22)));
    // The longest flights (a fifth of the way round the planet and more) are drawn last.
    const o = Math.min(1, w / 2.2);
    for (let k = 0; k < n; k++) {
      at(va, vb, w, k / n, p); at(va, vb, w, (k + 1) / n, q);
      pos.push(p.x, p.y, p.z, q.x, q.y, q.z);
      along.push(k / n, (k + 1) / n);
      order.push(o, o);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('along', new BufferAttribute(new Float32Array(along), 1));
  geo.setAttribute('order', new BufferAttribute(new Float32Array(order), 1));
  const material = new ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uClock: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float along, order;
      uniform float uClock;
      varying float vAlpha;
      varying float vLong;
      void main() {
        // Each route draws itself from one end to the other when its turn comes.
        float grown = clamp((uClock * 1.12 - order * 0.92) / 0.2, 0.0, 1.0);
        // Seen edge-on at the limb, hundreds of arcs pile up into a white rim: let them go there.
        float facing = dot(normalize(position), normalize(cameraPosition));
        vAlpha = step(along, grown) * (0.35 + 0.65 * sin(3.14159 * along)) * smoothstep(0.0, 0.45, facing);
        vLong = order;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying float vAlpha;
      varying float vLong;
      void main() {
        // Warm near the ground, cooler and brighter for the flights that cross oceans.
        vec3 c = mix(vec3(1.0, 0.62, 0.30), vec3(0.62, 0.84, 1.0), smoothstep(0.15, 0.8, vLong));
        gl_FragColor = vec4(c * vAlpha * uOpacity * mix(0.02, 0.11, vLong), 1.0);
      }`,
    blending: AdditiveBlending, depthWrite: false, depthTest: true, transparent: true,
  });
  const lines = new LineSegments(geo, material);
  lines.frustumCulled = false;
  lines.renderOrder = 4;
  lines.visible = false;
  const t: Threads = { a: [], b: [], km: [], info: [], tint: [] };
  const va = vec[d.longest.a], vb = vec[d.longest.b], w = Math.acos(Math.min(1, Math.max(-1, va.dot(vb))));
  for (let k = 0; k < 90; k++) {
    at(va, vb, w, k / 90, p); at(va, vb, w, (k + 1) / 90, q);
    t.a.push(p.x, p.y, p.z); t.b.push(q.x, q.y, q.z);
    t.km.push(w * 6371 * k / 90, w * 6371 * (k + 1) / 90);
    t.info.push(0, 0, 0);
    t.tint.push(1.0, 0.74, 0.40);
  }
  const far = threadMesh(t, 3, 5200, 1.25);
  far.mesh.renderOrder = 5;
  return { lines, material, far, airports, count: d.count, longest: { km: d.longest.km, a: airports[d.longest.a], b: airports[d.longest.b] }, asOf: d.asOf };
}

export interface Cable { id: string; name: string; km: number | null; year: number | null; planned: boolean; landings: number; lines: [number, number][][] }

export interface Cables {
  mesh: Mesh;
  material: ShaderMaterial;
  list: Cable[];
  /** Landing points: where the cables come ashore. */
  landings: [number, number][];
  retrieved: string;
}

/** Segments of thread: two ends, kilometres from the start of the line, and per line its year, index, seed and colour. */
interface Threads { a: number[]; b: number[]; km: number[]; info: number[]; tint: number[] }

/**
 * Threads of light with pulses running along them, from the start of each line to its end. Each
 * line appears in its year (`uYear`) with a flash; one can be singled out (`uFocus`), the rest dimmed.
 */
function threadMesh(t: Threads, width: number, spacing: number, gain = 1, flash = 2.5): { mesh: Mesh; material: ShaderMaterial } {
  const n = t.a.length / 3;
  const geo = new InstancedBufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  geo.setAttribute('a', new InstancedBufferAttribute(new Float32Array(t.a), 3));
  geo.setAttribute('b', new InstancedBufferAttribute(new Float32Array(t.b), 3));
  geo.setAttribute('km', new InstancedBufferAttribute(new Float32Array(t.km), 2));
  geo.setAttribute('info', new InstancedBufferAttribute(new Float32Array(t.info), 3));
  geo.setAttribute('tint', new InstancedBufferAttribute(new Float32Array(t.tint), 3));
  geo.instanceCount = n;
  const material = new ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0 }, uWidth: { value: width }, uRes: { value: new Vector2(1, 1) }, uTime: { value: 0 },
      uYear: { value: 3000 }, uFocus: { value: -1 }, uSpacing: { value: spacing }, uGain: { value: gain }, uFlash: { value: flash },
    },
    vertexShader: /* glsl */ `
      attribute vec3 a, b, tint, info;
      attribute vec2 km;
      uniform vec2 uRes;
      uniform float uWidth, uYear, uFocus;
      varying vec3 vColor;
      varying float vSide, vFace, vKm, vBorn, vSeed, vFocus;
      void main() {
        vec3 pa = a * 1.0016, pb = b * 1.0016;
        vec4 ca = projectionMatrix * modelViewMatrix * vec4(pa, 1.0), cb = projectionMatrix * modelViewMatrix * vec4(pb, 1.0);
        vec2 dir = (cb.xy / cb.w - ca.xy / ca.w) * uRes;
        dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
        vec4 c = mix(ca, cb, position.x);
        // The line singled out is drawn wider.
        float focus = uFocus < 0.0 ? 0.0 : abs(info.y - uFocus) < 0.5 ? 1.0 : -1.0;
        c.xy += vec2(-dir.y, dir.x) * position.y * uWidth * (focus > 0.5 ? 2.2 : 1.0) / uRes * c.w;
        gl_Position = c;
        vec3 p = mix(a, b, position.x);
        // Hidden behind the planet: a point lifted above the ground is seen a little past the limb.
        vFace = dot(normalize(p), normalize(cameraPosition - p)) + (length(p) - 1.0) * 1.6;
        vSide = position.y;
        vKm = mix(km.x, km.y, position.x);
        // Below 0 before its year, then a flash that settles.
        vBorn = uYear - info.x;
        vSeed = info.z;
        vFocus = focus;
        vColor = tint;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity, uTime, uSpacing, uGain, uFlash;
      varying vec3 vColor;
      varying float vSide, vFace, vKm, vBorn, vSeed, vFocus;
      void main() {
        if (vBorn < 0.0) discard;
        float edge = 1.0 - smoothstep(0.3, 1.0, abs(vSide));
        // Pulses of light running along the line, from its start to its end.
        float ph = fract(vKm / uSpacing - uTime * 0.22 + vSeed);
        float pulse = exp(-ph * 26.0) * 1.6;
        float flash = 1.0 + 3.0 * exp(-vBorn * uFlash);
        // Others dimmed when one is singled out; the one singled out keeps all its light.
        float dim = vFocus < -0.5 ? 0.3 : vFocus > 0.5 ? 1.0 / max(uGain, 0.2) : 1.0;
        vec3 col = (vColor * (0.32 + pulse) * flash + vec3(1.0, 0.9, 0.75) * pulse * 0.35) * dim * uGain;
        gl_FragColor = vec4(col * edge * smoothstep(0.0, 0.14, vFace) * uOpacity, 1.0);
      }`,
    blending: AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
  });
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.visible = false;
  return { mesh, material };
}

/**
 * The submarine cables as threads of light on the sea, with pulses running along them. Each
 * cable appears in the year it came into service (`uYear`); one can be singled out (`uFocus`).
 */
export async function loadCables(): Promise<Cables> {
  const d = await getJson('statistics/cables.json') as { retrieved: string; landings: [number, number][]; cables: (Cable & { color: string })[] };
  const t: Threads = { a: [], b: [], km: [], info: [], tint: [] };
  const p = new Vector3(), q = new Vector3();
  d.cables.forEach((c, index) => {
    const col = hexToLinear(c.color || '#7fd8ff');
    // Grey cables on TeleGeography's map are drawn in the colour of the sea's light instead.
    const grey = Math.abs(col[0] - col[1]) < 0.04 && Math.abs(col[1] - col[2]) < 0.04;
    const [r, g, bl] = grey ? [0.35, 0.75, 1.0] : col;
    const seed = (index * 0.61803) % 1;
    for (const line of c.lines) {
      let run = 0;
      for (let i = 0; i < line.length - 1; i++) {
        lonLatToVec(line[i][0], line[i][1], 1, p);
        lonLatToVec(line[i + 1][0], line[i + 1][1], 1, q);
        const w = Math.acos(Math.min(1, Math.max(-1, p.dot(q))));
        if (w < 1e-6 || w > 1.2) { continue; } // the jump across the date line is not a cable
        // Long straight stretches are cut so that the thread follows the curve of the sea.
        const n = Math.max(1, Math.ceil(w / 0.02));
        for (let k = 0; k < n; k++) {
          const t0 = k / n, t1 = (k + 1) / n;
          const s = Math.sin(w);
          const u = p.clone().multiplyScalar(Math.sin((1 - t0) * w) / s).addScaledVector(q, Math.sin(t0 * w) / s);
          const v = p.clone().multiplyScalar(Math.sin((1 - t1) * w) / s).addScaledVector(q, Math.sin(t1 * w) / s);
          t.a.push(u.x, u.y, u.z); t.b.push(v.x, v.y, v.z);
          t.km.push(run + w * t0 * 6371, run + w * t1 * 6371);
          t.info.push(c.planned ? 9999 : c.year ?? 1990, index, seed);
          t.tint.push(r, g, bl);
        }
        run += w * 6371;
      }
    }
  });
  const { mesh, material } = threadMesh(t, 2.0, 2600, 1.45);
  return { mesh, material, list: d.cables, landings: d.landings, retrieved: d.retrieved };
}

/** Why a state went into another's networks, as DCID codes it. */
export const STRIKE_COLORS = { spy: '#7fb8ff', disrupt: '#ffb84d', degrade: '#ff4d6a' } as const;

export interface Strike { year: number; from: number; to: number; objective: number; severity: number; name: string }

export interface Strikes {
  mesh: Mesh;
  material: ShaderMaterial;
  /** ISO code, Correlates of War code, label point. */
  states: { iso: string; cow: number; lon: number; lat: number }[];
  list: Strike[];
  retrieved: string;
}

/**
 * Cyber incidents between rival states as arcs that rise from the state that started each one
 * and come down on the state it hit, pulses running the same way. Each appears in its year;
 * incidents between the same two states fan out at slightly different heights.
 */
export async function loadStrikes(): Promise<Strikes> {
  const d = await getJson('statistics/cyberwar.json') as {
    retrieved: string; states: [string, number, number, number][]; incidents: [number, number, number, number, number, string][];
  };
  const states = d.states.map(([iso, cow, lon, lat]) => ({ iso, cow, lon, lat }));
  const vec = states.map((s) => lonLatToVec(s.lon, s.lat, 1, new Vector3()));
  const list: Strike[] = d.incidents.map(([year, from, to, objective, severity, name]) => ({ year, from, to, objective, severity, name }));
  const colors = {
    spy: hexToLinear(STRIKE_COLORS.spy), disrupt: hexToLinear(STRIKE_COLORS.disrupt), degrade: hexToLinear(STRIKE_COLORS.degrade),
  };
  const t: Threads = { a: [], b: [], km: [], info: [], tint: [] };
  const pairs = new Map<string, number>();
  const p = new Vector3(), q = new Vector3();
  list.forEach((s, index) => {
    const va = vec[s.from], vb = vec[s.to];
    const w = Math.acos(Math.min(1, Math.max(-1, va.dot(vb))));
    if (w < 1e-3) return;
    const key = s.from < s.to ? `${s.from}-${s.to}` : `${s.to}-${s.from}`;
    const k = pairs.get(key) ?? 0;
    pairs.set(key, k + 1);
    // Higher the farther; each further incident between the same two states a little higher still.
    const h = (0.01 + 0.1 * (w / Math.PI)) * (1 + 0.45 * Math.min(1, k / 40));
    const col = s.objective === 4 ? colors.degrade : s.objective === 1 ? colors.disrupt : colors.spy;
    const bright = 0.55 + 0.12 * Math.min(6, s.severity);
    const n = Math.max(8, Math.min(64, Math.round(w * 40)));
    const sw = Math.sin(w);
    const at = (f: number, out: Vector3) => out.copy(va).multiplyScalar(Math.sin((1 - f) * w) / sw)
      .addScaledVector(vb, Math.sin(f * w) / sw).multiplyScalar(1 + h * Math.sin(Math.PI * f));
    let run = 0;
    for (let i = 0; i < n; i++) {
      at(i / n, p); at((i + 1) / n, q);
      const len = p.distanceTo(q) * 6371;
      t.a.push(p.x, p.y, p.z); t.b.push(q.x, q.y, q.z);
      t.km.push(run, run + len);
      run += len;
      t.info.push(s.year, index, (index * 0.61803) % 1);
      t.tint.push(col[0] * bright, col[1] * bright, col[2] * bright);
    }
  });
  // Dozens of arcs share a path between the same two states: each alone is faint.
  const { mesh, material } = threadMesh(t, 1.7, 4200, 0.45);
  return { mesh, material, states, list, retrieved: d.retrieved };
}

/** One colour per good, in the order of trade.json: coffee, cocoa, wheat, oil, chips, phones. */
export const GOOD_COLORS = ['#d9a066', '#ff7a5c', '#ffe07a', '#9a7dff', '#5fe0ff', '#f4f4ff'] as const;

export interface Trade {
  mesh: Mesh;
  material: ShaderMaterial;
  year: number;
  /** All goods together, thousands of US dollars. */
  total: number;
  places: { iso: string; lon: number; lat: number }[];
  goods: { key: string; value: number; tonnes: number; routes: number; lead: [string, number][]; flows: [number, number, number, number][] }[];
  retrieved: string;
}

/**
 * The largest routes of six goods, from the country that sells to the country that buys: the
 * pulses run the way the goods go, brighter where more money moves. Each good is one value of
 * `info.y`, so one can be singled out.
 */
export async function loadTrade(): Promise<Trade> {
  const d = await getJson('statistics/trade.json') as {
    year: number; total: number; retrieved: string; places: [string, number, number][];
    goods: { key: string; value: number; tonnes: number; routes: number; lead: [string, number][]; flows: [number, number, number, number][] }[];
  };
  const places = d.places.map(([iso, lon, lat]) => ({ iso, lon, lat }));
  const vec = places.map((s) => lonLatToVec(s.lon, s.lat, 1, new Vector3()));
  const t: Threads = { a: [], b: [], km: [], info: [], tint: [] };
  const p = new Vector3(), q = new Vector3();
  d.goods.forEach((g, gi) => {
    const col = hexToLinear(GOOD_COLORS[gi]);
    const top = g.flows[0]?.[2] ?? 1;
    g.flows.forEach(([from, to, value], fi) => {
      const va = vec[from], vb = vec[to];
      const w = Math.acos(Math.min(1, Math.max(-1, va.dot(vb))));
      if (w < 1e-3) return;
      // Higher the farther; each good on its own layer, so two goods between the same countries part.
      const h = (0.012 + 0.11 * (w / Math.PI)) * (1 + 0.1 * gi);
      // Brightness by money, on a gentle logarithmic scale: the largest route of each good is the brightest.
      const bright = 0.35 + 0.85 * Math.max(0, 1 + Math.log10(value / top) / 2.2);
      const n = Math.max(8, Math.min(64, Math.round(w * 40)));
      const sw = Math.sin(w);
      const at = (f: number, out: Vector3) => out.copy(va).multiplyScalar(Math.sin((1 - f) * w) / sw)
        .addScaledVector(vb, Math.sin(f * w) / sw).multiplyScalar(1 + h * Math.sin(Math.PI * f));
      let run = 0;
      for (let i = 0; i < n; i++) {
        at(i / n, p); at((i + 1) / n, q);
        const len = p.distanceTo(q) * 6371;
        t.a.push(p.x, p.y, p.z); t.b.push(q.x, q.y, q.z);
        t.km.push(run, run + len);
        run += len;
        t.info.push(0, gi, (fi * 0.61803) % 1);
        t.tint.push(col[0] * bright, col[1] * bright, col[2] * bright);
      }
    });
  });
  const { mesh, material } = threadMesh(t, 1.5, 3000, 0.6, 0.12);
  return { mesh, material, year: d.year, total: d.total, places, goods: d.goods, retrieved: d.retrieved };
}

/** One colour per species, in the order of migrations.json. */
export const JOURNEY_COLORS = ['#e8f4ff', '#ffc46b', '#ff8a5c', '#5fd4ff', '#7dffb0', '#c9a7ff'] as const;

export interface Journeys {
  mesh: Mesh;
  material: ShaderMaterial;
  species: { key: string; animals: number; fixes: number; fact: { id: string; km: number; days?: number; hours?: number; from: [number, number]; to: [number, number]; date?: string } }[];
  days: number;
  retrieved: string;
}

/**
 * The journeys of tagged animals, each drawn from its first position on, the head of the line
 * where the animal is on the day the clock shows (`uYear`, in days since each track began).
 * Birds fly a little above the sea; whales, turtles and seals stay on it.
 */
export async function loadJourneys(): Promise<Journeys> {
  const d = await getJson('statistics/migrations.json') as {
    retrieved: string; days: number;
    species: (Journeys['species'][number] & { tracks: { id: string; pts: [number, number, number][] }[] })[];
  };
  const t: Threads = { a: [], b: [], km: [], info: [], tint: [] };
  const p = new Vector3(), q = new Vector3(), u = new Vector3(), v = new Vector3();
  const flying = new Set(['tern', 'hudsonian', 'bartailed']);
  d.species.forEach((sp, si) => {
    const col = hexToLinear(JOURNEY_COLORS[si % JOURNEY_COLORS.length]);
    const lift = flying.has(sp.key) ? 1.004 : 1.0;
    sp.tracks.forEach((tr, ti) => {
      const seed = ((si * 31 + ti) * 0.61803) % 1;
      let run = 0;
      for (let i = 0; i < tr.pts.length - 1; i++) {
        const [lon1, lat1, d1] = tr.pts[i], [lon2, lat2, d2] = tr.pts[i + 1];
        lonLatToVec(lon1, lat1, 1, p); lonLatToVec(lon2, lat2, 1, q);
        const w = Math.acos(Math.min(1, Math.max(-1, p.dot(q))));
        if (w < 1e-6) continue;
        // Long legs (an ocean crossed between two stopovers) follow the curve of the planet.
        const n = Math.max(1, Math.ceil(w / 0.03));
        const sw = Math.sin(w);
        for (let k = 0; k < n; k++) {
          const f0 = k / n, f1 = (k + 1) / n;
          u.copy(p).multiplyScalar(Math.sin((1 - f0) * w) / sw).addScaledVector(q, Math.sin(f0 * w) / sw).multiplyScalar(lift);
          v.copy(p).multiplyScalar(Math.sin((1 - f1) * w) / sw).addScaledVector(q, Math.sin(f1 * w) / sw).multiplyScalar(lift);
          t.a.push(u.x, u.y, u.z); t.b.push(v.x, v.y, v.z);
          t.km.push(run + w * f0 * 6371, run + w * f1 * 6371);
          t.info.push(d1 + (d2 - d1) * f1, si, seed);
          t.tint.push(col[0], col[1], col[2]);
        }
        run += w * 6371;
      }
    });
  });
  // The head glows for a couple of weeks of the journey behind it.
  const { mesh, material } = threadMesh(t, 1.3, 900, 0.55, 0.12);
  return { mesh, material, species: d.species.map(({ tracks: _t, ...rest }) => rest), days: d.days, retrieved: d.retrieved };
}
