import type { Globe } from '../engine/globe';
import { DATA, type DataId } from '../engine/layers';
import { PALETTES } from '../engine/palettes';
import { legend, signed, titled, type Beat, type Chapter, type Legend } from './chapters';
import { JOURNEY_COLORS } from '../engine/lines';
import { loadCountries, placeBelow } from './geo';
import { climate } from './charts';
import { loadSpots } from '../engine/spots';
import { seaName } from './places';
import { more } from './words';
import { t } from '../i18n';
import { dayMonth, dayMonthYear, month, monthYear, num } from '../i18n/format';

// The third story: the living planet, from monthly satellite series and the forest record.

const monthOf = (iso: string) => month(iso.slice(0, 10));
const monthYearOf = (iso: string) => monthYear(iso.slice(0, 10));
const LOOK = { sun: 'studio' as const, clouds: 0, night: 0, atmo: 0.8 };

/** The animal journeys: the file, and how many animals and positions it holds. */
async function journeys(g: Globe) {
  await g.loadJourneys();
  const j = g.journeys!;
  return { j, animals: j.species.reduce((a, s) => a + s.animals, 0), fixes: j.species.reduce((a, s) => a + s.fixes, 0) };
}

/** Degrees of arc between two places, and the point halfway along it. */
export function gc(a: [number, number], b: [number, number]) {
  const r = Math.PI / 180;
  const h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h))) / r;
}
export function midpoint(a: [number, number], b: [number, number]): [number, number] {
  const r = Math.PI / 180;
  const v = (p: [number, number]) => [Math.cos(p[1] * r) * Math.cos(p[0] * r), Math.cos(p[1] * r) * Math.sin(p[0] * r), Math.sin(p[1] * r)];
  const [x1, y1, z1] = v(a), [x2, y2, z2] = v(b);
  const x = x1 + x2, y = y1 + y2, z = z1 + z2;
  return [Math.atan2(y, x) / r, Math.atan2(z, Math.hypot(x, y)) / r];
}

/** The animals that have a scene of their own; the others are told in the panel. */
const TOLD = ['tern', 'bartailed', 'humpback'];
/** The sentence of one animal's journey, with its own figures. */
function journeySay(s: Awaited<ReturnType<typeof journeys>>['j']['species'][number]) {
  const c = t.migrazioni.species[s.key as keyof typeof t.migrazioni.species], f = s.fact;
  return c?.say({ km: num(f.km), days: num(f.days ?? 0), hours: num(f.hours ?? 0), when: f.date ? dayMonthYear(f.date) : '' });
}

/** Each species in its colour. */
const journeyLegend: Legend = {
  stops: [], get left() { return ''; }, get right() { return ''; }, get title() { return t.migrazioni.legend; },
  classes: () => JOURNEY_KEYS.map((k, i) => [JOURNEY_COLORS[i], t.migrazioni.species[k].name] as [string, string]),
};
const JOURNEY_KEYS = ['tern', 'hudsonian', 'bartailed', 'humpback', 'turtle', 'seal'] as const;

/** Mangrove area of each year, km², summed at full resolution when the layer was made. */
/** Global mean surface pH of the first and last frame, and how much the acidity grew. */
async function acidYears(g: Globe) {
  const frames = (await g.layers.get('acid')).meta.frames as unknown as { time: string; mean: number }[];
  const pick = (f: { time: string; mean: number }) => ({ year: Number(f.time.slice(0, 4)), mean: f.mean });
  const from = pick(frames[0]), to = pick(frames.at(-1)!);
  // pH is the negative logarithm of the hydrogen ions: their concentration grows by 10^ΔpH.
  return { from, to, more: Math.round((10 ** (from.mean - to.mean) - 1) * 100) };
}

async function mangroveArea(g: Globe) {
  const frames = (await g.layers.get('mangroves')).meta.frames as { time: string; km2: number }[];
  return { km2: frames.map((f) => f.km2), years: frames.map((f) => Number(f.time.slice(0, 4))) };
}

/** Land-weighted mean intactness of each year, computed when the layer was made. */
async function biiMeans(g: Globe) {
  const frames = (await g.layers.get('bii')).meta.frames as unknown as { time: string; mean: number }[];
  return frames.map((f) => ({ year: Number(f.time.slice(0, 4)), mean: f.mean }));
}

/** Area-weighted scan of one frame of a series; visit gets the decoded value. */
async function scanFrames(g: Globe, id: DataId, box: [number, number, number, number], visit: (frame: number, v: number, area: number, lon: number, lat: number) => void, step = 1) {
  const { sampler, meta } = await g.layers.get(id);
  const [lon0, lat0, lon1, lat1] = box;
  sampler.forEach((s, f) => {
    for (let lat = lat0; lat <= lat1; lat += step) {
      const area = Math.cos((lat * Math.PI) / 180);
      for (let lon = lon0; lon < lon1; lon += step) {
        const [r, c] = s.read(lon, lat);
        if (c < 0.5) continue;
        visit(f, DATA[id].decode(r, meta), area, lon, lat);
      }
    }
  });
  return meta;
}

async function greenSeasons(g: Globe) {
  const green = new Float64Array(16), all = new Float64Array(16);
  const meta = await scanFrames(g, 'ndvi', [-180, 30, 180, 65], (f, v, a) => { all[f] += a; if (v > 0.5) green[f] += a; });
  const share = Array.from(meta.frames!, (_, f) => (all[f] ? green[f] / all[f] : 0));
  const hi = share.indexOf(Math.max(...share)), lo = share.indexOf(Math.min(...share));
  return { meta, share, hi, lo };
}

/** How far CO2 falls between the fullest and the emptiest air of the year, averaged over 45–70° N (land and sea). */
async function breathOfTheNorth(g: Globe) {
  const { meta } = await g.layers.get('carbon');
  const f = meta.frames!, n = (x: (typeof f)[number]) => x.north ?? 0;
  const hi = f.reduce((a, b) => (n(b) > n(a) ? b : a)), lo = f.reduce((a, b) => (n(b) < n(a) ? b : a));
  return { value: `${num(n(hi) - n(lo), 0)} ppm`, label: t.carbonio.swing(monthOf(hi.time), monthYearOf(lo.time)) };
}

async function haziest(g: Globe) {
  let best = { v: 0, lon: 0, lat: 0, frame: 0 };
  const sum = new Float64Array(16), area = new Float64Array(16);
  const meta = await scanFrames(g, 'aerosol', [-180, -60, 180, 70], (f, v, a, lon, lat) => {
    sum[f] += v * a; area[f] += a;
    if (v > best.v) best = { v, lon, lat, frame: f };
  }, 1);
  const mean = Array.from(meta.frames!, (_, f) => (area[f] ? sum[f] / area[f] : 0));
  return { meta, best, worstMonth: mean.indexOf(Math.max(...mean)) };
}

async function reefStress(g: Globe) {
  const alert = new Float64Array(16), severe = new Float64Array(16), all = new Float64Array(16);
  const meta = await scanFrames(g, 'coral', [-180, -30, 180, 30], (f, v, a) => {
    all[f] += a;
    if (v >= 4) alert[f] += a;
    if (v >= 8) severe[f] += a;
  }, 0.5);
  const n = meta.frames!.length;
  const share = (arr: Float64Array, f: number) => (all[f] ? arr[f] / all[f] : 0);
  let peak = 0;
  for (let f = 0; f < n; f++) if (share(alert, f) > share(alert, peak)) peak = f;
  return { meta, last: n - 1, alertNow: share(alert, n - 1), severeNow: share(severe, n - 1), peak, alertPeak: share(alert, peak) };
}

/** One degree of latitude, in km. */
const KM_DEG = 111.32;

/** Snow seen on the northern lands (30°–75° N), month by month, in million km². */
async function snowSeasons(g: Globe) {
  const area = new Float64Array(16);
  const meta = await scanFrames(g, 'snow', [-180, 30, 180, 75], (f, v, a) => { if (v > 20) area[f] += a * KM_DEG * KM_DEG; }, 1);
  const mkm2 = Array.from(meta.frames!, (_, f) => area[f] / 1e6);
  const hi = mkm2.indexOf(Math.max(...mkm2));
  return { meta, mkm2, hi, now: mkm2.length - 1 };
}

/** The ozone hole: area below 220 Dobson units south of 40° S, and the thinnest point. */
async function ozoneHole(g: Globe) {
  const area = new Float64Array(16), low = Array.from({ length: 16 }, () => Infinity);
  const meta = await scanFrames(g, 'ozone', [-180, -90, 180, -40], (f, v, a) => {
    if (v < 220) area[f] += a * KM_DEG * KM_DEG;
    low[f] = Math.min(low[f], v);
  }, 1);
  const mkm2 = Array.from(meta.frames!, (_, f) => area[f] / 1e6);
  const peak = mkm2.indexOf(Math.max(...mkm2));
  return { meta, mkm2, low, peak, now: mkm2.length - 1 };
}

/** Where the air carries the most nitrogen dioxide in the latest frame. */
async function dirtiest(g: Globe) {
  const per: { v: number; lon: number; lat: number }[] = [];
  const meta = await scanFrames(g, 'no2', [-180, -60, 180, 72], (f, v, _a, lon, lat) => {
    if (v > (per[f]?.v ?? 0)) per[f] = { v, lon, lat };
  }, 0.5);
  return { meta, best: per[meta.frames!.length - 1] ?? { v: 0, lon: 0, lat: 0 } };
}

async function slickStats() {
  const d = (await loadSpots('slicks')).data as { list: [number, number, number, string][]; fetched: string };
  const km2 = d.list.reduce((s, x) => s + x[2], 0);
  // The sea with the most slicks.
  const seas = new Map<string, number>();
  for (const s of d.list) { const k = seaName(s[1], s[0]); seas.set(k, (seas.get(k) ?? 0) + 1); }
  const top = [...seas.entries()].sort((a, b) => b[1] - a[1])[0];
  return { count: d.list.length, km2, top: top?.[0] ?? '', topCount: top?.[1] ?? 0, fetched: d.fetched };
}

async function forestMeta() {
  return (await fetch('layers/forest.json')).json() as Promise<{ peak: number; share: number[]; first: number; last: number }>;
}

export const NATURE: Chapter[] = titled([
  {
    id: 'verde',
    credit: ['gibs'],
    kind: 'observed',
    mood: 'open', sound: 'forest',
    look: { ...LOOK, data: 'ndvi', dim: 0.35, desat: 0.65 },
    duration: 13, hero: 0, clock: 'data',
    legend: legend(PALETTES.ndvi, 'ndvi'),
    narrate: async (g) => {
      const { meta, share, hi, lo } = await greenSeasons(g);
      const f = meta.frames!;
      return t.verde.narrate({ hi: num(share[hi] * 100), hiMonth: monthOf(f[hi].time), lo: num(share[lo] * 100), loMonth: monthOf(f[lo].time) });
    },
    detail: async (g) => {
      const { meta, share, hi, lo } = await greenSeasons(g);
      const f = meta.frames!;
      return {
        facts: [
          { value: `${num(share[hi] * 100)}%`, label: t.verde.dense(monthYearOf(f[hi].time)) },
          { value: `${num(share[lo] * 100)}%`, label: t.verde.sparse(monthYearOf(f[lo].time)) },
          { value: t.verde.months(f.length), label: t.verde.span(monthYearOf(f[0].time), monthYearOf(f[f.length - 1].time)) },
        ],
        text: t.verde.text,
        source: t.verde.source,
      };
    },
    beats: async () => [
      { from: { lon: 62, lat: 60, dist: 4.2 }, shot: { lon: 18, lat: 42, dist: 2.0 }, seconds: 4, drift: 1.4, hold: 1.2 },
      { shot: { lon: 22, lat: -6, dist: 2.7 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'carbonio',
    credit: ['gml', 'carbontracker'],
    kind: 'reanalysis',
    mood: 'curious',
    look: { ...LOOK, data: 'carbon', dim: 0.5, desat: 0.65 },
    // A year of breath on the globe first, then the same breath measured on Mauna Loa.
    duration: 13, hero: 0, chart: 'co2', chartAfter: 5, clock: 'data',
    legend: legend(PALETTES.carbon, 'carbon'),
    narrate: async () => {
      const d = await climate.co2();
      return t.carbonio.narrate({ then: num(d.first.ppm, 0), now: num(d.last.ppm, 1) });
    },
    detail: async (g) => {
      const d = await climate.co2();
      return {
        facts: [
          { value: `${num(d.last.ppm, 1)} ppm`, label: t.carbonio.now(dayMonth(d.last.date)) },
          { value: `${signed(d.last.ppm - d.yearAgo.ppm, 1)} ppm`, label: t.carbonio.year },
          { value: '≈ 280 ppm', label: t.carbonio.preindustrial },
          await breathOfTheNorth(g),
        ],
        text: t.carbonio.text,
        source: t.carbonio.source,
      };
    },
    beats: async () => [
      { from: { lon: -60, lat: 40, dist: 5.4 }, shot: { lon: 70, lat: 60, dist: 2.6 }, seconds: 4, drift: 1.4, hold: 1.2 },
      { shot: { lon: 30, lat: 44, dist: 4.4 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'foreste',
    credit: ['hansen'],
    kind: 'observed',
    mood: 'grave', sound: 'forest',
    look: { ...LOOK, data: 'forest', dim: 0.55, desat: 0.85, years: [2001, 2024], yearSeconds: 9, bloom: 1.3 },
    duration: 13, impact: 'soft', hero: 1, clock: 'year',
    legend: legend(PALETTES.forest, 'forest'),
    narrate: async () => t.foreste.narrate((await forestMeta()).peak),
    detail: async () => {
      const m = await forestMeta();
      const recent = m.share.slice(-5).reduce((a, b) => a + b, 0), early = m.share.slice(0, 5).reduce((a, b) => a + b, 0);
      return {
        facts: [
          { value: String(m.peak), label: t.foreste.peak },
          { value: `${num(recent * 100)}%`, label: t.foreste.recent(m.last - 4, m.last) },
          { value: `${num(early * 100)}%`, label: t.foreste.early(m.first, m.first + 4) },
        ],
        text: t.foreste.text,
        source: t.foreste.source,
      };
    },
    beats: async () => [
      { from: { lon: -90, lat: 18, dist: 3.6 }, shot: { lon: -57, lat: -9, dist: 1.35 }, seconds: 4, drift: 1.4, hold: 2.6 },
      { from: { lon: 140, lat: 16, dist: 3 }, shot: { lon: 110, lat: 0, dist: 1.5 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'mangrovie',
    credit: ['gmw'],
    kind: 'observed',
    mood: 'calm', sound: 'waves',
    look: { ...LOOK, data: 'mangroves', dim: 0.62, desat: 0.75, bloom: 1.2 },
    duration: 13, hero: 2, clock: 'data',
    legend: legend(PALETTES.mangroves, 'mangroves'),
    narrate: async (g) => {
      const m = await mangroveArea(g);
      return t.mangrovie.narrate({ then: num(m.km2[0]), now: num(m.km2.at(-1)!), lost: num(m.km2[0] - m.km2.at(-1)!) });
    },
    detail: async (g) => {
      const m = await mangroveArea(g);
      return {
        facts: [
          { value: `${num(m.km2[0])} km²`, label: t.mangrovie.in(m.years[0]) },
          { value: `${num(m.km2.at(-1)!)} km²`, label: t.mangrovie.in(m.years.at(-1)!) },
          { value: `−${num(((m.km2[0] - m.km2.at(-1)!) / m.km2[0]) * 100, 1)}%`, label: t.mangrovie.lost(m.years[0], m.years.at(-1)!) },
        ],
        text: t.mangrovie.text,
        source: t.mangrovie.source,
      };
    },
    beats: async () => [
      { from: { lon: 78, lat: 6, dist: 2.4 }, shot: { lon: 89.4, lat: 21.6, dist: 0.55 }, seconds: 4, drift: 1.4, hold: 1.5 },
      { from: { lon: 140, lat: 10, dist: 2.6 }, shot: { lon: 114, lat: -1, dist: 1.5 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'integrita',
    credit: ['bii'],
    kind: 'model',
    mood: 'grave', sound: 'forest',
    look: { ...LOOK, data: 'bii', dim: 0.5, desat: 0.85, bloom: 0.9 },
    duration: 13, hero: -1, clock: 'data',
    legend: legend(PALETTES.bii, 'bii'),
    narrate: async (g) => t.integrita.narrate(num((await biiMeans(g)).at(-1)!.mean * 100)),
    detail: async (g) => {
      const m = await biiMeans(g);
      return {
        facts: m.map((f) => ({ value: `${num(f.mean * 100)}%`, label: t.integrita.mean(f.year) })),
        text: t.integrita.text,
        source: t.integrita.source,
      };
    },
    beats: async () => [
      { from: { lon: -30, lat: -14, dist: 4 }, shot: { lon: 22, lat: 2, dist: 2.3 }, seconds: 4, drift: 1.4, hold: 1.2 },
      { shot: { lon: 82, lat: 26, dist: 2.3 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'neve',
    credit: ['gibs'],
    kind: 'observed',
    mood: 'calm', sound: 'ice',
    look: { ...LOOK, data: 'snow', dim: 0.5, desat: 0.55, clouds: 0 },
    duration: 13, hero: 0, clock: 'data',
    legend: legend(PALETTES.snow, 'snow'),
    narrate: async (g) => {
      const s = await snowSeasons(g);
      const f = s.meta.frames!;
      return t.neve.narrate({ hi: num(s.mkm2[s.hi], 0), hiMonth: monthOf(f[s.hi].time), now: num(s.mkm2[s.now], 0) });
    },
    detail: async (g) => {
      const s = await snowSeasons(g);
      const f = s.meta.frames!;
      return {
        facts: [
          { value: t.neve.area(num(s.mkm2[s.hi], 0)), label: t.neve.most(monthYearOf(f[s.hi].time)) },
          { value: t.neve.area(num(s.mkm2[s.now], 0)), label: t.neve.latest(monthYearOf(f[s.now].time)) },
        ],
        text: t.neve.text,
        source: t.neve.source,
      };
    },
    beats: async () => [
      { from: { lon: 20, lat: 20, dist: 4.2 }, shot: { lon: 95, lat: 62, dist: 2.2 }, seconds: 4, drift: 1.4, hold: 1.2 },
      { shot: { lon: -80, lat: 60, dist: 2.8 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'aria',
    credit: ['merra', 'gibs'],
    kind: 'reanalysis',
    mood: 'curious', sound: 'desert',
    look: { ...LOOK, data: 'aerosol', dim: 0.45, desat: 0.6, clouds: 0.1 },
    duration: 12, clock: 'data',
    legend: legend(PALETTES.aerosol, 'aerosol'),
    narrate: async (g) => {
      const { meta, best, worstMonth } = await haziest(g);
      const where = placeBelow(await loadCountries().catch(() => null), best.lon, best.lat);
      return t.aria.narrate({ where, month: monthOf(meta.frames![best.frame].time), worst: monthOf(meta.frames![worstMonth].time) });
    },
    detail: async (g) => {
      const { meta, best, worstMonth } = await haziest(g);
      const where = placeBelow(await loadCountries().catch(() => null), best.lon, best.lat);
      return {
        facts: [
          { value: num(best.v, 2), label: t.aria.thickest(where, monthYearOf(meta.frames![best.frame].time)) },
          { value: monthYearOf(meta.frames![worstMonth].time), label: t.aria.worst },
          { value: t.aria.wavelength[0], label: t.aria.wavelength[1] },
        ],
        text: t.aria.text,
        source: t.aria.source,
      };
    },
    beats: async () => [
      { from: { lon: 30, lat: -4, dist: 4 }, shot: { lon: -14, lat: 18, dist: 1.9 }, seconds: 4, drift: 1.4, hold: 1.2 },
      { shot: { lon: 60, lat: 22, dist: 3.1 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'smog',
    credit: ['s5p', 'gibs'],
    kind: 'observed',
    mood: 'grave', sound: 'city',
    look: { ...LOOK, data: 'no2', dim: 0.66, desat: 0.75, night: 0.4, sun: 'night' as const },
    duration: 12, clock: 'data',
    legend: legend(PALETTES.no2, 'no2'),
    narrate: async (g) => {
      const { best } = await dirtiest(g);
      return t.smog.narrate(placeBelow(await loadCountries().catch(() => null), best.lon, best.lat));
    },
    detail: async (g) => {
      const { best, meta } = await dirtiest(g);
      return {
        facts: [
          { value: `${num(best.v / 1e15, 0)} ×10¹⁵`, label: t.smog.highest(placeBelow(await loadCountries().catch(() => null), best.lon, best.lat)) },
          { value: '3,5 km', label: t.smog.pixel },
          { value: t.smog.days, label: t.smog.daysLabel(monthYearOf(meta.frames!.at(-1)!.time)) },
        ],
        text: t.smog.text,
        source: t.smog.source,
      };
    },
    beats: async (g) => {
      // From the cities of Asia down to where the air is thickest.
      const { best } = await dirtiest(g);
      return [
        { from: { lon: 20, lat: 14, dist: 4 }, shot: { lon: 78, lat: 28, dist: 2.1 }, seconds: 4, drift: 1.4, hold: 1 },
        { shot: { lon: best.lon, lat: best.lat - 7, dist: 1.1, tilt: 26 }, seconds: 4, drift: 1.6, part: 1 },
      ];
    },
  },
  {
    id: 'ozono',
    credit: ['omps', 'gibs'],
    kind: 'observed',
    mood: 'curious', sound: 'ice',
    look: { ...LOOK, data: 'ozone', dim: 0.55, desat: 0.6 },
    duration: 13, hero: 0, clock: 'data',
    legend: legend(PALETTES.ozone, 'ozone'),
    narrate: async (g) => {
      const o = await ozoneHole(g);
      return t.ozono.narrate({ now: num(o.mkm2[o.now], 0), peak: num(o.mkm2[o.peak], 0), peakMonth: o.peak === o.now ? null : monthOf(o.meta.frames![o.peak].time) });
    },
    detail: async (g) => {
      const o = await ozoneHole(g);
      return {
        facts: [
          { value: t.ozono.area(num(o.mkm2[o.now], 0)), label: t.ozono.hole(monthYearOf(o.meta.frames![o.now].time)) },
          { value: `${num(o.low[o.now])} DU`, label: t.ozono.thinnest },
          { value: '1987', label: t.ozono.montreal },
        ],
        text: t.ozono.text,
        source: t.ozono.source,
      };
    },
    beats: async () => [
      { from: { lon: 90, lat: -24, dist: 4.4 }, shot: { lon: 20, lat: -74, dist: 2.3 }, seconds: 4, drift: 1.4, hold: 1.2 },
      { shot: { lon: 60, lat: -62, dist: 3 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'petrolio',
    credit: ['cerulean'],
    kind: 'observed',
    mood: 'grave', sound: 'waves',
    look: { ...LOOK, dim: 0.72, desat: 0.75, spots: 'slicks', spotReplay: 6, bloom: 1.2 },
    duration: 12, impact: 'soft', hero: 0,
    legend: legend([[0, '#7fd6d0'], [1, '#d48bff']], 'slicks'),
    narrate: async () => {
      const s = await slickStats();
      return t.petrolio.narrate({ count: num(s.count), km2: num(s.km2), top: s.top });
    },
    detail: async () => {
      const s = await slickStats();
      return {
        facts: [
          { value: num(s.count), label: t.petrolio.count },
          { value: `${num(s.km2)} km²`, label: t.petrolio.area },
          { value: num(s.topCount), label: t.petrolio.top(s.top) },
        ],
        text: t.petrolio.text,
        source: t.petrolio.source(dayMonth(s.fetched)),
      };
    },
    beats: async () => [
      { from: { lon: 96, lat: -10, dist: 4 }, shot: { lon: 52, lat: 24, dist: 1.8 }, seconds: 4, drift: 1.4, hold: 2.4 },
      { shot: { lon: 80, lat: 14, dist: 2.9 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'coralli',
    credit: ['crw', 'pacioos'],
    kind: 'observed',
    mood: 'grave', sound: 'reef',
    look: { ...LOOK, data: 'coral', dim: 0.6, desat: 0.7, bloom: 1.2 },
    duration: 13, impact: 'soft', hero: 0, clock: 'data',
    legend: legend(PALETTES.coral, 'coral'),
    narrate: async (g) => {
      const r = await reefStress(g);
      return t.coralli.narrate({
        now: num(r.alertNow * 100),
        peakMonth: r.peak === r.last ? null : monthYearOf(r.meta.frames![r.peak].time),
        peak: num(r.alertPeak * 100),
      });
    },
    detail: async (g) => {
      const r = await reefStress(g);
      return {
        facts: [
          { value: `${num(r.alertNow * 100)}%`, label: t.coralli.alert },
          { value: `${num(r.severeNow * 100)}%`, label: t.coralli.severe },
          { value: monthYearOf(r.meta.frames![r.peak].time), label: t.coralli.worst(num(r.alertPeak * 100)) },
        ],
        text: t.coralli.text,
        source: t.coralli.source,
      };
    },
    beats: async () => [
      { from: { lon: 104, lat: 16, dist: 4 }, shot: { lon: 149, lat: -17, dist: 1.3 }, seconds: 4, drift: 1.4, hold: 1.2 },
      { shot: { lon: 162, lat: -6, dist: 2.9 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'acido',
    credit: ['oceansoda'],
    kind: 'model',
    mood: 'grave', sound: 'waves',
    look: { ...LOOK, data: 'acid', dim: 0.6, desat: 0.7, bloom: 1.1 },
    duration: 13, hero: 2, clock: 'data',
    legend: legend(PALETTES.acid, 'acid'),
    narrate: async (g) => {
      const a = await acidYears(g);
      return t.acido.narrate({ from: a.from.year, to: a.to.year, then: num(a.from.mean, 3), now: num(a.to.mean, 3), more: num(a.more) });
    },
    detail: async (g) => {
      const a = await acidYears(g);
      return {
        facts: [
          { value: num(a.from.mean, 3), label: t.acido.ph(a.from.year) },
          { value: num(a.to.mean, 3), label: t.acido.ph(a.to.year) },
          { value: `+${num(a.more)}%`, label: t.acido.more },
        ],
        text: t.acido.text,
        source: t.acido.source,
      };
    },
    beats: async () => [
      { from: { lon: -80, lat: -10, dist: 4.2 }, shot: { lon: -38, lat: 30, dist: 2.4 }, seconds: 4, drift: 1.4, hold: 1.2 },
      { shot: { lon: -150, lat: 14, dist: 3 }, seconds: 4, drift: 2, part: 1 },
    ],
  },
  {
    id: 'migrazioni',
    credit: ['ternTracks', 'hudsonianTracks', 'godwitTracks', 'humpbackTracks', 'turtleTracks', 'imos'],
    kind: 'observed',
    mood: 'open', sound: 'waves',
    // A year in the lives of animals carrying a tag: all of them set off together, day by day.
    look: { ...LOOK, dim: 0.9, desat: 0.85, atmo: 0.7, stars: 0.6, journeys: 1, journeyReplay: 11, bloom: 1.35 },
    duration: 42, hero: 3,
    legend: journeyLegend,
    narrate: async (g) => {
      const j = await journeys(g);
      return t.migrazioni.narrate({ animals: num(j.animals), days: j.j.days });
    },
    detail: async (g) => {
      const j = await journeys(g);
      const by = (k: string) => j.j.species.find((s) => s.key === k)!;
      return {
        facts: [
          { value: num(j.animals), label: t.migrazioni.animals },
          { value: num(j.fixes), label: t.migrazioni.fixes },
          { value: `${num(by('bartailed').fact.km)} ${t.units.km}`, label: t.migrazioni.nonstop },
          { value: `${num(by('tern').fact.km)} ${t.units.km}`, label: t.migrazioni.farthest },
        ],
        text: more(t.migrazioni.text, ...j.j.species.filter((x) => !TOLD.includes(x.key)).map(journeySay)),
        source: t.migrazioni.source,
      };
    },
    beats: async (g) => {
      const j = await journeys(g);
      const beats: Beat[] = [{ shot: { lon: -20, lat: -10, dist: 3.5 }, drift: 1.2, hold: 7 }];
      // All six are on the map; three have a scene: the farthest, the one that never lands, the one of the deep.
      j.j.species.forEach((s, i) => {
        if (!TOLD.includes(s.key)) return;
        const key = s.key as keyof typeof t.migrazioni.species;
        const c = t.migrazioni.species[key];
        if (!c) return;
        const f = s.fact;
        // The camera between where the animal set off and where it got to.
        const mid = midpoint(f.from, f.to);
        const span = gc(f.from, f.to);
        beats.push({
          shot: { lon: mid[0], lat: Math.max(-55, Math.min(55, mid[1])), dist: 2.7 + Math.min(1.1, span / 70) }, seconds: 3.2, drift: 0.6, hold: 1.8, clear: true,
          look: { cableFocus: i }, keep: true,
          say: journeySay(s),
          badges: [
            { lon: f.from[0], lat: f.from[1], altKm: 0, title: c.from, sub: c.name },
            { lon: f.to[0], lat: f.to[1], altKm: 0, title: c.to, sub: `${num(f.km)} ${t.units.km}` },
          ],
        });
      });
      beats.push({ shot: { lon: 40, lat: -20, dist: 3.5 }, seconds: 3.6, drift: 1.1, clear: true, look: { cableFocus: -1 }, keep: true, say: t.migrazioni.end });
      return beats;
    },
  },
]);
