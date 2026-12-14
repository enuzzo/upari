import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from 'three';

// Births and deaths at the pace they really happen: a warm flash for each child born, a cold
// light going out for each person who dies. The pace of each country is its yearly figure spread
// over the seconds of a year; the instants and the exact places are drawn at random among the
// points where its people live (the same points as the dust of light). Nothing is sped up.

const CAP = 256;
/** Seconds a flash stays on screen. */
const LIFE = 3.4;
const YEAR_SECONDS = 365.25 * 86400;

/** One country: how many are born and die in a year, and the points where its people live. */
export interface PulsePlace { births: number; deaths: number; dots: Float32Array }

/** A table to draw a place with the odds of its weight: the running sums and their total. */
export function cumulative(weights: number[]): { sums: Float64Array; total: number } {
  const sums = new Float64Array(weights.length);
  let total = 0;
  weights.forEach((w, i) => { total += Math.max(0, w); sums[i] = total; });
  return { sums, total };
}

/** The place a number between 0 and the total falls in. */
export function draw(sums: Float64Array, r: number): number {
  let lo = 0, hi = sums.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sums[mid] > r) hi = mid; else lo = mid + 1;
  }
  return lo;
}

/** How many events fall in a stretch of time when `mean` are expected (Poisson, Knuth's way). */
export function poisson(mean: number, random: () => number = Math.random): number {
  const limit = Math.exp(-mean);
  let n = 0, p = random();
  while (p > limit) { n++; p *= random(); }
  return n;
}

export class Pulse {
  readonly points: Points;
  /** Counted since the last reset. */
  born = 0;
  died = 0;
  /** Births and deaths in a second, over the whole world. */
  readonly birthsPerSecond: number;
  readonly deathsPerSecond: number;
  private readonly places: PulsePlace[];
  private readonly birthOdds: { sums: Float64Array; total: number };
  private readonly deathOdds: { sums: Float64Array; total: number };
  private readonly pos = new Float32Array(CAP * 3);
  private readonly start = new Float32Array(CAP).fill(-1e6);
  private readonly kind = new Float32Array(CAP);
  private next = 0;
  private readonly material: ShaderMaterial;

  constructor(places: PulsePlace[]) {
    this.places = places;
    this.birthOdds = cumulative(places.map((p) => p.births));
    this.deathOdds = cumulative(places.map((p) => p.deaths));
    this.birthsPerSecond = this.birthOdds.total / YEAR_SECONDS;
    this.deathsPerSecond = this.deathOdds.total / YEAR_SECONDS;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setAttribute('aStart', new BufferAttribute(this.start, 1));
    g.setAttribute('aKind', new BufferAttribute(this.kind, 1));
    this.material = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uPixelRatio: { value: Math.min(devicePixelRatio, 2) } },
      vertexShader: /* glsl */ `
        attribute float aStart, aKind;
        uniform float uTime, uPixelRatio;
        varying float vAge;   // 0 at the instant, 1 when the light is gone
        varying float vKind;  // 0: a birth; 1: a death
        varying float vFacing;
        void main() {
          vAge = (uTime - aStart) / ${LIFE.toFixed(1)};
          vKind = aKind;
          vec3 toCam = normalize(cameraPosition - position);
          vFacing = smoothstep(0.0, 0.25, dot(normalize(position), toCam));
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          bool live = vAge >= 0.0 && vAge < 1.0 && vFacing > 0.0;
          gl_PointSize = live ? clamp(130.0 / -mv.z, 30.0, 72.0) * uPixelRatio : 0.0;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying float vAge;
        varying float vKind;
        varying float vFacing;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          // A birth: a spark that flares at once, and a ring that widens from it as it fades.
          float flare = exp(-vAge * 6.0);
          float core = exp(-r * r * mix(60.0, 140.0, vAge)) * (0.8 + flare * 5.0) * (1.0 - vAge);
          float halo = exp(-r * r * 9.0) * flare * 1.1;
          float ringAt = 0.1 + 0.8 * sqrt(vAge);
          float ring = exp(-pow((r - ringAt) * 9.0, 2.0)) * (1.0 - vAge) * (1.0 - vAge) * 0.38;
          vec3 birth = vec3(1.0, 0.8, 0.5) * (core + halo + ring);
          // A death: a cold light, steady for a moment, that closes and goes out. No ring.
          float out_ = 1.0 - smoothstep(0.25, 1.0, vAge);
          float glow = (exp(-r * r * mix(50.0, 160.0, vAge)) * 3.2 + exp(-r * r * 10.0) * 0.5) * out_;
          vec3 death = vec3(0.5, 0.7, 1.0) * glow;
          float edge = 1.0 - smoothstep(0.92, 1.0, r);
          gl_FragColor = vec4(mix(birth, death, vKind) * edge * vFacing * uOpacity, 1.0);
        }`,
      blending: AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
    });
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.visible = false;
  }

  /** Start counting again, with a dark planet. */
  reset() {
    this.born = this.died = 0;
    this.start.fill(-1e6);
    this.points.geometry.attributes.aStart.needsUpdate = true;
  }

  private light(odds: { sums: Float64Array; total: number }, kind: number, time: number) {
    const place = this.places[draw(odds.sums, Math.random() * odds.total)];
    const n = place.dots.length / 3;
    if (!n) return;   // fewer people than one point of light: counted, not drawn
    const k = Math.floor(Math.random() * n) * 3, i = this.next;
    this.next = (this.next + 1) % CAP;
    this.pos.set(place.dots.subarray(k, k + 3), i * 3);
    this.start[i] = time;
    this.kind[i] = kind;
  }

  /** Called every frame while shown: the events of these `dt` seconds. */
  tick(dt: number, time: number, opacity: number) {
    this.points.visible = opacity > 0.002;
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uOpacity.value = opacity;
    if (!this.points.visible || dt <= 0) return;
    // A long frame (a tab coming back) is not a burst of lives: at most a second at a time.
    const span = Math.min(dt, 1);
    const births = poisson(this.birthsPerSecond * span), deaths = poisson(this.deathsPerSecond * span);
    for (let b = 0; b < births; b++) this.light(this.birthOdds, 0, time);
    for (let d = 0; d < deaths; d++) this.light(this.deathOdds, 1, time);
    this.born += births; this.died += deaths;
    if (births + deaths) for (const a of ['position', 'aStart', 'aKind']) this.points.geometry.attributes[a].needsUpdate = true;
  }
}
