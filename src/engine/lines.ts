import {
  AdditiveBlending, BufferAttribute, BufferGeometry, InstancedBufferAttribute, InstancedBufferGeometry, LineSegments, Mesh,
  ShaderMaterial, Vector2, Vector3,
} from 'three';
import { lonLatToVec } from './astro';
import { hexToLinear } from './palettes';
import { liftGLSL, type EarthUniforms } from './earth';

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
  const d = await (await fetch('earth/plates.json')).json() as { km: [number, number, number]; steps: [number, number, number, number, number][] };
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
  asOf: string;
}

/** Every route as a great-circle arc, the short hops first when the story draws them. */
export async function loadAirways(): Promise<Airways> {
  const d = await (await fetch('statistics/airways.json')).json() as {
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
  return { lines, material, airports, count: d.count, longest: { km: d.longest.km, a: airports[d.longest.a], b: airports[d.longest.b] }, asOf: d.asOf };
}
