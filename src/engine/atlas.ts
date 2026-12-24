import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, DataTexture, FloatType, LineSegments, NearestFilter, Points,
  RGFormat, RedFormat, ShaderMaterial, Vector3, ClampToEdgeWrapping, type Texture,
} from 'three';
import { DOT } from './pixel';
import { lonLatToVec } from './astro';
import { paletteTexture, type Stop } from './palettes';
import { countryAt, loadCountries, type Country } from '../story/geo';
import { t } from '../i18n';
import { countryName } from '../i18n/regions';
import type { PulsePlace } from './pulse';
import { getBuffer, getJson } from './fresh';

// The people of the planet, from verified snapshots: World Bank WDI (CC BY 4.0, which
// distributes UN WPP, UN IGME and ILO series), UNHCR asylum applications (CC BY 4.0) and
// Natural Earth borders (public domain). Colours move between years; numbers never do:
// a year without a value stays empty.

export type AtlasId = 'population' | 'birth' | 'death' | 'balance' | 'life' | 'under5' | 'electricity' | 'unemployment'
  | 'migrants' | 'co2' | 'refugees' | 'internet' | 'mobile' | 'gdp' | 'inflation' | 'poverty' | 'prices' | 'gap';

export interface AtlasDef {
  /** Fixed scale for every year and country, so a colour always means the same value. */
  min: number;
  max: number;
  /** Exponent on the normalised value (0.5 spreads the low end). */
  curve: number;
  palette: Stop[];
  /** Drawn as coloured countries (population is drawn as dust instead). */
  fill: boolean;
  file: 'world' | 'health' | 'electricity' | 'migrants' | 'co2' | 'refugees' | 'internet' | 'mobile' | 'gdp' | 'inflation' | 'poverty' | 'gap';
  /** Measured only now and then (every five years): a year shows the latest measurement before it. */
  hold?: boolean;
  /** A logarithmic scale between min and max (each step multiplies). */
  log?: boolean;
  /** Notches on the walls of the raised countries over the full height (default ten). */
  notches?: number;
  /** A line of light on the walls at the height of the world's value. */
  mark?: boolean;
  /** Exponent of the heights when the countries are raised (default: `curve`, like the colours).
   *  1 makes a country twice as tall for twice the number. */
  rise?: number;
}

/** A value's place on a statistic's scale, 0..1, as the shaders compute it. */
export function atlasN(def: AtlasDef, v: number): number {
  const n = def.log ? Math.log(Math.max(v, 1e-9) / def.min) / Math.log(def.max / def.min) : (v - def.min) / (def.max - def.min);
  return Math.pow(Math.min(1, Math.max(0, n)), def.curve);
}

/** A value's height on the raised countries, 0..1 of the full height, as the blocks compute it. */
export function atlasRise(def: AtlasDef, v: number): number {
  const n = def.log ? Math.log(Math.max(v, 1e-9) / def.min) / Math.log(def.max / def.min) : (v - def.min) / (def.max - def.min);
  return Math.pow(Math.min(1, Math.max(0, n)), def.rise ?? def.curve);
}

/** The words of an indicator (legend, value under the cursor, source), in the language of the page. */
export const atlasText = (id: AtlasId) => t.atlas[id];

export const ATLAS: Record<AtlasId, AtlasDef> = {
  population: { min: 0, max: 1, curve: 1, palette: [[0, '#ffd9a0'], [1, '#ffd9a0']], fill: false, file: 'world' },
  birth: {
    min: 5, max: 50, curve: 1, fill: true, file: 'world',
    palette: [[0, '#16213f'], [0.2, '#1f4f7a'], [0.42, '#2f9aa0'], [0.62, '#e8c66a'], [0.82, '#f08a4b'], [1, '#ff5d73']],
  },
  death: {
    min: 2, max: 30, curve: 0.75, fill: true, file: 'world',
    palette: [[0, '#14213a'], [0.3, '#3b3f7a'], [0.6, '#9a4f9e'], [0.85, '#ef7aa4'], [1, '#ffd1dc']],
  },
  balance: {
    min: -10, max: 40, curve: 1, fill: true, file: 'world',
    palette: [[0, '#5aa8ff'], [0.16, '#2a5c9e'], [0.2, '#1b2233'], [0.24, '#4a3a22'], [0.55, '#d99a3e'], [1, '#ffd27a']],
  },
  life: {
    min: 35, max: 85, curve: 1, fill: true, file: 'world',
    palette: [[0, '#5a1a2a'], [0.25, '#b0452f'], [0.5, '#e0a13f'], [0.72, '#8fd17a'], [0.9, '#5fe0d0'], [1, '#e8fff8']],
  },
  under5: {
    min: 0, max: 300, curve: 0.5, rise: 1, fill: true, file: 'health',
    palette: [[0, '#16283a'], [0.25, '#2f5f6f'], [0.5, '#c79a5a'], [0.75, '#f0704f'], [1, '#ff3d6e']],
  },
  electricity: {
    min: 0, max: 100, curve: 1, fill: true, file: 'electricity',
    palette: [[0, '#0b0d14'], [0.35, '#3a2a16'], [0.7, '#c98a3a'], [1, '#ffe3a8']],
  },
  unemployment: {
    min: 0, max: 30, curve: 0.8, fill: true, file: 'world',
    palette: [[0, '#12202e'], [0.3, '#2c5a6a'], [0.6, '#b98f4a'], [1, '#ff7a5a']],
  },
  migrants: {
    min: 0, max: 50, curve: 0.55, fill: true, file: 'migrants', hold: true,
    palette: [[0, '#151b2e'], [0.3, '#2b4f8a'], [0.6, '#5fb0c8'], [0.85, '#c8f0d8'], [1, '#ffffff']],
  },
  co2: {
    min: 0, max: 25, curve: 0.6, rise: 1, fill: true, file: 'co2',
    palette: [[0, '#10161f'], [0.25, '#3a3324'], [0.5, '#8a6a3a'], [0.75, '#e0a050'], [1, '#ffe2a8']],
  },
  refugees: {
    min: 0, max: 300, curve: 0.4, rise: 1, fill: true, file: 'refugees',
    palette: [[0, '#141a26'], [0.2, '#2f3f63'], [0.5, '#8a5aa8'], [0.8, '#e07ab0'], [1, '#ffd0e4']],
  },
  // The machine: who is connected, and what money measures.
  internet: {
    min: 0, max: 100, curve: 1, fill: true, file: 'internet',
    palette: [[0, '#0d1220'], [0.25, '#1f2f66'], [0.5, '#2f6fd0'], [0.75, '#4fd0e8'], [1, '#e8fffb']],
  },
  mobile: {
    min: 0, max: 200, curve: 0.8, fill: true, file: 'mobile',
    palette: [[0, '#10121c'], [0.3, '#3a2a66'], [0.55, '#8a4fc0'], [0.8, '#e88ad8'], [1, '#fff0fa']],
  },
  gdp: {
    // Eight doublings, from 625 to 160,000 dollars: a notch on the walls at each doubling, and
    // a line of light at the height of the world's average.
    min: 625, max: 160000, curve: 1, log: true, notches: 8, mark: true, fill: true, file: 'gdp',
    palette: [[0, '#0e1512'], [0.25, '#1f4a3a'], [0.5, '#3f9a6a'], [0.75, '#c8d870'], [1, '#fff6c8']],
  },
  inflation: {
    min: 0, max: 30, curve: 0.6, fill: true, file: 'inflation',
    palette: [[0, '#101826'], [0.2, '#2a4a5a'], [0.5, '#c8a050'], [0.8, '#f06a3a'], [1, '#ff3a5a']],
  },
  // What cost 100 in 2019, year after year: the yearly inflation compounded (see build()). Six
  // doublings; a country whose series breaks keeps its last price, and the cursor says the year.
  prices: {
    min: 100, max: 6400, curve: 1, log: true, notches: 6, mark: true, fill: true, file: 'inflation', hold: true,
    palette: [[0, '#2c2f40'], [0.12, '#4a4a66'], [0.35, '#c8a050'], [0.65, '#f06a3a'], [1, '#ff3a5a']],
  },
  // How many times the richest tenth's share of income exceeds the poorest tenth's, from the
  // same survey: five doublings, from 2 to 64 times; each country keeps its latest survey.
  gap: {
    min: 2, max: 64, curve: 1, log: true, notches: 5, fill: true, file: 'gap', hold: true,
    palette: [[0, '#1a1c2a'], [0.3, '#3a3a6a'], [0.55, '#9a5ab0'], [0.8, '#f07a8a'], [1, '#ffe2c0']],
  },
  poverty: {
    min: 0, max: 80, curve: 0.6, fill: true, file: 'poverty', hold: true,
    palette: [[0, '#10141c'], [0.2, '#3a2f4a'], [0.5, '#a04a5a'], [0.8, '#f08a4a'], [1, '#ffe0a0']],
  },
};

/** World Bank regions of origin, for the routes from every origin: colour and order. */
export const REGION_COLORS: [number, number, number][] = [
  [1.0, 0.7, 0.36], [0.35, 0.95, 0.9], [0.56, 0.71, 1.0], [1.0, 0.55, 0.8], [0.78, 0.64, 1.0], [1.0, 0.88, 0.4], [0.95, 0.95, 0.95],
];

/** Asylum applications from three origins (UNHCR), as streams of light. */
export const ORIGINS: Record<string, { readonly name: string; color: [number, number, number] }> = {
  SYR: { get name() { return countryName('SYR', 'Siria'); }, color: [0.35, 0.95, 0.9] },
  UKR: { get name() { return countryName('UKR', 'Ucraina'); }, color: [1.0, 0.55, 0.8] },
  AFG: { get name() { return countryName('AFG', 'Afghanistan'); }, color: [1.0, 0.75, 0.35] },
};

type Series = Record<string, (number | null)[]>;
/** The year prices start from, at 100. */
export const PRICES_BASE = 2019;
interface Relation { origin: string; destination: string; values: (number | null)[] }

const W = 4096, H = 2048, SLOTS = 256;
const PEOPLE_PER_DOT = 250000;

export class Atlas {
  years: number[] = [];
  /** Statistic code → name (in the language of the page), capital coordinates. */
  places = new Map<string, { readonly name: string; lon: number; lat: number }>();
  countries: Country[] = [];
  /** Border outline slot (1..) for each statistic code. */
  slots = new Map<string, number>();
  idMap: Texture | null = null;
  private series = new Map<AtlasId, Series>();
  private textures = new Map<AtlasId, DataTexture>();
  private worldSeries = new Map<AtlasId, (number | null)[]>();
  private palettes = new Map<AtlasId, Texture>();
  relations: Relation[] = [];
  asylumByCountry: Series = {};
  dust: Points | null = null;
  private dustPoints: { pos: Float32Array; slot: Float32Array; rank: Float32Array } | null = null;
  flows: Points | null = null;
  /** The faint arcs the streams follow. */
  arcs: LineSegments | null = null;
  /** The largest routes from every origin, coloured by region (null when the file is missing). */
  flowsAll: Points | null = null;
  arcsAll: LineSegments | null = null;
  regionOf: Record<string, number> = {};
  allRelations: Relation[] = [];
  private loading: Promise<void> | null = null;

  load(): Promise<void> {
    this.loading ??= this.build();
    this.loading.catch(() => { this.loading = null; });
    return this.loading;
  }

  /** Everything it draws is there: set last, so a file that is missing leaves it false. */
  ready = false;

  private async build() {
    const get = (f: string) => getJson(`statistics/${f}`);
    const [world, health, electricity, asylum, countries, dust] = await Promise.all([
      get('world.json'), get('health.json'), get('electricity.json'), get('asylum.json'), loadCountries(),
      getBuffer('statistics/dust.bin'),
    ]);
    this.years = world.years;
    // Natural Earth names are Italian; prefer them for the places the borders know.
    const italian = new Map<string, string>();
    for (const c of countries as Country[]) if (c.stat) italian.set(c.stat, c.italian);
    for (const c of world.countries as { id: string; name: string; longitude: number; latitude: number }[]) {
      const fallback = italian.get(c.id) ?? c.name;
      this.places.set(c.id, { get name() { return countryName(c.id, fallback); }, lon: c.longitude, lat: c.latitude });
    }
    for (const id of ['population', 'birth', 'death', 'balance', 'life', 'unemployment'] as const) this.series.set(id, world.values[id]);
    this.series.set('under5', health.values);
    this.series.set('electricity', electricity.values);
    // The newer indicators are optional: the atlas still works without them.
    await Promise.all((['migrants', 'co2', 'refugees', 'internet', 'mobile', 'gdp', 'inflation', 'poverty', 'gap'] as const).map((id) =>
      get(`${id}.json`).then((d) => { this.series.set(id, d.values); if (d.world) this.worldSeries.set(id, d.world); }).catch(() => {})));
    this.compoundPrices();
    this.relations = asylum.relations;
    this.asylumByCountry = asylum.values;
    this.countries = countries;
    countries.forEach((c, i) => { if (c.stat) this.slots.set(c.stat, i + 1); });
    this.idMap = this.drawIdMap();
    this.dust = this.makeDust(dust);
    const three = this.makeFlows(this.relations, (r) => ORIGINS[r.origin]?.color ?? [1, 1, 1]);
    this.flows = three.points; this.arcs = three.arcs;
    // Every origin: optional, the atlas works without it.
    const all = await get('asylum-all.json').catch(() => null);
    if (all) {
      this.regionOf = all.region;
      this.allRelations = all.relations;
      const made = this.makeFlows(all.relations, (r) => REGION_COLORS[all.region[r.origin]] ?? [0.9, 0.9, 0.9]);
      this.flowsAll = made.points; this.arcsAll = made.arcs;
    }
    this.ready = true;
  }

  /**
   * Prices since 2019: 100 in 2019, then each year's inflation compounded. The chain stops at the
   * first year without a figure: nothing is guessed. The world's line is the median of the
   * countries that have a price that year.
   */
  private compoundPrices() {
    const infl = this.series.get('inflation');
    if (!infl) return;
    const base = PRICES_BASE - this.years[0];
    const out: Series = {};
    for (const [code, row] of Object.entries(infl)) {
      const r: (number | null)[] = row.map(() => null);
      let index = 100;
      r[base] = index;
      for (let y = base + 1; y < row.length; y++) {
        if (row[y] == null) break;
        index *= 1 + row[y]! / 100;
        r[y] = index;
      }
      out[code] = r;
    }
    this.series.set('prices', out);
    const world = this.years.map((_, y) => {
      const vals = Object.values(out).map((r) => r[y]).filter((v): v is number => v != null).sort((a, b) => a - b);
      if (y < base || vals.length < 20) return null;
      const m = vals.length >> 1;
      return vals.length % 2 ? vals[m] : (vals[m - 1] + vals[m]) / 2;
    });
    this.worldSeries.set('prices', world);
  }

  /** Each country painted with its slot in red; outlines in black mark the borders. */
  private drawIdMap(): Texture {
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'rgb(0,255,0)';
    ctx.fillRect(0, 0, W, H);
    const path = (c: Country) => {
      ctx.beginPath();
      for (const poly of c.polygons) for (const ring of poly) {
        ring.forEach(([lon, lat], k) => {
          const x = ((lon + 180) / 360) * W, y = ((90 - lat) / 180) * H;
          if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        });
        ctx.closePath();
      }
    };
    this.countries.forEach((c, i) => { path(c); ctx.fillStyle = `rgb(${i + 1},255,0)`; ctx.fill('evenodd'); });
    ctx.strokeStyle = 'rgb(0,0,0)';
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    for (const c of this.countries) { if (c.id === 'ATA') continue; path(c); ctx.stroke(); }
    const tex = new CanvasTexture(canvas);
    tex.magFilter = tex.minFilter = NearestFilter;
    tex.generateMipmaps = false;
    tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
    return tex;
  }

  /** Values per border slot (x) and year (y): red the value, green 1 where there is one. */
  values(id: AtlasId): DataTexture {
    let t = this.textures.get(id);
    if (t) return t;
    const data = new Float32Array(SLOTS * this.years.length * 2);
    // An optional indicator that did not arrive has no value anywhere.
    const s = this.series.get(id) ?? {};
    for (const [code, slot] of this.slots) {
      const row = s[code];
      if (!row) continue;
      // Five-yearly series: each year carries the latest measurement (the cursor says which year).
      let last: number | null = null;
      row.forEach((v, y) => {
        if (v != null) last = v;
        const shown = v ?? (ATLAS[id].hold ? last : null);
        if (shown == null) return;
        data[(y * SLOTS + slot) * 2] = shown; data[(y * SLOTS + slot) * 2 + 1] = 1;
      });
    }
    t = new DataTexture(data, SLOTS, this.years.length, RGFormat, FloatType);
    t.magFilter = t.minFilter = NearestFilter;
    t.needsUpdate = true;
    this.textures.set(id, t);
    return t;
  }

  palette(id: AtlasId): Texture {
    let p = this.palettes.get(id);
    if (!p) { p = paletteTexture(ATLAS[id].palette); this.palettes.set(id, p); }
    return p;
  }

  value(id: AtlasId, code: string, year: number): number | null {
    return this.measured(id, code, year)?.value ?? null;
  }

  /** The value shown for a year, and the year it was measured (earlier, for five-yearly series). */
  measured(id: AtlasId, code: string, year: number): { value: number; year: number } | null {
    const row = this.series.get(id)?.[code];
    if (!row) return null;
    const y = Math.round(year) - this.years[0];
    if (!ATLAS[id].hold) return row[y] == null ? null : { value: row[y]!, year: this.years[y] };
    for (let k = Math.min(y, row.length - 1); k >= 0; k--) if (row[k] != null) return { value: row[k]!, year: this.years[k] };
    return null;
  }

  /** Sum over all territories for a year (population, asylum totals). */
  total(id: AtlasId, year: number): number {
    const y = Math.round(year) - this.years[0];
    let sum = 0;
    for (const row of Object.values(this.series.get(id) ?? {})) sum += row[y] ?? 0;
    return sum;
  }

  /** Country with the highest or lowest value in a year, among those with borders. */
  extreme(id: AtlasId, year: number, highest: boolean): { code: string; name: string; value: number } | null {
    let best: { code: string; name: string; value: number } | null = null;
    for (const code of this.slots.keys()) {
      const v = this.value(id, code, year);
      if (v == null) continue;
      if (!best || (highest ? v > best.value : v < best.value)) best = { code, name: this.places.get(code)?.name ?? code, value: v };
    }
    return best;
  }

  /** The countries with the highest (or lowest) values in a year, with where to write their names. */
  ranked(id: AtlasId, year: number, highest: boolean, n: number): { code: string; name: string; value: number; lon: number; lat: number }[] {
    const all: { code: string; name: string; value: number; lon: number; lat: number }[] = [];
    for (const code of this.slots.keys()) {
      const v = this.value(id, code, year), at = this.places.get(code);
      if (v != null && at) all.push({ code, name: at.name, value: v, lon: at.lon, lat: at.lat });
    }
    return all.sort((a, b) => (highest ? b.value - a.value : a.value - b.value)).slice(0, n);
  }

  countryAt(lon: number, lat: number): Country | null { return countryAt(this.countries, lon, lat); }

  /** Latest year with values for a statistic. */
  lastYear(id: AtlasId): number {
    const s = this.series.get(id) ?? {};
    for (let y = this.years.length - 1; y >= 0; y--) if (Object.values(s).some((row) => row[y] != null)) return this.years[y];
    return this.years[0];
  }

  /** The World Bank's own figure for the whole world, and the year it is of (the latest up to `year`). */
  worldValue(id: AtlasId, year: number): { value: number; year: number } | null {
    const row = this.worldSeries.get(id);
    if (!row) return null;
    for (let y = Math.min(Math.round(year) - this.years[0], row.length - 1); y >= 0; y--) if (row[y] != null) return { value: row[y]!, year: this.years[y] };
    return null;
  }

  /** Whether a statistic has arrived (the newer ones are optional). */
  has(id: AtlasId) { return this.series.has(id); }

  /** Mean over countries weighted by their population that year: the value for the world's people. */
  worldMean(id: AtlasId, year: number): number | null {
    const y = Math.round(year) - this.years[0];
    const pop = this.series.get('population')!, s = this.series.get(id) ?? {};
    let sum = 0, w = 0;
    for (const [code, row] of Object.entries(s)) {
      const v = row[y], p = pop[code]?.[y];
      if (v == null || !p) continue;
      sum += v * p; w += p;
    }
    return w ? sum / w : null;
  }

  /** Countries (with borders) whose value that year passes a test. */
  count(id: AtlasId, year: number, test: (v: number) => boolean): number {
    let n = 0;
    for (const code of this.slots.keys()) { const v = this.value(id, code, year); if (v != null && test(v)) n++; }
    return n;
  }

  /** Total asylum applications per origin and year, and the year each origin peaked. */
  asylumPeak(origin: string): { year: number; total: number } {
    let best = { year: this.years[0], total: 0 };
    for (let y = 0; y < this.years.length; y++) {
      const total = this.relations.filter((r) => r.origin === origin).reduce((s, r) => s + (r.values[y] ?? 0), 0);
      if (total > best.total) best = { year: this.years[y], total };
    }
    return best;
  }

  /**
   * For the pulse of births and deaths: every country's births and deaths in a year (its rates
   * times its people) and the points of the dust that are lit for it that year.
   */
  pulsePlaces(year: number): PulsePlace[] {
    const y = Math.round(year) - this.years[0];
    const pop = this.series.get('population')!, birth = this.series.get('birth')!, death = this.series.get('death')!;
    const bySlot = new Map<number, number[]>();
    if (this.dustPoints) {
      const { pos, slot, rank } = this.dustPoints;
      for (let i = 0; i < slot.length; i++) {
        let list = bySlot.get(slot[i]);
        if (!list) bySlot.set(slot[i], list = []);
        list.push(rank[i], pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      }
    }
    const places: PulsePlace[] = [];
    for (const [code, row] of Object.entries(pop)) {
      const p = row[y], b = birth[code]?.[y], d = death[code]?.[y];
      if (!p || b == null || d == null) continue;
      const lit = Math.max(1, p / PEOPLE_PER_DOT), dots: number[] = [];
      const list = bySlot.get(this.slots.get(code) ?? -1) ?? [];
      for (let k = 0; k < list.length; k += 4) if (list[k] < lit) dots.push(list[k + 1], list[k + 2], list[k + 3]);
      places.push({ births: p * b / 1000, deaths: p * d / 1000, dots: new Float32Array(dots) });
    }
    return places;
  }

  /**
   * One dot for every 250,000 people, placed inside each country where its night lights are
   * (scripts/prepare-atlas.mjs), so the dust gathers where people live. Each dot has a rank:
   * as the population of a year grows past its rank, the dot lights up.
   */
  private makeDust(raw: ArrayBuffer): Points {
    const d = new Int16Array(raw);
    const n = d.length / 4;
    const pos = new Float32Array(n * 3), slot = new Float32Array(n), rank = new Float32Array(n);
    const v = new Vector3();
    for (let i = 0; i < n; i++) {
      lonLatToVec(d[i * 4] / 100, d[i * 4 + 1] / 100, 1.0007, v);
      pos.set([v.x, v.y, v.z], i * 3);
      slot[i] = d[i * 4 + 2] + 1;
      rank[i] = d[i * 4 + 3];
    }
    this.dustPoints = { pos, slot, rank };
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('slot', new BufferAttribute(slot, 1));
    g.setAttribute('rank', new BufferAttribute(rank, 1));
    const popTex = this.values('population');
    const material = new ShaderMaterial({
      uniforms: { uPop: { value: popTex }, uShare: { value: popTex as Texture }, uShareOn: { value: 0 }, uRest: { value: 0.16 }, uYear: { value: 0 }, uYears: { value: this.years.length }, uOpacity: { value: 0 }, uScale: { value: PEOPLE_PER_DOT }, uPixelRatio: DOT },
      vertexShader: /* glsl */ `
        attribute float slot, rank;
        uniform sampler2D uPop;
        uniform sampler2D uShare;   // a share of each country's people, per cent (poverty)
        uniform float uShareOn;     // 0: every person; 1: only that share lit, the others faint
        uniform float uYear, uYears, uScale, uPixelRatio;
        uniform float uRest;
        varying float vAlpha;
        varying float vRest;
        varying float vWarm;
        void main() {
          int y0 = int(floor(uYear)), y1 = min(y0 + 1, int(uYears) - 1);
          float p = mix(texelFetch(uPop, ivec2(int(slot), y0), 0).r, texelFetch(uPop, ivec2(int(slot), y1), 0).r, fract(uYear));
          vec3 toCam = normalize(cameraPosition - position);
          float facing = smoothstep(0.0, 0.25, dot(normalize(position), toCam));
          vec2 sh = texelFetch(uShare, ivec2(int(slot), y0), 0).rg;
          float share = sh.g > 0.5 ? sh.r / 100.0 : 0.0;
          float all = clamp(p / uScale - rank, 0.0, 1.0);
          float lit = clamp(p / uScale * share - rank, 0.0, 1.0);
          vAlpha = mix(all, lit, uShareOn) * facing;
          vRest = (all - lit) * uShareOn * facing;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (vAlpha > 0.0 ? mix(clamp(5.5 / -mv.z, 1.6, 4.0), clamp(8.0 / -mv.z, 2.4, 6.0), uShareOn) : vRest > 0.0 ? mix(clamp(3.0 / -mv.z, 1.0, 2.0), clamp(6.5 / -mv.z, 2.0, 4.8), smoothstep(0.16, 0.5, uRest)) : 0.0) * uPixelRatio;
          vWarm = uShareOn;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform float uRest;   // how bright the people outside the share stay
        varying float vAlpha;
        varying float vRest;
        varying float vWarm;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          // Round to the edge: a square corner would show where many points pile up and bloom.
          float g = exp(-r * r * 3.5) * (1.0 - smoothstep(0.8, 1.0, r));
          vec3 lit = mix(vec3(1.0, 0.84, 0.6) * 1.5, vec3(1.0, 0.58, 0.24) * 2.4, vWarm);
          gl_FragColor = vec4((lit * vAlpha + mix(vec3(0.45, 0.58, 0.85), vec3(0.26, 0.4, 0.95), smoothstep(0.16, 0.5, uRest)) * uRest * vRest) * g * uOpacity, 1.0);
        }`,
      blending: AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
    });
    const points = new Points(g, material);
    points.frustumCulled = false;
    points.renderOrder = 3;
    points.visible = false;
    return points;
  }

  /** One faint arc per relation, as bright as the year's applications. */
  private makeArcs(relations: Relation[], countTex: DataTexture, tintOf: (r: Relation) => [number, number, number]): LineSegments {
    const a: number[] = [], b: number[] = [], rel: number[] = [], t: number[] = [], tint: number[] = [];
    const va = new Vector3(), vb = new Vector3();
    const SEG = 32;
    relations.forEach((r, i) => {
      const o = this.places.get(r.origin), d = this.places.get(r.destination);
      if (!o || !d || i >= 512) return;
      lonLatToVec(o.lon, o.lat, 1, va);
      lonLatToVec(d.lon, d.lat, 1, vb);
      const c = tintOf(r);
      for (let j = 0; j < SEG; j++) for (const k of [j, j + 1]) {
        a.push(va.x, va.y, va.z); b.push(vb.x, vb.y, vb.z); rel.push(i); t.push(k / SEG); tint.push(...c);
      }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(a), 3));
    g.setAttribute('dest', new BufferAttribute(new Float32Array(b), 3));
    g.setAttribute('rel', new BufferAttribute(new Float32Array(rel), 1));
    g.setAttribute('t', new BufferAttribute(new Float32Array(t), 1));
    g.setAttribute('tint', new BufferAttribute(new Float32Array(tint), 3));
    const material = new ShaderMaterial({
      uniforms: { uCounts: { value: countTex }, uYear: { value: 0 }, uYears: { value: this.years.length }, uOpacity: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 dest, tint;
        attribute float rel, t;
        uniform sampler2D uCounts;
        uniform float uYear, uYears;
        varying vec3 vTint;
        varying float vAlpha;
        void main() {
          int y0 = int(floor(uYear)), y1 = min(y0 + 1, int(uYears) - 1);
          float n = mix(texelFetch(uCounts, ivec2(int(rel), y0), 0).r, texelFetch(uCounts, ivec2(int(rel), y1), 0).r, fract(uYear));
          float w = acos(clamp(dot(position, dest), -1.0, 1.0));
          vec3 p = (sin((1.0 - t) * w) * position + sin(t * w) * dest) / max(sin(w), 1e-4);
          p *= 1.0 + (0.012 + 0.09 * w / 3.14159) * sin(3.14159 * t);
          vAlpha = min(1.0, n / 25.0) * smoothstep(-0.1, 0.2, dot(normalize(p), normalize(cameraPosition - p)));
          vTint = tint;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec3 vTint;
        varying float vAlpha;
        void main() { gl_FragColor = vec4(vTint * 0.35 * vAlpha * uOpacity, 1.0); }`,
      blending: AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
    });
    const lines = new LineSegments(g, material);
    lines.frustumCulled = false;
    lines.renderOrder = 3;
    lines.visible = false;
    return lines;
  }

  /**
   * Asylum applications as particles flowing from the origin to the country where they were
   * lodged: one particle stream per relation, as many particles as the square root of the
   * year's applications allows. Schematic arcs between capitals, not observed journeys.
   */
  private makeFlows(relations: Relation[], tintOf: (r: Relation) => [number, number, number]): { points: Points; arcs: LineSegments } {
    const max = Math.max(...relations.flatMap((r) => r.values.map((x) => x ?? 0)));
    const perParticle = Math.sqrt(max) / 110;
    const counts = new Float32Array(512 * this.years.length);
    const a: number[] = [], b: number[] = [], rel: number[] = [], k: number[] = [], phase: number[] = [], color: number[] = [];
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const va = new Vector3(), vb = new Vector3();
    relations.forEach((r, i) => {
      const o = this.places.get(r.origin), d = this.places.get(r.destination);
      if (!o || !d || i >= 512) return;
      r.values.forEach((v, y) => { counts[y * 512 + i] = v ? Math.max(1, Math.sqrt(v) / perParticle) : 0; });
      const n = Math.ceil(Math.max(...r.values.map((x) => (x ? Math.sqrt(x) / perParticle : 0))));
      lonLatToVec(o.lon, o.lat, 1, va);
      lonLatToVec(d.lon, d.lat, 1, vb);
      const c = tintOf(r);
      for (let j = 0; j < n; j++) {
        a.push(va.x, va.y, va.z); b.push(vb.x, vb.y, vb.z);
        rel.push(i); k.push(j); phase.push(rnd()); color.push(...c);
      }
    });
    const countTex = new DataTexture(counts, 512, this.years.length, RedFormat, FloatType);
    countTex.magFilter = countTex.minFilter = NearestFilter;
    countTex.needsUpdate = true;
    const arcs = this.makeArcs(relations, countTex, tintOf);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(a), 3));
    g.setAttribute('dest', new BufferAttribute(new Float32Array(b), 3));
    g.setAttribute('rel', new BufferAttribute(new Float32Array(rel), 1));
    g.setAttribute('k', new BufferAttribute(new Float32Array(k), 1));
    g.setAttribute('phase', new BufferAttribute(new Float32Array(phase), 1));
    g.setAttribute('tint', new BufferAttribute(new Float32Array(color), 3));
    const material = new ShaderMaterial({
      uniforms: { uCounts: { value: countTex }, uYear: { value: 0 }, uYears: { value: this.years.length }, uTime: { value: 0 }, uOpacity: { value: 0 }, uPixelRatio: DOT },
      vertexShader: /* glsl */ `
        attribute vec3 dest, tint;
        attribute float rel, k, phase;
        uniform sampler2D uCounts;
        uniform float uYear, uYears, uTime, uPixelRatio;
        varying vec3 vTint;
        varying float vAlpha;
        void main() {
          int y0 = int(floor(uYear)), y1 = min(y0 + 1, int(uYears) - 1);
          float n = mix(texelFetch(uCounts, ivec2(int(rel), y0), 0).r, texelFetch(uCounts, ivec2(int(rel), y1), 0).r, fract(uYear));
          float w = acos(clamp(dot(position, dest), -1.0, 1.0));
          // Same ground speed on every arc; a little lane spread so streams read as bands.
          float t = fract(phase + uTime * 0.03 / max(w, 0.05));
          vec3 p = (sin((1.0 - t) * w) * position + sin(t * w) * dest) / max(sin(w), 1e-4);
          vec3 side = normalize(cross(position, dest) + 1e-5);
          p += side * (fract(phase * 91.7) - 0.5) * 0.02 * sin(3.14159 * t);
          p *= 1.0 + (0.012 + 0.09 * w / 3.14159) * sin(3.14159 * t);
          vec3 toCam = normalize(cameraPosition - p);
          vAlpha = clamp(n - k, 0.0, 1.0) * smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.9, 1.0, t))
            * smoothstep(-0.1, 0.2, dot(normalize(p), toCam));
          vTint = tint;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (vAlpha > 0.0 ? clamp(9.0 / -mv.z, 2.4, 6.0) : 0.0) * uPixelRatio;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec3 vTint;
        varying float vAlpha;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vTint * exp(-r * r * 3.0) * 2.4 * vAlpha * uOpacity, 1.0);
        }`,
      blending: AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
    });
    const points = new Points(g, material);
    points.frustumCulled = false;
    points.renderOrder = 4;
    points.visible = false;
    return { points, arcs };
  }
}
