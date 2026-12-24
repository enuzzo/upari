import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, MaxEquation, Mesh,
  OneFactor, Points, ShaderMaterial, Vector2, Vector3,
} from 'three';
import { DOT } from './pixel';
import { lonLatToVec } from './astro';
import { hexToLinear } from './palettes';
import { t } from '../i18n';
import { countryName } from '../i18n/regions';
import { dayShort, num, timeUtc } from '../i18n/format';
import { fresh } from './fresh';

// Things that happen in places: cyclones and their tracks, erupting volcanoes, icebergs,
// oil slicks, launch pads and fireballs. Each set is a cloud of glowing dots on the globe,
// revealed in the order of their time when the story replays them; the cursor reads them.

export type SpotId = 'cyclones' | 'volcanoes' | 'icebergs' | 'slicks' | 'launches' | 'launchyear' | 'fireballs' | 'dams' | 'glm' | 'conflicts' | 'plants' | 'scans';

export interface Spot {
  lon: number;
  lat: number;
  /** Diameter in CSS pixels. */
  size: number;
  color: string;
  /** Place in the replay, 0 (first) .. 1 (last). */
  order: number;
  /** Pulses with a ring: the current or the most important ones. */
  pulse?: boolean;
  /** Flash and fade (lightning): bright when it appears, then only a faint mark. */
  fade?: boolean;
  /** Oil on water: the colours of a thin film run around its own. */
  film?: boolean;
  /** A step of a track (its number): drawn as a small bead on a continuous line. */
  track?: number;
  /** What the cursor reads. */
  text: () => string;
  sub: () => string;
}

export interface SpotSet {
  id: SpotId;
  points: Points;
  material: ShaderMaterial;
  spots: Spot[];
  /** Raw file, for the stories (counts, the strongest, the next one). */
  data: any;
}

/** What a power plant burns or catches, in the order of the file: coal, gas, oil, nuclear, hydro, wind, solar, other. */
export const FUEL_COLORS = ['#ff6a4d', '#ffab5c', '#c79a78', '#c98bff', '#56b0ff', '#86f0d6', '#ffe36e', '#9ad17a'] as const;

/** A country's name from its two-letter code, in the language of the page. */
const region = (cc: string) => {
  try { return new Intl.DisplayNames([t.lang.locale], { type: 'region' }).of(cc) ?? cc; } catch { return cc; }
};

const kmh = (kt: number) => kt * 1.852;
const sqrt = Math.sqrt;

/** How each file becomes dots. */
const BUILD: Record<SpotId, (d: any) => Spot[]> = {
  cyclones(d) {
    const out: Spot[] = [];
    const times = d.list.flatMap((s: any) => s.track.map((p: any) => Date.parse(p[0])));
    const t0 = Math.min(...times), t1 = Math.max(...times);
    // From a breath of cyan to the magenta of the strongest storms.
    const color = (wind: number) => {
      const k = Math.min(1, Math.max(0, (wind - 30) / 110));
      return k < 0.5 ? (k < 0.2 ? '#7fe0ff' : '#b7a6ff') : k < 0.8 ? '#ff7ad9' : '#ff3fa4';
    };
    const name = (s: any) => () => s.name ? t.spots.cyclone(s.name) : t.spots.cycloneUnnamed;
    for (const [track, s] of d.list.entries()) {
      s.track.forEach((p: [string, number, number, number | null], i: number) => {
        const wind = p[3] ?? 25, last = i === s.track.length - 1;
        out.push({
          lon: p[2], lat: p[1], size: (last ? 16 : 5) + wind / (last ? 6 : 14), order: (Date.parse(p[0]) - t0) / Math.max(1, t1 - t0),
          color: color(wind), pulse: last, track, text: name(s),
          sub: () => t.spots.cycloneSub(num(kmh(wind)), dayShort(p[0])),
        });
      });
      // The forecast: a dotted road ahead of the storm, pale, drawn once the replay is over.
      let prev = s.track.at(-1) as [string, number, number, number | null] | undefined;
      for (const f of (s.forecast ?? []) as [string, number, number, number][]) {
        if (prev) {
          const steps = Math.max(1, Math.round(Math.hypot(f[1] - prev[1], (f[2] - prev[2]) * Math.cos((f[1] * Math.PI) / 180)) / 0.7));
          for (let k = 1; k < steps; k++) {
            const a = k / steps;
            out.push({
              lon: prev[2] + (f[2] - prev[2]) * a, lat: prev[1] + (f[1] - prev[1]) * a, size: 2.6, color: '#d9ecff', order: 1,
              text: name(s), sub: () => t.spots.cycloneAhead(dayShort(f[0])),
            });
          }
        }
        out.push({
          lon: f[2], lat: f[1], size: 4 + f[3] / 18, color: color(f[3]), order: 1,
          text: name(s), sub: () => t.spots.cycloneForecast(num(kmh(f[3])), dayShort(f[0])),
        });
        prev = f;
      }
    }
    return out;
  },
  volcanoes: (d) => d.list.map((v: any) => ({
    lon: v.lon, lat: v.lat, size: 14, color: '#ff6a2a', order: 0, pulse: true,
    text: () => v.name, sub: () => t.spots.eruption(String(v.since).slice(0, 4)),
  })),
  icebergs: (d) => d.list.map((b: any) => ({
    lon: b.lon, lat: b.lat, size: 5 + sqrt(b.km2) / 3, color: '#dff4ff', order: 0,
    text: () => t.spots.iceberg(b.name), sub: () => t.spots.icebergSub(num(b.km2), num(b.lengthNm * 1.852)),
  })),
  slicks(d) {
    const t0 = Date.parse(d.list[0]?.[3] ?? 0), t1 = Date.parse(d.list.at(-1)?.[3] ?? 0);
    return d.list.map((s: [number, number, number, string]) => ({
      lon: s[1], lat: s[0], size: 4 + sqrt(s[2]) * 1.5, film: true, color: s[2] > 10 ? '#d86fd0' : '#4fc3d9', order: (Date.parse(s[3]) - t0) / Math.max(1, t1 - t0),
      text: () => t.spots.slick(num(s[2], s[2] < 10 ? 1 : 0)), sub: () => t.spots.slickSub(dayShort(s[3])),
    }));
  },
  launches(d) {
    // One dot per pad: its next launch.
    const pads = new Map<string, any>();
    for (const l of d.launches) if (!pads.has(l.pad)) pads.set(l.pad, l);
    return [...pads.values()].map((l) => ({
      lon: l.lon, lat: l.lat, size: 13, color: '#fff1d6', order: 0, pulse: true,
      text: () => l.name, sub: () => t.spots.launch(dayShort(l.net), l.place || l.pad),
    }));
  },
  dams(d) {
    // Every dam of Global Dam Watch; those with a known year rise in the order they were built
    // (1900 on), those without one light up, dimmer, at the end.
    return d.list.map((x: [number, number, number, number, number]) => {
      const [lon, lat, year, cap, height] = x;
      return {
        lon, lat, size: 1.7 + Math.log10(1 + cap) * 1.9, color: !year ? '#46586c' : cap > 1000 ? '#6fd8ff' : '#6aa9cc',
        order: year ? Math.min(1, Math.max(0, (year - 1900) / 122)) : 1,
        text: () => (year ? t.spots.dam(year) : t.spots.damUndated),
        sub: () => t.spots.damSub(num(cap), height ? num(height) : null),
      };
    });
  },
  glm(d) {
    // The last half hour of lightning over the Americas, flash after flash.
    const span = Math.max(1, d.list.at(-1)?.[2] ?? 1800);
    return d.list.map(([lon, lat, s]: [number, number, number]) => ({
      lon, lat, size: 7, color: '#e8fbff', order: s / span, fade: true,
      text: () => t.spots.flash, sub: () => t.spots.flashSub(timeUtc(new Date(Date.parse(d.from) + s * 1000).toISOString())),
    }));
  },
  conflicts(d) {
    // The deaths of organised violence in the last full year, cell by cell (0.5°), lit in the
    // order of the first event of each cell. Colour by the kind of violence that killed most.
    const COL = ['#ff9f6b', '#d9b36c', '#ff5d73'];
    return d.cells.map(([lon, lat, deaths, type, events, first]: [number, number, number, number, number, number]) => ({
      lon, lat, size: 3 + Math.log10(1 + deaths) * 3.2, color: COL[type - 1], order: (first - 1) / 364,
      text: () => t.spots.conflict(num(deaths), d.latest), sub: () => t.spots.conflictSub(t.spots.violence[type - 1], num(events)),
    }));
  },
  plants(d) {
    // Every power plant of the census, lit fuel after fuel, the largest of each first.
    const names = new Map<number, [string, string]>(d.named.map(([i, name, country]: [number, string, string]) => [i, [name, country]]));
    const seen = new Array(d.fuels.length).fill(0);
    return d.list.map(([lon, lat, mw, f]: [number, number, number, number], i: number) => {
      const rank = seen[f]++ / Math.max(1, d.count[f]);
      const who = names.get(i);
      return {
        lon, lat, size: 2.1 + sqrt(mw) / 8.5, color: FUEL_COLORS[f], order: (f + 0.8 * rank) / d.fuels.length * 0.97,
        text: () => t.spots.plant(t.spots.fuels[f], num(mw)),
        sub: () => (who ? `${who[0]} · ${countryName(who[1], who[1])}` : t.spots.plantSub),
      };
    });
  },
  scans(d) {
    // Where the addresses that knocked on the sensors' doors are registered, city by city.
    const n = d.list.length;
    return d.list.map(([lon, lat, ips, , cc, city]: [number, number, number, number, string, string], i: number) => ({
      lon, lat, size: 3 + sqrt(ips) * 1.7, color: ips >= 20 ? '#f4ff8a' : ips >= 4 ? '#8dffb8' : '#4fd6a0',
      // In no order of time (the file has none): scattered, so the map fills like static.
      order: ((i * 7919) % n) / n * 0.95, pulse: ips >= 40,
      text: () => t.spots.scan(ips, num(ips)), sub: () => `${city ? `${city} · ` : ''}${region(cc)}`,
    }));
  },
  launchyear(d) {
    // Every launch of the last twelve months, flashing on its pad in the order they flew.
    const list = d.past as { lat: number; lon: number; name: string; net: string; place: string; pad: string }[];
    const t0 = Date.parse(list[0]?.net ?? '0'), t1 = Date.parse(list.at(-1)?.net ?? '0');
    return list.map((l) => ({
      lon: l.lon, lat: l.lat, size: 9, color: '#ffc98a', order: (Date.parse(l.net) - t0) / Math.max(1, t1 - t0),
      text: () => l.name, sub: () => t.spots.launch(dayShort(l.net), l.place || l.pad),
    }));
  },
  fireballs(d) {
    const n = d.list.length;
    return d.list.map((f: [string, number, number, number, number | null, number | null], i: number) => ({
      lon: f[2], lat: f[1], size: 4 + 4 * Math.log10(1 + f[3] * 20), color: f[3] > 1 ? '#fff3b0' : '#ffd27a', order: i / Math.max(1, n - 1), pulse: f[3] > 5,
      text: () => t.spots.fireball(num(f[3], f[3] < 1 ? 2 : 1)), sub: () => t.spots.fireballSub(dayShort(f[0].replace(' ', 'T') + 'Z'), f[4] == null ? null : num(f[4])),
    }));
  },
};

const FILES: Record<SpotId, string> = {
  cyclones: 'layers/cyclones.json', volcanoes: 'layers/volcanoes.json', icebergs: 'layers/icebergs.json',
  slicks: 'layers/slicks.json', launches: 'sky/launches.json', launchyear: 'sky/launches.json', fireballs: 'sky/fireballs.json',
  dams: 'statistics/dams.json', glm: 'layers/glm.json', conflicts: 'statistics/conflicts.json',
  plants: 'statistics/plants.json', scans: 'layers/scans.json',
};

function createSet(id: SpotId, spots: Spot[], data: any): SpotSet {
  const n = spots.length;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), attr = new Float32Array(n * 4);
  const v = new Vector3();
  spots.forEach((s, i) => {
    lonLatToVec(s.lon, s.lat, 1.001, v);
    pos.set([v.x, v.y, v.z], i * 3);
    col.set(hexToLinear(s.color), i * 3);
    // On a line the beads are small: the line says how strong the wind was.
    attr.set([s.track !== undefined && !s.pulse ? s.size * 0.34 : s.size, s.order, s.film ? 3 : s.fade ? 2 : s.pulse ? 1 : 0, Math.random()], i * 4);
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('tint', new BufferAttribute(col, 3));
  geo.setAttribute('spot', new BufferAttribute(attr, 4));
  const material = new ShaderMaterial({
    uniforms: { uClock: { value: 1 }, uTime: { value: 0 }, uOpacity: { value: 0 }, uPixelRatio: DOT, uBand: { value: new Vector2(0, 1) }, uBandK: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 tint;
      attribute vec4 spot; // size px, order 0..1, pulse (1), flash-and-fade (2) or film of oil (3), random
      uniform float uClock, uTime, uPixelRatio, uBandK;
      uniform vec2 uBand;
      varying vec3 vColor;
      varying float vAlpha, vPulse, vRing, vFresh, vFilm;
      void main() {
        float since = uClock - spot.y;
        vec3 toCam = normalize(cameraPosition - position);
        vAlpha = step(0.0, since) * smoothstep(0.0, 0.2, dot(normalize(position), toCam));
        vFresh = since >= 0.0 && uClock < 0.999 ? exp(-since * 40.0) : 0.0;
        // A flash: gone again in about half a second of the replay, a faint mark left behind.
        if (spot.z > 1.5 && spot.z < 2.5) vAlpha *= 0.1 + 0.9 * exp(-max(since, 0.0) * 36.0);
        // Outside the band a spot is a trace of itself; inside, a little larger.
        float inBand = step(uBand.x, spot.y) * step(spot.y, uBand.y);
        vAlpha *= mix(1.0, mix(0.06, 1.25, inBand), uBandK);
        vPulse = spot.z > 1.5 ? 0.0 : spot.z;
        vFilm = step(2.5, spot.z);
        vRing = vFilm > 0.5 ? spot.w : fract(uTime * 0.4 + spot.w);
        vColor = tint;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        // Closer, a little larger, never enormous.
        float zoom = clamp(2.6 / max(-mv.z, 0.2), 0.7, 2.2);
        gl_PointSize = vAlpha > 0.0 ? min(spot.x * zoom * (1.0 + vPulse * 1.6 + vFresh * 1.5) * mix(1.0, mix(0.8, 1.3, inBand), uBandK), 72.0) * uPixelRatio : 0.0;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vAlpha, vPulse, vRing, vFresh, vFilm;
      void main() {
        float grow = 1.0 + vPulse * 1.6 + vFresh * 1.5;
        float q = length(gl_PointCoord - 0.5) * 2.0;
        float core = exp(-pow(q * grow, 2.0) * 2.4);
        float ring = vPulse * exp(-pow((q - vRing * 0.9) / 0.05, 2.0)) * (1.0 - vRing) * 0.8;
        float edge = 1.0 - smoothstep(0.85, 1.0, q);
        if (vFilm > 0.5) {
          // An uneven patch, drawn out one way, with the rainbow of a film that thins towards its rim.
          vec2 p = gl_PointCoord - 0.5;
          float a = vRing * 6.2831853, c = cos(a), s = sin(a);
          p = vec2(c * p.x - s * p.y, (s * p.x + c * p.y) * 2.3) * 2.0;
          // Bent a little, as the current bends it.
          p.y += p.x * p.x * (vRing - 0.5) * 1.6;
          float d = length(p);
          vec3 rainbow = 0.5 + 0.5 * cos(6.2831853 * (d * 1.5 + vRing + vec3(0.0, 0.33, 0.67)));
          float patchy = exp(-d * d * 2.6) * edge * (1.0 + vFresh * 0.8);
          gl_FragColor = vec4(mix(vColor, vColor * 0.35 + rainbow * 0.8, 0.45) * patchy * vAlpha * uOpacity * 1.1, 1.0);
          return;
        }
        gl_FragColor = vec4(vColor * (core * 1.4 + ring + vFresh * exp(-q * q * 5.0)) * edge * vAlpha * uOpacity, 1.0);
      }`,
    // As for the earthquakes: max blending and no depth test (the facing test hides the far side).
    blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
    depthWrite: false, depthTest: false, transparent: true,
  });
  const points = new Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = 3;
  points.visible = false;
  if (spots.some((s) => s.track !== undefined)) points.add(createTracks(spots, material));
  return { id, points, material, spots, data };
}

/** The way each storm has come, as one smooth line: its colour and width follow the wind. */
function createTracks(spots: Spot[], dots: ShaderMaterial): Mesh {
  const a: number[] = [], b: number[] = [], tintA: number[] = [], tintB: number[] = [], step: number[] = [];
  const tracks = new Map<number, Spot[]>();
  for (const s of spots) if (s.track !== undefined) tracks.set(s.track, [...(tracks.get(s.track) ?? []), s]);
  for (const list of tracks.values()) {
    if (list.length < 2) continue;
    const curve = new CatmullRomCurve3(list.map((s) => lonLatToVec(s.lon, s.lat, 1, new Vector3())), false, 'centripetal');
    const colors = list.map((s) => hexToLinear(s.color)), n = list.length - 1, FINE = 6;
    // Width and colour are eased over the neighbouring steps, so they change without a jump.
    const soft = (k: number, of: (i: number) => number) => {
      let sum = 0, w = 0;
      for (let i = Math.max(0, Math.floor(k) - 2); i <= Math.min(n, Math.ceil(k) + 2); i++) { const g = Math.exp(-((i - k) ** 2) / 2); sum += of(i) * g; w += g; }
      return sum / w;
    };
    const width = (i: number) => (i === n && n > 0 ? list[n - 1].size : list[i].size) * 0.3;
    for (let i = 0; i < n * FINE; i++) {
      const k0 = i / FINE, k1 = (i + 1) / FINE;
      const p = curve.getPoint(k0 / n).normalize(), q = curve.getPoint(k1 / n).normalize();
      a.push(p.x, p.y, p.z); b.push(q.x, q.y, q.z);
      for (const c of [0, 1, 2]) { tintA.push(soft(k0, (j) => colors[j][c])); tintB.push(soft(k1, (j) => colors[j][c])); }
      const i0 = Math.floor(k0), order = list[i0].order + (list[i0 + 1].order - list[i0].order) * (k0 - i0);
      step.push(order, soft(k0, width), soft(k1, width));
    }
  }
  const geo = new InstancedBufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 2, 1, 3]);
  for (const [name, values] of Object.entries({ a, b, tintA, tintB, step })) geo.setAttribute(name, new InstancedBufferAttribute(new Float32Array(values), 3));
  geo.instanceCount = step.length / 3;
  const material = new ShaderMaterial({
    uniforms: { uClock: dots.uniforms.uClock, uOpacity: dots.uniforms.uOpacity, uRes: { value: new Vector2(1, 1) } },
    vertexShader: /* glsl */ `
      attribute vec3 a, b, tintA, tintB, step;
      uniform vec2 uRes;
      uniform float uClock;
      varying vec3 vColor;
      varying float vSide;
      void main() {
        vec4 ca = projectionMatrix * modelViewMatrix * vec4(a * 1.001, 1.0), cb = projectionMatrix * modelViewMatrix * vec4(b * 1.001, 1.0);
        vec2 dir = (cb.xy / cb.w - ca.xy / ca.w) * uRes;
        dir = length(dir) > 1e-4 ? normalize(dir) : vec2(1.0, 0.0);
        vec4 c = mix(ca, cb, position.x);
        float zoom = clamp(2.6 / max(c.w, 0.2), 0.7, 2.2);
        c.xy += vec2(-dir.y, dir.x) * position.y * mix(step.y, step.z, position.x) * 2.0 * zoom / uRes * c.w;
        gl_Position = c;
        vec3 p = mix(a, b, position.x);
        vSide = position.y;
        vColor = mix(tintA, tintB, position.x) * smoothstep(0.0, 0.2, dot(normalize(p), normalize(cameraPosition - p))) * smoothstep(-0.004, 0.004, uClock - step.x);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vSide;
      void main() {
        float x = abs(vSide);
        // A thin bright core in a soft glow.
        gl_FragColor = vec4(vColor * (exp(-x * x * 14.0) * 1.15 + exp(-x * x * 4.0) * 0.3) * (1.0 - smoothstep(0.85, 1.0, x)) * uOpacity, 1.0);
      }`,
    blending: CustomBlending, blendEquation: MaxEquation, blendSrc: OneFactor, blendDst: OneFactor,
    depthWrite: false, depthTest: false, transparent: true,
  });
  const mesh = new Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.onBeforeRender = () => { material.uniforms.uRes.value.set(innerWidth, innerHeight); };
  return mesh;
}

const cache = new Map<SpotId, Promise<SpotSet>>();

export function loadSpots(id: SpotId): Promise<SpotSet> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(fresh(FILES[id])).then((r) => { if (!r.ok) throw new Error(`${FILES[id]}: ${r.status}`); return r.json(); })
      .then((d) => createSet(id, BUILD[id](d), d));
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

/** The nearest dot already shown within `km` of a place. */
export function nearestSpot(set: SpotSet, lon: number, lat: number, km: number, clock = 1): Spot | null {
  const p = lonLatToVec(lon, lat), q = new Vector3();
  let best: Spot | null = null, bestDot = Math.cos(km / 6371);
  for (const s of set.spots) {
    if (s.order > clock || Math.abs(s.lat - lat) > km / 100) continue;
    const d = lonLatToVec(s.lon, s.lat, 1, q).dot(p);
    if (d > bestDot) { bestDot = d; best = s; }
  }
  return best;
}
