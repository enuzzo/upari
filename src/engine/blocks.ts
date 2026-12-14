import {
  AmbientLight, BufferGeometry, DirectionalLight, Float32BufferAttribute, Group, Mesh, MeshDepthMaterial,
  MeshStandardMaterial, RGBADepthPacking, ShadowMaterial, ShapeUtils, SphereGeometry, Vector2, Vector3,
  type IUniform, type WebGLProgramParametersWithUniforms,
} from 'three';
import { lonLatToVec } from './astro';
import type { Country } from '../story/geo';

// Countries raised as solids: a real prism for every country, its cap curved with the planet and
// its walls straight, lit by the key light and casting real shadows on the sea and on the
// neighbours. The height of each country is read on the GPU from the same table of values the
// globe uses to colour the countries, so the years run without rebuilding anything.

/** Planet radii, the full height of the scale (the cap of a country at the top of its scale). */
export const BLOCK_LIFT = 0.1;
/** The plinth every country with a value stands on, as a share of the full height. */
export const BLOCK_BASE = 0.025;

const DEG = Math.PI / 180;

/** The uniforms the blocks share with the globe's atlas (same objects: they move together). */
export interface BlockUniforms {
  uAtlasValues: IUniform; uAtlasYear: IUniform; uAtlasYears: IUniform; uAtlasRange: IUniform;
  uAtlasPalette: IUniform; uAtlasHover: IUniform; uAtlasId: IUniform;
}

const vertexChunk = /* glsl */ `
attribute float aSlot;
attribute float aTop;
uniform sampler2D uAtlasValues;
uniform float uAtlasYear;
uniform float uAtlasYears;
uniform vec3 uAtlasRange;     // min, max, curve
uniform vec3 uAtlasShape;     // x: 1 for a logarithmic scale; y: notches over the full height; z: the world's mark (-1: none)
uniform float uBlockLift;
uniform float uBlockRise;     // the exponent of the heights (the colours keep the scale's own curve)
varying float vN;             // the country's place on the scale, 0..1 (its colour)
varying float vHas;           // 1 where the country has a value
varying float vY;             // height along the wall, as a share of the full height
varying float vSlot;
varying vec3 vDir;
float blockN(float v) {
  float n = uAtlasShape.x > 0.5
    ? log(max(v, 1e-9) / uAtlasRange.x) / log(uAtlasRange.y / uAtlasRange.x)
    : (v - uAtlasRange.x) / max(uAtlasRange.y - uAtlasRange.x, 1e-6);
  return clamp(n, 0.0, 1.0);
}
float blockHeight() {
  int slot = int(aSlot + 0.5);
  int y0 = int(floor(uAtlasYear)), y1 = min(y0 + 1, int(uAtlasYears) - 1);
  vec2 v0 = texelFetch(uAtlasValues, ivec2(slot, y0), 0).rg, v1 = texelFetch(uAtlasValues, ivec2(slot, y1), 0).rg;
  float h0 = v0.g > 0.5 ? 1.0 : 0.0, h1 = v1.g > 0.5 ? 1.0 : 0.0;
  float a = blockN(v0.r), b = blockN(v1.r);
  float f = fract(uAtlasYear);
  // A year without a value keeps the one beside it: a country never drops to the floor and back.
  float n = h0 > 0.5 && h1 > 0.5 ? mix(a, b, f) : h0 > 0.5 ? a : b;
  vHas = max(h0, h1);
  vN = pow(n, uAtlasRange.z);
  n = pow(n, uBlockRise);
  vSlot = aSlot;
  vDir = normalize(position);
  float h = vHas > 0.5 ? ${BLOCK_BASE.toFixed(3)} + n : 0.004;
  vY = aTop * h;
  return 0.9992 + aTop * (0.0008 + h * uBlockLift);
}
`;

const fragmentChunk = /* glsl */ `
uniform sampler2D uAtlasPalette;
uniform sampler2D uAtlasId;
uniform vec3 uAtlasShape;
uniform vec3 uAtlasRange;
uniform float uAtlasHover;
uniform float uBlockLift;
uniform float uBlockRise;
varying float vN;
varying float vHas;
varying float vY;
varying float vSlot;
varying vec3 vDir;
varying float vWall;
`;

/** Douglas–Peucker on a ring of [lon, lat]: borders at about a tenth of a degree. */
function simplify(ring: number[][], tol: number): number[][] {
  if (ring.length < 8) return ring;
  const keep = new Uint8Array(ring.length);
  keep[0] = keep[ring.length - 1] = 1;
  const stack: [number, number][] = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = ring[a], [bx, by] = ring[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-9;
    let worst = -1, far = 0;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((ring[i][0] - ax) * dy - (ring[i][1] - ay) * dx) / len;
      if (d > far) { far = d; worst = i; }
    }
    if (far > tol && worst > 0) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : ring;
}

const area = (r: number[][]) => {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]);
  return s / 2;
};

export class Blocks {
  readonly group = new Group();
  readonly mesh: Mesh;
  readonly light = new DirectionalLight(0xfff1dc, 2.4);
  private readonly fill = new AmbientLight(0xbfd4ff, 0.55);
  private readonly shade: Mesh;
  readonly uniforms: Record<string, IUniform>;

  constructor(countries: Country[], slots: Map<string, number>, shared: BlockUniforms, phone: boolean) {
    this.uniforms = {
      ...shared,
      uBlockLift: { value: 0 },
      uBlockRise: { value: 1 },
      uAtlasShape: { value: new Vector3(0, 10, -1) },
    };
    const geometry = this.build(countries, slots);
    const material = new MeshStandardMaterial({ roughness: 0.82, metalness: 0, color: 0xffffff });
    material.onBeforeCompile = (shader) => this.inject(shader, true);
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    depth.onBeforeCompile = (shader) => this.inject(shader, false);
    this.mesh = new Mesh(geometry, material);
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.name = 'blocks';
    // The shadows on the sea: a skin just above the water that is drawn only where it is dark.
    this.shade = new Mesh(new SphereGeometry(1.0004, 256, 128), new ShadowMaterial({ opacity: 0.62, transparent: true, depthWrite: false }));
    this.shade.receiveShadow = true;
    const size = phone ? 2048 : 4096;
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(size, size);
    const cam = this.light.shadow.camera;
    cam.left = cam.bottom = -1.25; cam.right = cam.top = 1.25; cam.near = 0.5; cam.far = 6;
    this.light.shadow.bias = -0.0004;
    this.light.shadow.normalBias = 0.003;
    this.group.add(this.mesh, this.shade, this.light, this.light.target, this.fill);
    this.group.visible = false;
  }

  private inject(shader: WebGLProgramParametersWithUniforms, lit: boolean) {
    Object.assign(shader.uniforms, this.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vertexChunk}\nvarying float vWall;`)
      .replace('#include <begin_vertex>', `float blockR = blockHeight();\nvWall = 1.0 - step(0.999, abs(dot(normal, normalize(position))));\nvec3 transformed = position * blockR;`);
    if (!lit) return;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${fragmentChunk}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec4 pal = texture2D(uAtlasPalette, vec2(vN, 0.5));
        vec3 base = vHas > 0.5 ? pal.rgb * pal.rgb : vec3(0.16, 0.17, 0.19);
        // Notches on the walls: every tenth of the scale (every doubling on a logarithmic one).
        float tv = max(vY - ${BLOCK_BASE.toFixed(3)}, 0.0);
        tv = (uAtlasShape.x > 0.5 ? tv : pow(tv, 1.0 / max(uBlockRise, 0.05))) * uAtlasShape.y;
        float notch = (1.0 - smoothstep(0.0, 1.3, abs(fract(tv + 0.5) - 0.5) / max(fwidth(tv), 1e-5))) * step(0.5, tv) * vWall;
        // The world's mark: a line of light at the height of the world's value.
        float mark = 0.0;
        if (uAtlasShape.z >= 0.0) {
          float my = ${BLOCK_BASE.toFixed(3)} + uAtlasShape.z;
          mark = (1.0 - smoothstep(0.0, 2.2, abs(vY - my) / max(fwidth(vY), 1e-5))) * vWall;
        }
        // On the caps, the borders as fine threads, like on the globe.
        vec2 uvId = vec2(atan(-vDir.z, vDir.x) / 6.2831853 + 0.5, 0.5 + asin(clamp(vDir.y, -1.0, 1.0)) / 3.1415927);
        float edge = (1.0 - texture2D(uAtlasId, uvId).g) * (1.0 - vWall);
        float hover = abs(vSlot - uAtlasHover) < 0.5 ? 1.0 : 0.0;
        base *= mix(1.0, 0.72, vWall);
        base = mix(base, base * 1.35 + 0.02, notch * 0.4);
        base += vec3(1.0, 0.86, 0.66) * edge * 0.18;
        base *= 1.0 + hover * 0.45;
        diffuseColor.rgb = base;
        float blockMark = mark;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.8, 0.5) * blockMark * 1.0 + diffuseColor.rgb * 0.06;');
  }

  private build(countries: Country[], slots: Map<string, number>): BufferGeometry {
    const pos: number[] = [], nor: number[] = [], slot: number[] = [], top: number[] = [];
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), e1 = new Vector3(), e2 = new Vector3(), n = new Vector3();
    const tri = (p: Vector3, q: Vector3, r: Vector3, s: number) => {
      e1.subVectors(q, p); e2.subVectors(r, p); n.crossVectors(e1, e2);
      const flip = n.dot(p) < 0;
      for (const v of flip ? [p, r, q] : [p, q, r]) {
        pos.push(v.x, v.y, v.z);
        const m = v.clone().normalize();
        nor.push(m.x, m.y, m.z);
        slot.push(s); top.push(1);
      }
    };
    // Caps: triangulated flat in longitude and latitude, then cut until every edge is short
    // enough to follow the curve of the planet.
    const cap = (pa: number[], pb: number[], pc: number[], s: number, depth: number) => {
      const len = (u: number[], v: number[]) => Math.hypot((u[0] - v[0]) * Math.cos(((u[1] + v[1]) / 2) * DEG), u[1] - v[1]);
      const ab = len(pa, pb), bc = len(pb, pc), ca = len(pc, pa);
      const longest = Math.max(ab, bc, ca);
      if (longest > 2.2 && depth < 7) {
        const mid = (u: number[], v: number[]) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
        if (longest === ab) { const m = mid(pa, pb); cap(pa, m, pc, s, depth + 1); cap(m, pb, pc, s, depth + 1); }
        else if (longest === bc) { const m = mid(pb, pc); cap(pa, pb, m, s, depth + 1); cap(pa, m, pc, s, depth + 1); }
        else { const m = mid(pc, pa); cap(pa, pb, m, s, depth + 1); cap(m, pb, pc, s, depth + 1); }
        return;
      }
      tri(lonLatToVec(pa[0], pa[1], 1, a), lonLatToVec(pb[0], pb[1], 1, b), lonLatToVec(pc[0], pc[1], 1, c), s);
    };
    // Walls: a flat quad on every edge of every ring, facing out of the country.
    const wall = (ring: number[][], outerSign: number, s: number) => {
      for (let i = 0; i < ring.length - 1; i++) {
        const [x0, y0] = ring[i], [x1, y1] = ring[i + 1];
        if (Math.abs(x0) > 179.98 && Math.abs(x1) > 179.98) continue; // the cut at the date line is not a coast
        if (y0 < -89.9 && y1 < -89.9) continue;
        const p = lonLatToVec(x0, y0), q = lonLatToVec(x1, y1);
        if (p.distanceToSquared(q) < 1e-12) continue;
        // Outward: to the right of the edge for an outer ring wound counter-clockwise.
        const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, k = Math.cos(my * DEG) || 1e-6;
        const ox = (y1 - y0) * outerSign / k, oy = -(x1 - x0) * outerSign;
        const out = lonLatToVec(mx + ox * 1e-3, my + oy * 1e-3).sub(lonLatToVec(mx, my)).normalize();
        const corners: [Vector3, number][][] = [[[p, 0], [q, 0], [q, 1]], [[p, 0], [q, 1], [p, 1]]];
        for (const t of corners) {
          // Winding from the outward direction. The top corners are stored on the unit sphere
          // like the bottom ones: judge with them lifted, as the GPU will draw them.
          const [u0, u1, u2] = t.map(([v, up]) => v.clone().multiplyScalar(1 + up * 0.5));
          e1.subVectors(u1, u0); e2.subVectors(u2, u0);
          n.crossVectors(e1, e2);
          const order = n.dot(out) < 0 ? [t[0], t[2], t[1]] : t;
          for (const [v, up] of order) {
            pos.push(v.x, v.y, v.z); nor.push(out.x, out.y, out.z); slot.push(s); top.push(up);
          }
        }
      }
    };
    for (const country of countries) {
      if (!country.stat || country.id === 'ATA') continue;
      const s = slots.get(country.stat);
      if (!s) continue;
      for (const poly of country.polygons) {
        const rings = poly.map((r, k) => simplify(r as number[][], k ? 0.12 : 0.08));
        const outer = rings[0];
        if (outer.length < 4) continue;
        const sign = area(outer) > 0 ? 1 : -1;
        const contour = outer.slice(0, -1).map(([x, y]) => new Vector2(x, y));
        const holes = rings.slice(1).filter((h) => h.length >= 4).map((h) => h.slice(0, -1).map(([x, y]) => new Vector2(x, y)));
        const flat = [...contour, ...holes.flat()];
        for (const [i, j, k] of ShapeUtils.triangulateShape(contour, holes)) {
          cap([flat[i].x, flat[i].y], [flat[j].x, flat[j].y], [flat[k].x, flat[k].y], s, 0);
        }
        wall(outer, sign, s);
        for (const h of rings.slice(1)) if (h.length >= 4) wall(h, area(h) > 0 ? -1 : 1, s);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
    g.setAttribute('aSlot', new Float32BufferAttribute(slot, 1));
    g.setAttribute('aTop', new Float32BufferAttribute(top, 1));
    return g;
  }

  /**
   * Called every frame. `lift`: planet radii of the full scale (0 hides them); `sun`: where the
   * key light comes from; `shape`: logarithmic scale, notches over the full height, world mark;
   * `rise`: the exponent of the heights.
   */
  update(lift: number, sun: Vector3, shape: [number, number, number], rise = 1) {
    const on = lift > 0.0004;
    this.group.visible = on;
    this.light.castShadow = on;
    if (!on) return;
    this.uniforms.uBlockLift.value = lift;
    this.uniforms.uBlockRise.value = rise;
    (this.uniforms.uAtlasShape.value as Vector3).set(...shape);
    this.light.position.copy(sun).multiplyScalar(3);
    this.light.target.position.set(0, 0, 0);
  }
}
